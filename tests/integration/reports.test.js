import { afterAll, describe, expect, it, vi } from "vitest";
import {
  approvalTimes,
  budgetBurndown,
  spendingByDepartmentMonth,
  topCategories,
  waitingByApprover,
} from "@/server/reports/queries";
import { makeDepartment, makeUser, pool, tx } from "./db.js";

vi.mock("@/lib/db", async () => {
  const { pool, tx } = await import("./db.js");
  return { pool, tx };
});

// Reports cover a whole fiscal year, so this test uses a year of its own
// (the shared test database keeps rows from earlier runs) and known dates.
const YEAR = 2030 + Math.floor(Math.random() * 60); // 2030..2089, never the other tests' 2097/2098
const at = (month, day, hour = 10) => new Date(Date.UTC(YEAR, month - 1, day, hour));
const DAY = 86_400_000;
const plus = (date, days) => new Date(date.getTime() + days * DAY);

// One request with its steps, inserted directly with fixed timestamps.
// steps: [kind, assigneeId, status, decidedAt]
async function insertRequest(db, { dept, requester, status, category, totalMinor, submittedAt, steps }) {
  const { rows: [r] } = await db.query(
    `INSERT INTO requests (number, requester_id, department_id, fiscal_year, title, category, justification,
                           status, total_minor, submitted_at, round)
     VALUES (next_doc_number('DA', $1), $2, $3, $1, 'Report fixture', $4, 'Because.', $5, $6, $7, 1)
     RETURNING id, number`,
    [YEAR, requester, dept, category, status, totalMinor, submittedAt],
  );
  for (const [i, [kind, assignee, stepStatus, decidedAt]] of steps.entries()) {
    const decided = decidedAt != null;
    await db.query(
      `INSERT INTO approval_steps (request_id, round, position, kind, assignee_id, status, decided_by, decided_at, comment)
       VALUES ($1, 1, $2, $3, $4, $5, $6, $7, $8)`,
      [r.id, i + 1, kind, assignee, stepStatus, decided ? (assignee ?? requester) : null, decidedAt,
       stepStatus === "APPROVED" || stepStatus === "PENDING" ? "" : "No."],
    );
  }
  return r.number;
}

async function makeFixture() {
  return tx(async (db) => {
    const dept = await makeDepartment(db);
    const manager = await makeUser(db, { role: "MANAGER", departmentId: dept });
    const director = await makeUser(db, { role: "DIRECTOR" });
    const employee = await makeUser(db, { role: "EMPLOYEE", departmentId: dept });
    await db.query("INSERT INTO budgets (department_id, fiscal_year, amount_minor) VALUES ($1, $2, 10000000)", [dept, YEAR]);
    const base = { dept, requester: employee };
    // A: ordered in March. Manager 2 days, finance 3 days.
    const a = at(3, 1);
    await insertRequest(db, { ...base, status: "ORDERED", category: "HARDWARE", totalMinor: 1000000, submittedAt: a,
      steps: [["LINE_MANAGER", manager, "APPROVED", plus(a, 2)], ["FINANCE", null, "APPROVED", plus(a, 5)]] });
    // B: finance approved in March. Manager 1 day, director 1 day, finance 2 days.
    const b = at(3, 20);
    await insertRequest(db, { ...base, status: "FINANCE_APPROVED", category: "SERVICES", totalMinor: 500000, submittedAt: b,
      steps: [["LINE_MANAGER", manager, "APPROVED", plus(b, 1)], ["DIRECTOR", director, "APPROVED", plus(b, 2)],
              ["FINANCE", null, "APPROVED", plus(b, 4)]] });
    // C: rejected by the manager after 4 days: not committed.
    const c = at(4, 2);
    await insertRequest(db, { ...base, status: "REJECTED", category: "SERVICES", totalMinor: 200000, submittedAt: c,
      steps: [["LINE_MANAGER", manager, "REJECTED", plus(c, 4)], ["FINANCE", null, "SKIPPED", null]] });
    // D: ordered in May. Manager 1 day, finance 1 day.
    const d = at(5, 8);
    await insertRequest(db, { ...base, status: "ORDERED", category: "HARDWARE", totalMinor: 300000, submittedAt: d,
      steps: [["LINE_MANAGER", manager, "APPROVED", plus(d, 1)], ["FINANCE", null, "APPROVED", plus(d, 2)]] });
    // E and F: waiting for the manager (E longer).
    const now = at(6, 15);
    const e = await insertRequest(db, { ...base, status: "SUBMITTED", category: "SUPPLIES", totalMinor: 10000,
      submittedAt: plus(now, -3), steps: [["LINE_MANAGER", manager, "PENDING", null], ["FINANCE", null, "PENDING", null]] });
    await insertRequest(db, { ...base, status: "SUBMITTED", category: "SUPPLIES", totalMinor: 20000,
      submittedAt: plus(now, -1), steps: [["LINE_MANAGER", manager, "PENDING", null], ["FINANCE", null, "PENDING", null]] });
    return { dept: String(dept), manager, now, oldestWaiting: e };
  });
}

