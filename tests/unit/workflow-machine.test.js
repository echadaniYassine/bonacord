import { describe, expect, it } from "vitest";
import { ACTIONS, STATUSES, decide } from "@/server/workflow/machine";

// People
const requester = { id: 3, role: "EMPLOYEE", active: true };
const manager = { id: 2, role: "MANAGER", active: true };
const director = { id: 1, role: "DIRECTOR", active: true };
const finance = { id: 4, role: "FINANCE", active: true };
const otherManager = { id: 7, role: "MANAGER", active: true };
const admin = { id: 6, role: "ADMIN", active: true };
const inactiveFinance = { id: 5, role: "FINANCE", active: false };

const TOTAL = 1_000_000;
const plan = [
  { position: 1, kind: "LINE_MANAGER", assigneeId: 2 },
  { position: 2, kind: "DIRECTOR", assigneeId: 1 },
  { position: 3, kind: "FINANCE", assigneeId: null },
];
const stepsWith = (...statuses) => plan.map((s, i) => ({ ...s, status: statuses[i] }));

// Steps that match each status, so every case starts from a consistent state.
const STEPS_FOR = {
  DRAFT: [],
  RETURNED: stepsWith("RETURNED", "SKIPPED", "SKIPPED"),
  SUBMITTED: stepsWith("PENDING", "PENDING", "PENDING"),
  SUBMITTED_AT_DIRECTOR: stepsWith("APPROVED", "PENDING", "PENDING"),
  MANAGER_APPROVED: stepsWith("APPROVED", "APPROVED", "PENDING"),
  FINANCE_APPROVED: stepsWith("APPROVED", "APPROVED", "APPROVED"),
  ORDERED: stepsWith("APPROVED", "APPROVED", "APPROVED"),
  REJECTED: stepsWith("REJECTED", "SKIPPED", "SKIPPED"),
  CANCELLED: [],
};

const budget = { amountMinor: 5_000_000, committedMinor: 0 };

function run(state, actor, action, extra = {}) {
  const status = state === "SUBMITTED_AT_DIRECTOR" ? "SUBMITTED" : state;
  const request = { status, version: 4, requesterId: 3, totalMinor: TOTAL, justification: "Needed.", itemCount: 2 };
  return decide({ request, steps: STEPS_FOR[state], actor, action, expectedVersion: 4, plan, budget, ...extra });
}

// [from state, who, action, extra input, expected status or error]
const ALLOWED = [
  ["DRAFT", requester, "EDIT", {}, "DRAFT"],
  ["DRAFT", requester, "SUBMIT", {}, "SUBMITTED"],
  ["DRAFT", requester, "CANCEL", {}, "CANCELLED"],
  ["RETURNED", requester, "EDIT", {}, "RETURNED"],
  ["RETURNED", requester, "SUBMIT", {}, "SUBMITTED"],
  ["RETURNED", requester, "CANCEL", {}, "CANCELLED"],
  ["SUBMITTED", manager, "APPROVE", {}, "SUBMITTED"], // director still to go
  ["SUBMITTED", manager, "REJECT", { comment: "Not needed" }, "REJECTED"],
  ["SUBMITTED", manager, "RETURN", { comment: "Add a quote" }, "RETURNED"],
  ["SUBMITTED", requester, "CANCEL", {}, "CANCELLED"],
  ["SUBMITTED_AT_DIRECTOR", director, "APPROVE", {}, "MANAGER_APPROVED"], // finance next
  ["SUBMITTED_AT_DIRECTOR", director, "REJECT", { comment: "Too expensive" }, "REJECTED"],
  ["MANAGER_APPROVED", finance, "APPROVE", {}, "FINANCE_APPROVED"],
  ["MANAGER_APPROVED", finance, "REJECT", { comment: "No budget line" }, "REJECTED"],
  ["MANAGER_APPROVED", finance, "RETURN", { comment: "Wrong supplier" }, "RETURNED"],
  ["MANAGER_APPROVED", requester, "CANCEL", {}, "CANCELLED"],
  ["FINANCE_APPROVED", finance, "ORDER", {}, "ORDERED"],
  ["FINANCE_APPROVED", requester, "CANCEL", {}, "CANCELLED"],
  ["FINANCE_APPROVED", finance, "CANCEL", { comment: "Supplier closed" }, "CANCELLED"],
];

