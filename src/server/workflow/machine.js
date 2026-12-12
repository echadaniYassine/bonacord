// The request workflow as one pure function: given a request, its approval
// steps, who is acting and what they want to do, it returns either an error
// code or exactly what must change. No database, no Next.js, no clock:
// the service layer (milestone 5-6) applies the result inside a transaction.
//
// Statuses
//   DRAFT             being written by the requester
//   SUBMITTED         waiting for the approval steps before finance
//   MANAGER_APPROVED  every step before finance approved, waiting for finance
//   FINANCE_APPROVED  finance approved, budget reserved, waiting for the purchase order
//   ORDERED           purchase order issued (final)
//   RETURNED          sent back to the requester for changes
//   REJECTED          refused (final)
//   CANCELLED         withdrawn (final)

export const STATUSES = Object.freeze([
  "DRAFT", "SUBMITTED", "MANAGER_APPROVED", "FINANCE_APPROVED",
  "ORDERED", "RETURNED", "REJECTED", "CANCELLED",
]);
export const FINAL_STATUSES = Object.freeze(["ORDERED", "REJECTED", "CANCELLED"]);
export const ACTIONS = Object.freeze(["EDIT", "SUBMIT", "APPROVE", "REJECT", "RETURN", "CANCEL", "ORDER"]);

const EDITABLE = ["DRAFT", "RETURNED"];
const IN_APPROVAL = ["SUBMITTED", "MANAGER_APPROVED"];
const CANCELLABLE_BY_REQUESTER = ["DRAFT", "RETURNED", "SUBMITTED", "MANAGER_APPROVED", "FINANCE_APPROVED"];

const sameId = (a, b) => a != null && b != null && String(a) === String(b);
const fail = (error) => ({ ok: false, error });
const hasText = (value) => typeof value === "string" && value.trim().length > 0;

// The step that must be decided now: the first PENDING one, by position.
export function currentStep(steps) {
  return [...steps].sort((a, b) => a.position - b.position).find((s) => s.status === "PENDING") ?? null;
}

// May this user decide this step? Separation of duties is checked here too.
export function canDecideStep(actor, request, step) {
  if (!actor?.active || !step || sameId(actor.id, request.requesterId)) return false;
  if (step.kind === "FINANCE") return actor.role === "FINANCE";
  return sameId(actor.id, step.assigneeId);
}

/**
 * @param {object} input
 * @param {{status, version, requesterId, totalMinor, justification, itemCount}} input.request
 * @param {{position, kind, assigneeId, status}[]} input.steps   steps of the current round
 * @param {{id, role, active}} input.actor                       the signed-in user (from the session)
 * @param {string} input.action                                 one of ACTIONS
 * @param {number} input.expectedVersion                         version the user saw (optimistic lock)
 * @param {string} [input.comment]
 * @param {{position, kind, assigneeId}[]} [input.plan]          for SUBMIT: result of planChain()
 * @param {{amountMinor, committedMinor}} [input.budget]         for the finance approval
 * @returns {{ok: true, status, newRound?, steps?, stepUpdate?, effects}} | {ok: false, error}
 */
