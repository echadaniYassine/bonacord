import { afterAll, describe, expect, it, vi } from "vitest";
import { listAuditEntries, parseAuditFilters } from "@/server/audit/queries";
import { commitIfOk, decideRequest, saveRequest } from "@/server/requests/service";
import { makeDepartment, makeUser, pool, tx } from "./db.js";

vi.mock("@/lib/db", async () => {
  const { pool, tx } = await import("./db.js");
  return { pool, tx };
});

const YEAR = new Date().getUTCFullYear();
const run = (fn) => commitIfOk(tx, fn);

// An employee submits, their manager approves: two actions, two entries.
async function makeHistory() {
  const org = await tx(async (db) => {
    const dept = await makeDepartment(db);
    const manager = await makeUser(db, { role: "MANAGER", departmentId: dept });
    const employee = await makeUser(db, { role: "EMPLOYEE", departmentId: dept });
    await db.query("UPDATE users SET reports_to = $1 WHERE id = $2", [manager, employee]);
    await db.query("INSERT INTO budgets (department_id, fiscal_year, amount_minor) VALUES ($1, $2, 10000000)", [dept, YEAR]);
    return {
      employee: { id: employee, role: "EMPLOYEE", departmentId: dept, active: true },
      manager: { id: manager, role: "MANAGER", departmentId: dept, active: true },
    };
  });
  const saved = await run((db) => saveRequest(db, org.employee, {
    intent: "submit", title: "Audit fixture", category: "SUPPLIES", neededBy: null, justification: "Because.",
    items: [{ description: "Pens", quantity: 10, unitPrice: 500 }, { description: "Paper", quantity: 2, unitPrice: 4000 }],
  }));
  const { rows: [r] } = await pool.query("SELECT version FROM requests WHERE number = $1", [saved.number]);
  const decided = await run((db) =>
    decideRequest(db, org.manager, { number: saved.number, action: "APPROVE", expectedVersion: r.version, comment: "" }));
  expect(decided.ok).toBe(true);
  return { ...org, number: saved.number };
}

describe("audit log viewer", () => {
  let h;
  afterAll(() => pool.end());

  it("groups the rows of one action into one entry, newest first", async () => {
    h = await makeHistory();
    const { entries, olderCursor, newerCursor } = await listAuditEntries({ request: h.number });
    expect(entries.map((e) => e.action)).toEqual(["request.approve", "request.submit"]);
    const [approve, submit] = entries;
    expect(approve.actorId).toBe(String(h.manager.id));
    expect(approve.requestNumbers).toEqual([h.number]);
    // the submission wrote the request, its 2 items and its approval steps in one transaction
    expect(submit.changes).toBeGreaterThanOrEqual(4);
    expect(submit.entities).toEqual(expect.arrayContaining(["requests", "request_items", "approval_steps"]));
    const status = approve.rows.find((r) => r.entity === "requests").fields.find((f) => f.name === "status");
    expect(status).toEqual({ name: "status", before: "SUBMITTED", after: "MANAGER_APPROVED" });
    expect([olderCursor, newerCursor]).toEqual([null, null]);
  });

  it("pages with Older and Newer cursors", async () => {
    const first = await listAuditEntries({ request: h.number }, { limit: 1 });
    expect(first.entries.map((e) => e.action)).toEqual(["request.approve"]);
    expect(first.newerCursor).toBeNull();

    const older = await listAuditEntries({ request: h.number, before: first.olderCursor }, { limit: 1 });
    expect(older.entries.map((e) => e.action)).toEqual(["request.submit"]);
    expect(older.olderCursor).toBeNull();

    const back = await listAuditEntries({ request: h.number, after: older.newerCursor }, { limit: 1 });
    expect(back.entries.map((e) => e.key)).toEqual(first.entries.map((e) => e.key));
    expect(back.newerCursor).toBeNull();
    expect(back.olderCursor).not.toBeNull();
  });

  it("filters by person and action", async () => {
    const byEmployee = await listAuditEntries({ request: h.number, actor: String(h.employee.id) });
    expect(byEmployee.entries.map((e) => e.action)).toEqual(["request.submit"]);
    const approvals = await listAuditEntries({ request: h.number, action: "request.approve" });
    expect(approvals.entries).toHaveLength(1);
    expect((await listAuditEntries({ request: "DA-1999-0001" })).entries).toEqual([]);
  });

  it("drops invalid URL values instead of using them", () => {
    const { filters, invalid } = parseAuditFilters({
      action: "x'; DROP TABLE audit_log; --", from: "yesterday", request: " da-2026-0054 ", before: "1.2",
    });
    expect(filters).toEqual({ request: "DA-2026-0054", before: "1.2" });
    expect(invalid.sort()).toEqual(["action", "from"]);
  });
});