const FORBIDDEN = [
  // nobody acts on a final request
  ...["ORDERED", "REJECTED", "CANCELLED"].flatMap((state) =>
    ACTIONS.map((action) => [state, action === "ORDER" || action === "APPROVE" ? finance : requester, action, {}, "illegal_transition"]),
  ),
  // wrong state
  ["DRAFT", manager, "APPROVE", {}, "illegal_transition"],
  ["DRAFT", finance, "ORDER", {}, "illegal_transition"],
  ["SUBMITTED", requester, "EDIT", {}, "illegal_transition"],
  ["SUBMITTED", requester, "SUBMIT", {}, "illegal_transition"],
  ["MANAGER_APPROVED", finance, "ORDER", {}, "illegal_transition"],
  ["FINANCE_APPROVED", finance, "APPROVE", {}, "illegal_transition"],
  ["FINANCE_APPROVED", requester, "EDIT", {}, "illegal_transition"],
  // wrong person
  ["DRAFT", manager, "SUBMIT", {}, "not_allowed"],
  ["DRAFT", admin, "EDIT", {}, "not_allowed"],
  ["SUBMITTED", otherManager, "APPROVE", {}, "not_allowed"], // not their step
  ["SUBMITTED", director, "APPROVE", {}, "not_allowed"], // manager's step comes first
  ["SUBMITTED", finance, "APPROVE", {}, "not_allowed"], // finance cannot approve as manager
  ["SUBMITTED", admin, "APPROVE", {}, "not_allowed"],
  ["SUBMITTED", requester, "APPROVE", {}, "not_allowed"], // never your own request
  ["SUBMITTED_AT_DIRECTOR", manager, "APPROVE", {}, "not_allowed"], // already decided
  ["MANAGER_APPROVED", manager, "APPROVE", {}, "not_allowed"], // manager cannot approve as finance
  ["MANAGER_APPROVED", inactiveFinance, "APPROVE", {}, "not_allowed"],
  ["FINANCE_APPROVED", manager, "ORDER", {}, "not_allowed"],
  ["FINANCE_APPROVED", admin, "CANCEL", {}, "not_allowed"],
  ["SUBMITTED", manager, "CANCEL", {}, "not_allowed"],
  // missing comment
  ["SUBMITTED", manager, "REJECT", { comment: "   " }, "comment_required"],
  ["SUBMITTED", manager, "RETURN", {}, "comment_required"],
  ["FINANCE_APPROVED", finance, "CANCEL", {}, "comment_required"],
  // business checks
  ["MANAGER_APPROVED", finance, "APPROVE", { budget: { amountMinor: 1_500_000, committedMinor: 600_000 } }, "insufficient_budget"],
  ["DRAFT", requester, "SUBMIT", { plan: [] }, "no_plan"],
  // optimistic locking: the user saw version 3, the request is now at 4
  ["SUBMITTED", manager, "APPROVE", { expectedVersion: 3 }, "stale"],
  ["DRAFT", requester, "FLY", {}, "unknown_action"],
];

describe("workflow: allowed transitions", () => {
  it.each(ALLOWED)("%s + %o %s -> %s", (state, actor, action, extra, expected) => {
    const result = run(state, actor, action, extra);
    expect(result.ok, result.error).toBe(true);
    expect(result.status).toBe(expected);
  });
});

describe("workflow: forbidden transitions", () => {
  it.each(FORBIDDEN)("%s + %o %s -> %s", (state, actor, action, extra, error) => {
    expect(run(state, actor, action, extra)).toEqual({ ok: false, error });
  });
});

