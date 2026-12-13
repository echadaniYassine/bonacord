import { afterAll, describe, expect, it, vi } from "vitest";
import { listDecidedByMe, listToDecide, parseInboxFilters } from "@/server/requests/inbox";
import { commitIfOk, decideRequest, saveRequest } from "@/server/requests/service";
import { makeDepartment, makeUser, pool, tx } from "./db.js";

// The inbox reads through the app's pool (src/lib/db.js): point it at the test database.
vi.mock("@/lib/db", async () => {
  const { pool, tx } = await import("./db.js");
  return { pool, tx };
});

const YEAR = new Date().getUTCFullYear();
const run = (fn) => commitIfOk(tx, fn);

// One department with an employee and their manager, a second manager elsewhere, finance.
async function makeOrg() {
  return tx(async (db) => {
    const dept = await makeDepartment(db);
    const otherDept = await makeDepartment(db);
    const ids = {
      manager: await makeUser(db, { role: "MANAGER", departmentId: dept }),
      otherManager: await makeUser(db, { role: "MANAGER", departmentId: otherDept }),
      employee: await makeUser(db, { role: "EMPLOYEE", departmentId: dept }),
      finance: await makeUser(db, { role: "FINANCE" }),
    };
    await db.query("UPDATE users SET reports_to = $1 WHERE id = $2", [ids.manager, ids.employee]);
    await db.query("INSERT INTO budgets (department_id, fiscal_year, amount_minor) VALUES ($1, $2, $3)", [dept, YEAR, 10000000]);
    const as = (key, role, departmentId = null) => ({ id: ids[key], role, departmentId, active: true });
    return {
      dept,
      employee: as("employee", "EMPLOYEE", dept),
      manager: as("manager", "MANAGER", dept),
      otherManager: as("otherManager", "MANAGER", otherDept),
      finance: as("finance", "FINANCE"),
    };
  });
}

async function submit(org, unitPrice) {
  const r = await run((db) =>
    saveRequest(db, org.employee, {
      intent: "submit", title: "Monitors", category: "HARDWARE", neededBy: null, justification: "Desks.",
      items: [{ description: "Monitor", quantity: 1, unitPrice }],
    }),
  );
  expect(r.ok).toBe(true);
  return r.number;
}

const numbers = (rows) => rows.map((r) => r.number).sort();
const version = async (number) => (await pool.query("SELECT version FROM requests WHERE number = $1", [number])).rows[0].version;

describe("approvals inbox", () => {
  afterAll(() => pool.end());

  it("lists what waits for each approver, and only that", async () => {
    const org = await makeOrg();
    const small = await submit(org, 120000);
    const large = await submit(org, 900000);

    expect(numbers(await listToDecide(org.manager))).toEqual([small, large].sort());
    expect(numbers(await listToDecide(org.otherManager))).not.toContain(small);
    expect(await listToDecide(org.employee)).toEqual([]); // employees approve nothing
    // finance waits for the manager first
    expect(numbers(await listToDecide(org.finance, { department: org.dept }))).toEqual([]);
  });

  it("moves a request from 'to decide' to 'decided by me' and on to finance", async () => {
    const org = await makeOrg();
    const n = await submit(org, 250000);
    const v = await version(n);
    const r = await run((db) =>
      decideRequest(db, org.manager, { number: n, action: "APPROVE", expectedVersion: v, comment: "" }),
    );
    expect(r.ok).toBe(true);

    expect(numbers(await listToDecide(org.manager))).not.toContain(n);
    const decided = await listDecidedByMe(org.manager);
    expect(decided.find((row) => row.number === n)).toMatchObject({ decision: "APPROVED", stepKind: "LINE_MANAGER", status: "MANAGER_APPROVED" });
    expect(numbers(await listToDecide(org.finance, { department: org.dept }))).toEqual([n]);
    expect(await listDecidedByMe(org.otherManager)).toEqual([]);
  });

  it("filters by amount, status, decision and dates", async () => {
    const org = await makeOrg();
    const small = await submit(org, 120000);
    const large = await submit(org, 900000);

    expect(numbers(await listToDecide(org.manager, { min: 500000 }))).toEqual([large]);
    expect(numbers(await listToDecide(org.manager, { max: 120000 }))).toEqual([small]);
    expect(numbers(await listToDecide(org.manager, { status: "MANAGER_APPROVED" }))).toEqual([]);
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Casablanca" });
    expect(numbers(await listToDecide(org.manager, { from: today, to: today }))).toEqual([small, large].sort());
    expect(numbers(await listToDecide(org.manager, { from: "2099-01-01" }))).toEqual([]);

    const v = await version(small);
    await run((db) =>
      decideRequest(db, org.manager, { number: small, action: "REJECT", expectedVersion: v, comment: "Not now." }),
    );
    expect(numbers(await listDecidedByMe(org.manager, { status: "REJECTED" }))).toEqual([small]);
    expect(numbers(await listDecidedByMe(org.manager, { status: "APPROVED" }))).toEqual([]);
    expect(await version(small)).toBe(v + 1);
  });

  it("drops filter values that do not parse, and never builds SQL from them", () => {
    const { filters, invalid } = parseInboxFilters({
      tab: "everything",
      status: "SUBMITTED' OR 1=1 --",
      department: "3; DROP TABLE requests",
      from: "2026-13-45",
      to: "2026-02-01",
      min: "abc",
      max: "1 200,50",
    });
    expect(filters).toEqual({ tab: "todo", to: "2026-02-01", max: 120050 });
    expect(invalid.sort()).toEqual(["department", "from", "min", "status"]);

    expect(parseInboxFilters({ tab: "decided", status: "SUBMITTED" }).invalid).toEqual(["status"]);
    expect(parseInboxFilters({ tab: "decided", status: "RETURNED" }).filters).toEqual({ tab: "decided", status: "RETURNED" });
  });
});