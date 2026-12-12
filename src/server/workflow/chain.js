// Builds the approval chain for one request from the rules stored in the
// approval_rules table. Pure function: the caller loads the data, this decides.
//
// Step kinds:
//   LINE_MANAGER  the requester's first active superior (users.reports_to)
//   DIRECTOR      the first active DIRECTOR above the requester
//   FINANCE       any active finance user except the requester (a shared queue)
//
// A rule applies when the request total is >= its min_total_minor.
// If two steps resolve to the same person (a manager's line manager is the
// director), that person approves once: the later step is dropped.

export const STEP_KINDS = Object.freeze(["LINE_MANAGER", "DIRECTOR", "FINANCE"]);
const APPROVER_ROLES = ["MANAGER", "DIRECTOR"];
const MAX_DEPTH = 20; // a reporting line longer than this means bad data (or a cycle)

// Walks up users.reports_to from the requester. Returns the first user that
// matches `accept`, skipping inactive people (their own superior takes over).
function findAbove(requester, usersById, accept) {
  let current = requester;
  for (let depth = 0; depth < MAX_DEPTH; depth++) {
    const bossId = current.reportsTo;
    if (bossId == null) return null;
    const boss = usersById.get(String(bossId));
    if (!boss) return null;
    if (String(boss.id) === String(requester.id)) return null; // cycle back to the requester
    if (boss.active && accept(boss)) return boss;
    current = boss;
  }
  return null;
}

/**
 * @param {object} input
 * @param {{id, role, reportsTo, active}} input.requester
 * @param {number} input.totalMinor              request total in minor units
 * @param {{kind, minTotalMinor, position, active}[]} input.rules
 * @param {Map<string, {id, role, reportsTo, active}>} input.usersById
 * @returns {{ok: true, steps: {position, kind, assigneeId}[]} | {ok: false, error: string, kind?: string}}
 */
export function planChain({ requester, totalMinor, rules, usersById }) {
  const applicable = rules
    .filter((rule) => rule.active && totalMinor >= rule.minTotalMinor)
    .sort((a, b) => a.position - b.position);

  if (!applicable.some((rule) => rule.kind === "FINANCE")) {
    return { ok: false, error: "no_finance_step" }; // finance must always check the budget
  }

  const steps = [];
  const seen = new Set();
  for (const rule of applicable) {
    if (rule.kind === "FINANCE") {
      steps.push({ kind: "FINANCE", assigneeId: null });
      continue;
    }
    const approver =
      rule.kind === "LINE_MANAGER"
        ? findAbove(requester, usersById, (u) => APPROVER_ROLES.includes(u.role))
        : findAbove(requester, usersById, (u) => u.role === "DIRECTOR");
    if (!approver) return { ok: false, error: "no_approver", kind: rule.kind };
    if (seen.has(String(approver.id))) continue; // same person already approves earlier
    seen.add(String(approver.id));
    steps.push({ kind: rule.kind, assigneeId: approver.id });
  }

  // Finance always decides last: it reserves the budget after every other approval.
  steps.sort((a, b) => (a.kind === "FINANCE") - (b.kind === "FINANCE"));
  return { ok: true, steps: steps.map((step, i) => ({ position: i + 1, ...step })) };
}