describe("workflow: what each transition changes", () => {
  it("submit creates a fresh round of pending steps and notifies the first approver", () => {
    const result = run("RETURNED", requester, "SUBMIT");
    expect(result.newRound).toBe(true);
    expect(result.steps.map((s) => s.status)).toEqual(["PENDING", "PENDING", "PENDING"]);
    expect(result.effects).toEqual([{ type: "NOTIFY", to: 2, event: "REQUEST_SUBMITTED" }]);
  });

  it("submit goes straight to finance when finance is the only step", () => {
    const onlyFinance = [{ position: 1, kind: "FINANCE", assigneeId: null }];
    expect(run("DRAFT", requester, "SUBMIT", { plan: onlyFinance }).status).toBe("MANAGER_APPROVED");
  });

  it("submit needs items, a total and a justification", () => {
    const base = { status: "DRAFT", version: 1, requesterId: 3, totalMinor: 100, justification: "x", itemCount: 1 };
    const submit = (request) => decide({ request, actor: requester, action: "SUBMIT", expectedVersion: 1, plan });
    expect(submit({ ...base, itemCount: 0 })).toEqual({ ok: false, error: "empty_request" });
    expect(submit({ ...base, totalMinor: 0 })).toEqual({ ok: false, error: "empty_request" });
    expect(submit({ ...base, justification: "  " })).toEqual({ ok: false, error: "justification_required" });
  });

  it("finance approval reserves the budget", () => {
    const result = run("MANAGER_APPROVED", finance, "APPROVE");
    expect(result.effects).toContainEqual({ type: "RESERVE_BUDGET", amountMinor: TOTAL });
    expect(result.stepUpdate).toMatchObject({ position: 3, status: "APPROVED", decidedBy: 4 });
  });

  it("finance approval accepts a total equal to what is left", () => {
    const exact = { amountMinor: TOTAL + 500, committedMinor: 500 };
    expect(run("MANAGER_APPROVED", finance, "APPROVE", { budget: exact }).status).toBe("FINANCE_APPROVED");
  });

  it("cancelling after finance approval releases the budget", () => {
    expect(run("FINANCE_APPROVED", requester, "CANCEL").effects).toContainEqual({ type: "RELEASE_BUDGET", amountMinor: TOTAL });
    expect(run("SUBMITTED", requester, "CANCEL").effects).toEqual([]);
  });

  it("reject and return close the remaining steps and tell the requester", () => {
    for (const [action, event] of [["REJECT", "REQUEST_REJECTED"], ["RETURN", "REQUEST_RETURNED"]]) {
      const result = run("SUBMITTED", manager, action, { comment: " Reason " });
      expect(result.skipRemaining).toBe(true);
      expect(result.stepUpdate.comment).toBe("Reason");
      expect(result.effects).toEqual([{ type: "NOTIFY", to: "REQUESTER", event }]);
    }
  });

  it("approving a middle step notifies the next approver, or the finance queue", () => {
    expect(run("SUBMITTED", manager, "APPROVE").effects).toEqual([{ type: "NOTIFY", to: 1, event: "REQUEST_SUBMITTED" }]);
    expect(run("SUBMITTED_AT_DIRECTOR", director, "APPROVE").effects).toEqual([{ type: "NOTIFY", to: "FINANCE", event: "REQUEST_SUBMITTED" }]);
  });

  it("ordering issues the purchase order", () => {
    expect(run("FINANCE_APPROVED", finance, "ORDER").effects).toContainEqual({ type: "ISSUE_PURCHASE_ORDER" });
  });

  it("covers every status in the tables above", () => {
    const covered = new Set([...ALLOWED, ...FORBIDDEN].map(([state]) => (state === "SUBMITTED_AT_DIRECTOR" ? "SUBMITTED" : state)));
    expect([...covered].sort()).toEqual([...STATUSES].sort());
  });
});