export function decide({ request, steps = [], actor, action, expectedVersion, comment = "", plan, budget }) {
  if (!ACTIONS.includes(action)) return fail("unknown_action");
  if (!actor?.active) return fail("not_allowed");
  // Someone changed the request since this user loaded it: never act on stale data.
  if (expectedVersion !== request.version) return fail("stale");
  if (FINAL_STATUSES.includes(request.status)) return fail("illegal_transition");

  const isRequester = sameId(actor.id, request.requesterId);

  switch (action) {
    case "EDIT": {
      if (!isRequester) return fail("not_allowed");
      if (!EDITABLE.includes(request.status)) return fail("illegal_transition");
      return { ok: true, status: request.status, effects: [] };
    }

    case "SUBMIT": {
      if (!isRequester) return fail("not_allowed");
      if (!EDITABLE.includes(request.status)) return fail("illegal_transition");
      if (!(request.itemCount > 0) || !(request.totalMinor > 0)) return fail("empty_request");
      if (!hasText(request.justification)) return fail("justification_required");
      if (!plan?.length || !plan.some((s) => s.kind === "FINANCE")) return fail("no_plan");
      const newSteps = plan.map((s) => ({ ...s, status: "PENDING" }));
      const first = currentStep(newSteps);
      return {
        ok: true,
        // Only finance left (no other rule applied): skip straight to finance.
        status: first.kind === "FINANCE" ? "MANAGER_APPROVED" : "SUBMITTED",
        newRound: true, // a resubmission starts a fresh chain; old decisions stay in history
        steps: newSteps,
        effects: [notifyStep(first)],
      };
    }

    case "APPROVE":
    case "REJECT":
    case "RETURN": {
      if (!IN_APPROVAL.includes(request.status)) return fail("illegal_transition");
      const step = currentStep(steps);
      if (!step) return fail("illegal_transition");
      if (!canDecideStep(actor, request, step)) return fail("not_allowed");
      if (action !== "APPROVE" && !hasText(comment)) return fail("comment_required");

      if (action === "REJECT") {
        return {
          ok: true,
          status: "REJECTED",
          stepUpdate: { position: step.position, status: "REJECTED", decidedBy: actor.id, comment: comment.trim() },
          skipRemaining: true,
          effects: [{ type: "NOTIFY", to: "REQUESTER", event: "REQUEST_REJECTED" }],
        };
      }
      if (action === "RETURN") {
        return {
          ok: true,
          status: "RETURNED",
          stepUpdate: { position: step.position, status: "RETURNED", decidedBy: actor.id, comment: comment.trim() },
          skipRemaining: true,
          effects: [{ type: "NOTIFY", to: "REQUESTER", event: "REQUEST_RETURNED" }],
        };
      }

      const stepUpdate = { position: step.position, status: "APPROVED", decidedBy: actor.id, comment: comment.trim() };
      if (step.kind === "FINANCE") {
        // Last step: reserve the amount. The database row lock and CHECK make this safe
        // under concurrency; this check gives a clear message before trying.
        if (!budget) return fail("budget_missing");
        if (budget.amountMinor - budget.committedMinor < request.totalMinor) return fail("insufficient_budget");
        return {
          ok: true,
          status: "FINANCE_APPROVED",
          stepUpdate,
          effects: [
            { type: "RESERVE_BUDGET", amountMinor: request.totalMinor },
            { type: "NOTIFY", to: "REQUESTER", event: "REQUEST_APPROVED" },
          ],
        };
      }
      const remaining = steps.filter((s) => s.status === "PENDING" && s.position !== step.position);
      const next = currentStep(remaining);
      return {
        ok: true,
        status: next.kind === "FINANCE" ? "MANAGER_APPROVED" : "SUBMITTED",
        stepUpdate,
        effects: [notifyStep(next)],
      };
    }

    case "CANCEL": {
      const financeCancels = actor.role === "FINANCE" && !isRequester && request.status === "FINANCE_APPROVED";
      if (!(isRequester && CANCELLABLE_BY_REQUESTER.includes(request.status)) && !financeCancels) {
        return fail(isRequester ? "illegal_transition" : "not_allowed");
      }
      if (financeCancels && !hasText(comment)) return fail("comment_required");
      const effects = [];
      if (request.status === "FINANCE_APPROVED") effects.push({ type: "RELEASE_BUDGET", amountMinor: request.totalMinor });
      if (financeCancels) effects.push({ type: "NOTIFY", to: "REQUESTER", event: "REQUEST_CANCELLED" });
      return { ok: true, status: "CANCELLED", skipRemaining: IN_APPROVAL.includes(request.status), effects };
    }

    case "ORDER": {
      if (request.status !== "FINANCE_APPROVED") return fail("illegal_transition");
      if (actor.role !== "FINANCE" || isRequester) return fail("not_allowed");
      return {
        ok: true,
        status: "ORDERED",
        effects: [
          { type: "ISSUE_PURCHASE_ORDER" },
          { type: "NOTIFY", to: "REQUESTER", event: "PO_ISSUED" },
        ],
      };
    }

    default:
      return fail("unknown_action");
  }
}

// Who to tell that a step is waiting: a named approver, or the finance queue.
function notifyStep(step) {
  return step.kind === "FINANCE"
    ? { type: "NOTIFY", to: "FINANCE", event: "REQUEST_SUBMITTED" }
    : { type: "NOTIFY", to: step.assigneeId, event: "REQUEST_SUBMITTED" };
}