describe("SQL reports", () => {
  let fx;
  afterAll(() => pool.end());

  it("spending by department and month, with zeros and a running total", async () => {
    fx = await makeFixture();
    const rows = (await spendingByDepartmentMonth(YEAR)).filter((r) => String(r.departmentId) === fx.dept);
    expect(rows).toHaveLength(12);
    const month = (m) => rows.find((r) => r.month === m);
    expect(month(3)).toMatchObject({ totalMinor: 1500000, requests: 2, runningMinor: 1500000, monthSharePercent: 100 });
    expect(month(4)).toMatchObject({ totalMinor: 0, runningMinor: 1500000 }); // the rejection is not spending
    expect(month(5)).toMatchObject({ totalMinor: 300000, runningMinor: 1800000 });
    expect(month(12).runningMinor).toBe(1800000);
  });

  it("approval time per step: average, median and 90th percentile in days", async () => {
    const byKind = Object.fromEntries((await approvalTimes(YEAR)).map((r) => [r.kind, r]));
    expect(byKind.LINE_MANAGER.n).toBe(4); // 2, 1, 4, 1 days
    expect(byKind.LINE_MANAGER.avgDays).toBeCloseTo(2);
    expect(byKind.LINE_MANAGER.medianDays).toBeCloseTo(1.5);
    expect(byKind.LINE_MANAGER.p90Days).toBeCloseTo(3.4);
    expect(byKind.DIRECTOR).toMatchObject({ n: 1 });
    expect(byKind.DIRECTOR.avgDays).toBeCloseTo(1);
    expect(byKind.FINANCE.p90Days).toBeCloseTo(2.8); // 3, 2, 1 days (from the previous decision)
    expect(byKind.TOTAL.avgDays).toBeCloseTo(11 / 3); // 5, 4, 2 days from submission
  });

  it("top categories: all six, ranked, with their share", async () => {
    const rows = await topCategories(YEAR);
    expect(rows).toHaveLength(6);
    expect(rows[0]).toMatchObject({ category: "HARDWARE", totalMinor: 1300000, requests: 2, rank: 1, sharePercent: 72.2 });
    expect(rows[1]).toMatchObject({ category: "SERVICES", totalMinor: 500000, rank: 2 });
    expect(rows.find((r) => r.category === "TRAINING")).toMatchObject({ totalMinor: 0, requests: 0 });
  });

  it("budget burn-down: what is left each month, nothing after the current month", async () => {
    const report = await budgetBurndown(YEAR, fx.dept, { now: fx.now });
    expect(report).toMatchObject({ budgetMinor: 10000000, hasBudget: true });
    const left = report.months.map((m) => m.remainingMinor);
    expect(left.slice(0, 7)).toEqual([10000000, 10000000, 8500000, 8500000, 8200000, 8200000, null]);
    expect(report.months[5].evenPaceMinor).toBe(5000000);
  });

  it("waiting longest per approver: count and the oldest request", async () => {
    const rows = await waitingByApprover({ now: fx.now });
    const mine = rows.filter((r) => r.number === fx.oldestWaiting);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ kind: "LINE_MANAGER", waiting: 2 });
    expect(mine[0].waitingDays).toBeCloseTo(3);
  });
});