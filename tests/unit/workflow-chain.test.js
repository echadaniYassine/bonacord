import { describe, expect, it } from "vitest";
import { planChain } from "@/server/workflow/chain";

const u = (id, role, reportsTo = null, active = true) => ({ id, role, reportsTo, active });
const director = u(1, "DIRECTOR");
const manager = u(2, "MANAGER", 1);
const employee = u(3, "EMPLOYEE", 2);
const finance = u(4, "FINANCE");
const inactiveManager = u(8, "MANAGER", 1, false);
const orphanEmployee = u(9, "EMPLOYEE", 8); // their manager left: the director takes over
const noBoss = u(10, "EMPLOYEE", null);
const loopA = u(11, "EMPLOYEE", 12);
const loopB = u(12, "EMPLOYEE", 11);
const usersById = new Map(
  [director, manager, employee, finance, inactiveManager, orphanEmployee, noBoss, loopA, loopB].map((x) => [String(x.id), x]),
);

const THRESHOLD = 5_000_000; // 50,000.00 MAD
const rules = [
  { kind: "LINE_MANAGER", minTotalMinor: 0, position: 1, active: true },
  { kind: "DIRECTOR", minTotalMinor: THRESHOLD, position: 2, active: true },
  { kind: "FINANCE", minTotalMinor: 0, position: 3, active: true },
];
const plan = (requester, totalMinor, ruleSet = rules) => planChain({ requester, totalMinor, rules: ruleSet, usersById });
const shape = (result) => result.steps.map((s) => `${s.position}:${s.kind}:${s.assigneeId ?? "pool"}`);

describe("planChain", () => {
  it.each([
    ["employee, small amount: line manager then finance", employee, 100_000, ["1:LINE_MANAGER:2", "2:FINANCE:pool"]],
    ["employee, at the threshold: manager, director, finance", employee, THRESHOLD, ["1:LINE_MANAGER:2", "2:DIRECTOR:1", "3:FINANCE:pool"]],
    ["manager, small amount: their director, then finance", manager, 100_000, ["1:LINE_MANAGER:1", "2:FINANCE:pool"]],
    ["manager, large amount: director approves once, not twice", manager, THRESHOLD * 2, ["1:LINE_MANAGER:1", "2:FINANCE:pool"]],
    ["inactive manager is skipped: the director approves", orphanEmployee, 100_000, ["1:LINE_MANAGER:1", "2:FINANCE:pool"]],
  ])("%s", (_name, requester, total, expected) => {
    const result = plan(requester, total);
    expect(result.ok).toBe(true);
    expect(shape(result)).toEqual(expected);
  });

  it("never puts the requester in their own chain", () => {
    for (const requester of [employee, manager, orphanEmployee]) {
      const result = plan(requester, THRESHOLD * 3);
      expect(result.steps.every((s) => String(s.assigneeId) !== String(requester.id))).toBe(true);
    }
  });

  it("refuses when nobody is above the requester", () => {
    expect(plan(noBoss, 100_000)).toEqual({ ok: false, error: "no_approver", kind: "LINE_MANAGER" });
  });

  it("refuses a reporting-line cycle instead of looping", () => {
    expect(plan(loopA, 100_000)).toMatchObject({ ok: false, error: "no_approver" });
  });

  it("refuses rules without a finance step", () => {
    const noFinance = rules.filter((r) => r.kind !== "FINANCE");
    expect(plan(employee, 100_000, noFinance)).toEqual({ ok: false, error: "no_finance_step" });
  });

  it("ignores inactive rules and keeps finance last whatever the positions", () => {
    const shuffled = [
      { kind: "FINANCE", minTotalMinor: 0, position: 1, active: true },
      { kind: "LINE_MANAGER", minTotalMinor: 0, position: 2, active: true },
      { kind: "DIRECTOR", minTotalMinor: 0, position: 3, active: false },
    ];
    expect(shape(plan(employee, 100, shuffled))).toEqual(["1:LINE_MANAGER:2", "2:FINANCE:pool"]);
  });
});