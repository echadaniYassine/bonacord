import { afterAll, describe, expect, it, vi } from "vitest";
import { listToOrder } from "@/server/requests/inbox";
import { commitIfOk, decideRequest, issuePurchaseOrder, saveRequest } from "@/server/requests/service";
import { makeDepartment, makeUser, pool, tx } from "./db.js";

// listToOrder reads through the app's pool (src/lib/db.js): point it at the test database.
vi.mock("@/lib/db", async () => {
  const { pool, tx } = await import("./db.js");
  return { pool, tx };
});

const YEAR = new Date().getUTCFullYear();
const run = (fn) => commitIfOk(tx, fn);

// employee -> manager, plus two finance users; a budget of 100,000.00 MAD.
async function makeOrg() {
  return tx(async (db) => {
    const dept = await makeDepartment(db);
    const ids = {
      manager: await makeUser(db, { role: "MANAGER", departmentId: dept }),
      employee: await makeUser(db, { role: "EMPLOYEE", departmentId: dept }),
      finance: await makeUser(db, { role: "FINANCE" }),
      finance2: await makeUser(db, { role: "FINANCE" }),
    };
    await db.query("UPDATE users SET reports_to = $1 WHERE id = $2", [ids.manager, ids.employee]);
    await db.query("INSERT INTO budgets (department_id, fiscal_year, amount_minor) VALUES ($1, $2, $3)", [dept, YEAR, 10000000]);
    const as = (key, role, departmentId = null) => ({ id: ids[key], role, departmentId, active: true });
    return {
      ids,
      employee: as("employee", "EMPLOYEE", dept),
      manager: as("manager", "MANAGER", dept),
      finance: as("finance", "FINANCE"),
      finance2: as("finance2", "FINANCE"),
    };
  });
}

const state = async (number) =>
  (
    await pool.query(
      `SELECT r.status, r.version, po.po_number AS "poNumber", po.issued_by::int AS "issuedBy"
         FROM requests r LEFT JOIN purchase_orders po ON po.request_id = r.id WHERE r.number = $1`,
      [number],
    )
  ).rows[0];

// A request approved by the manager and by finance, ready for its purchase order.
async function approved(org) {
  const r = await run((db) =>
    saveRequest(db, org.employee, {
      intent: "submit", title: "Chairs", category: "FURNITURE", neededBy: null, justification: "Meeting room.",
      items: [{ description: "Chair", quantity: 4, unitPrice: 150000 }],
    }),
  );
  for (const user of [org.manager, org.finance]) {
    const { version } = await state(r.number);
    const d = await run((db) => decideRequest(db, user, { number: r.number, action: "APPROVE", expectedVersion: version, comment: "" }));
    expect(d.ok).toBe(true);
  }
  return r.number;
}

async function order(user, number, expectedVersion) {
  const version = expectedVersion ?? (await state(number)).version;
  return run((db) => issuePurchaseOrder(db, user, { number, expectedVersion: version }));
}

describe("purchase orders", () => {
  afterAll(() => pool.end());

  it("finance issues one PO: BC number, status ORDERED, requester notified", async () => {
    const org = await makeOrg();
    const n = await approved(org);
    const waiting = async () => (await listToOrder(org.finance2)).map((row) => row.number);
    expect(await waiting()).toContain(n); // in finance's "To order" tab
    const result = await order(org.finance, n);
    expect(result).toMatchObject({ ok: true, number: n });
    expect(result.poNumber).toMatch(new RegExp(`^BC-${YEAR}-\\d{4,}$`));
    expect(await state(n)).toMatchObject({ status: "ORDERED", poNumber: result.poNumber, issuedBy: Number(org.ids.finance) });
    const { rows } = await pool.query(
      `SELECT n.type FROM notifications n JOIN requests r ON r.id = n.request_id WHERE r.number = $1 AND n.recipient_id = $2`,
      [n, org.ids.employee],
    );
    expect(rows.map((r) => r.type)).toContain("PO_ISSUED");
    expect(await waiting()).not.toContain(n);
    expect(await listToOrder(org.manager)).toEqual([]); // finance only
    // a second time: the request is ORDERED (final), nothing changes
    expect(await order(org.finance, n)).toEqual({ ok: false, error: "illegal_transition" });
  });

  it("only finance, and only after the finance approval", async () => {
    const org = await makeOrg();
    const n = await approved(org);
    expect(await order(org.employee, n)).toEqual({ ok: false, error: "not_allowed" });
    expect(await order(org.manager, n)).toEqual({ ok: false, error: "not_allowed" });

    const pending = await run((db) =>
      saveRequest(db, org.employee, {
        intent: "submit", title: "Desk", category: "FURNITURE", neededBy: null, justification: "New hire.",
        items: [{ description: "Desk", quantity: 1, unitPrice: 300000 }],
      }),
    );
    expect(await order(org.finance, pending.number)).toEqual({ ok: false, error: "illegal_transition" });
  });

  it("two finance users at the same moment: exactly one PO", async () => {
    const org = await makeOrg();
    const n = await approved(org);
    const { version } = await state(n);
    const results = await Promise.all([order(org.finance, n, version), order(org.finance2, n, version)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok).error).toMatch(/^(stale|illegal_transition)$/);
    const { rows } = await pool.query(
      "SELECT count(*)::int AS n FROM purchase_orders po JOIN requests r ON r.id = po.request_id WHERE r.number = $1",
      [n],
    );
    expect(rows[0].n).toBe(1);
  });

  it("a stale version is refused", async () => {
    const org = await makeOrg();
    const n = await approved(org);
    const { version } = await state(n);
    expect(await order(org.finance, n, version - 1)).toEqual({ ok: false, error: "stale" });
  });
});