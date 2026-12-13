import "server-only";
import { pool } from "@/lib/db";
import { canApprove, canCreateRequest, canViewBudget, canViewRequest } from "@/server/auth/rbac";
import { planChain } from "@/server/workflow/chain";
import { loadChainContext } from "./service";
import { visibleRequestsWhere } from "./visibility";

// Read side of requests: every function takes the signed-in user (from
// requireUser(), never from the browser) and returns only what that user may see.
// All values go through $n parameters.

export const currentFiscalYear = () => new Date().getUTCFullYear();

// Status groups used by the "My requests" tabs.
export const STATUS_GROUPS = Object.freeze({
  all: null,
  draft: ["DRAFT"],
  in_approval: ["SUBMITTED", "MANAGER_APPROVED"],
  returned: ["RETURNED"],
  approved: ["FINANCE_APPROVED", "ORDERED"],
  closed: ["REJECTED", "CANCELLED"],
});
const OPEN_STATUSES = ["DRAFT", "SUBMITTED", "MANAGER_APPROVED", "RETURNED"];

// The step each request in approval is waiting on (the first PENDING step of
// its current round), with the moment it started waiting: the previous
// decision in this round, or the submission.
export const CURRENT_STEPS = `
  SELECT DISTINCT ON (s.request_id)
         s.request_id, s.kind, s.assignee_id,
         coalesce((SELECT max(p.decided_at) FROM approval_steps p
                    WHERE p.request_id = s.request_id AND p.round = s.round AND p.position < s.position),
                  r.submitted_at) AS waiting_since
    FROM approval_steps s
    JOIN requests r ON r.id = s.request_id AND r.round = s.round
   WHERE s.status = 'PENDING' AND r.status IN ('SUBMITTED', 'MANAGER_APPROVED')
   ORDER BY s.request_id, s.position`;

// Same rule as canDecideStep() in workflow/machine.js: a named approver, or any
// finance user for the finance queue, and never the requester themself.
export const MY_TURN = `
  r.requester_id <> $1
  AND ((cur.kind <> 'FINANCE' AND cur.assignee_id = $1) OR (cur.kind = 'FINANCE' AND $2 = 'FINANCE'))`;

/** Requests whose current step this user must decide, oldest wait first. */
export async function listAwaitingMyDecision(user, { limit = 5 } = {}) {
  if (!canApprove(user)) return { total: 0, oldestSince: null, rows: [] };
  const { rows } = await pool.query(
    `WITH cur AS (${CURRENT_STEPS})
     SELECT r.number, r.title, r.status, r.total_minor AS "totalMinor",
            u.name AS "requesterName", d.name AS "departmentName",
            cur.waiting_since AS "waitingSince",
            count(*) OVER () AS total
       FROM cur
       JOIN requests r ON r.id = cur.request_id
       JOIN users u ON u.id = r.requester_id
       JOIN departments d ON d.id = r.department_id
      WHERE ${MY_TURN}
      ORDER BY cur.waiting_since, r.id
      LIMIT $3`,
    [user.id, user.role, limit],
  );
  return {
    total: rows[0] ? Number(rows[0].total) : 0,
    oldestSince: rows[0]?.waitingSince ?? null,
    rows: rows.map(({ total, ...row }) => row),
  };
}

export async function countAwaitingMyDecision(user) {
  if (!canApprove(user)) return 0;
  const { rows } = await pool.query(
    `WITH cur AS (${CURRENT_STEPS})
     SELECT count(*)::int AS n FROM cur JOIN requests r ON r.id = cur.request_id WHERE ${MY_TURN}`,
    [user.id, user.role],
  );
  return rows[0].n;
}

export async function countUnreadNotifications(user) {
  const { rows } = await pool.query(
    "SELECT count(*)::int AS n FROM notifications WHERE recipient_id = $1 AND read_at IS NULL",
    [user.id],
  );
  return rows[0].n;
}

/** The user's own requests, newest activity first, with a count per tab. */
export async function listMyRequests(user, { group = "all", limit = 100 } = {}) {
  const statuses = STATUS_GROUPS[group] ?? null;
  const [list, counts] = await Promise.all([
    pool.query(
      `SELECT r.number, r.title, r.status, r.total_minor AS "totalMinor",
              r.created_at AS "createdAt", r.updated_at AS "updatedAt", r.needed_by AS "neededBy",
              (SELECT count(*)::int FROM request_items i WHERE i.request_id = r.id) AS "itemCount"
         FROM requests r
        WHERE r.requester_id = $1 AND ($2::text[] IS NULL OR r.status = ANY($2))
        ORDER BY r.updated_at DESC, r.id DESC
        LIMIT $3`,
      [user.id, statuses, limit],
    ),
    countMyRequestsByStatus(user),
  ]);
  const groupCounts = Object.fromEntries(
    Object.entries(STATUS_GROUPS).map(([key, list]) => [
      key,
      Object.entries(counts).reduce((sum, [status, n]) => (list === null || list.includes(status) ? sum + n : sum), 0),
    ]),
  );
  return { rows: list.rows, groupCounts };
}

/** { DRAFT: 1, SUBMITTED: 2, ... } for the user's own requests. */
export async function countMyRequestsByStatus(user) {
  const { rows } = await pool.query(
    "SELECT status, count(*)::int AS n FROM requests WHERE requester_id = $1 GROUP BY status",
    [user.id],
  );
  return Object.fromEntries(rows.map((r) => [r.status, r.n]));
}

/** Requests the user may see, most recently changed first (employee and admin dashboards). */
export async function listRecentVisibleRequests(user, { limit = 5 } = {}) {
  const where = visibleRequestsWhere(user, { offset: 1 });
  const { rows } = await pool.query(
    `SELECT r.number, r.title, r.status, r.total_minor AS "totalMinor", r.updated_at AS "updatedAt",
            u.name AS "requesterName"
       FROM requests r JOIN users u ON u.id = r.requester_id
      WHERE ${where.sql}
      ORDER BY r.updated_at DESC, r.id DESC
      LIMIT $1`,
    [limit, ...where.params],
  );
  return rows;
}

// Department of the user for managers (and employees, for their own aggregate
// numbers); null = whole organization for the org-wide roles.
const scopeDepartment = (user) => (["MANAGER", "EMPLOYEE"].includes(user.role) ? user.departmentId : null);

/** Mean and median days from submission to finance approval, over the last 90 days. */
export async function approvalTimeStats(user) {
  const { rows } = await pool.query(
    `SELECT count(*)::int AS n,
            avg(extract(epoch FROM s.decided_at - r.submitted_at) / 86400)::float AS mean,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM s.decided_at - r.submitted_at) / 86400)::float AS median
       FROM requests r
       JOIN approval_steps s ON s.request_id = r.id AND s.round = r.round
                            AND s.kind = 'FINANCE' AND s.status = 'APPROVED'
      WHERE s.decided_at > now() - interval '90 days'
        AND ($1::bigint IS NULL OR r.department_id = $1)`,
    [scopeDepartment(user)],
  );
  return rows[0].n > 0 ? rows[0] : null;
}

/** Budget of the user's department (manager) or of the whole organization (org-wide roles). */
export async function budgetSummary(user, fiscalYear = currentFiscalYear()) {
  const departmentId = user.role === "MANAGER" ? user.departmentId : null;
  if (departmentId ? !canViewBudget(user, departmentId) : !["DIRECTOR", "FINANCE", "ADMIN"].includes(user.role)) {
    return null;
  }
  const { rows } = await pool.query(
    `SELECT coalesce(sum(b.amount_minor), 0)::bigint AS "amountMinor",
            coalesce(sum(b.committed_minor), 0)::bigint AS "committedMinor",
            count(*)::int AS budgets,
            max(d.name) FILTER (WHERE $2::bigint IS NOT NULL) AS "departmentName"
       FROM budgets b JOIN departments d ON d.id = b.department_id
      WHERE b.fiscal_year = $1 AND ($2::bigint IS NULL OR b.department_id = $2)`,
    [fiscalYear, departmentId],
  );
  const row = rows[0];
  if (row.budgets === 0) return null;
  const amountMinor = Number(row.amountMinor);
  const committedMinor = Number(row.committedMinor);
  return {
    fiscalYear,
    departmentName: row.departmentName,
    amountMinor,
    committedMinor,
    availableMinor: amountMinor - committedMinor,
    usedPercent: amountMinor > 0 ? Math.round((committedMinor / amountMinor) * 100) : 0,
  };
}

/** Org-wide counts for finance, director and admin dashboards. */
export async function organizationCounts(user) {
  const where = visibleRequestsWhere(user);
  const { rows } = await pool.query(
    `SELECT count(*) FILTER (WHERE r.status IN ('SUBMITTED', 'MANAGER_APPROVED'))::int AS "inApproval",
            count(*) FILTER (WHERE r.status = 'FINANCE_APPROVED')::int AS "readyToOrder",
            count(*) FILTER (WHERE r.status = 'ORDERED' AND r.updated_at > date_trunc('month', now()))::int AS "orderedThisMonth",
            (SELECT count(*)::int FROM users WHERE active) AS "activeUsers"
       FROM requests r
      WHERE ${where.sql}`,
    where.params,
  );
  return rows[0];
}

/** Last events on requests the user may see: submissions, decisions, purchase orders. */
export async function recentActivity(user, { limit = 5 } = {}) {
  const where = visibleRequestsWhere(user, { offset: 1 });
  const { rows } = await pool.query(
    // Each branch keeps only its own latest rows (read from a decided_at /
    // submitted_at / issued_at index) before the three are merged.
    `SELECT * FROM (
       (SELECT 'SUBMITTED' AS event, r.submitted_at AS at, u.name AS actor, r.number, r.title
          FROM requests r JOIN users u ON u.id = r.requester_id
         WHERE r.submitted_at IS NOT NULL AND ${where.sql}
         ORDER BY r.submitted_at DESC LIMIT $1)
       UNION ALL
       (SELECT s.status, s.decided_at, du.name, r.number, r.title
          FROM approval_steps s
          JOIN requests r ON r.id = s.request_id
          JOIN users du ON du.id = s.decided_by
         WHERE s.decided_at IS NOT NULL AND ${where.sql}
         ORDER BY s.decided_at DESC LIMIT $1)
       UNION ALL
       (SELECT 'ORDERED', po.issued_at, iu.name, r.number, r.title
          FROM purchase_orders po
          JOIN requests r ON r.id = po.request_id
          JOIN users iu ON iu.id = po.issued_by
         WHERE ${where.sql}
         ORDER BY po.issued_at DESC LIMIT $1)
     ) events
     ORDER BY at DESC
     LIMIT $1`,
    [limit, ...where.params],
  );
  return rows;
}

/** Everything the dashboard needs, loaded in parallel, by role. */
export async function getDashboard(user) {
  const approver = canApprove(user);
  const requester = canCreateRequest(user);
  const [awaiting, stats, budget, myCounts, recent, org, activity] = await Promise.all([
    approver ? listAwaitingMyDecision(user, { limit: 5 }) : null,
    approvalTimeStats(user),
    budgetSummary(user),
    requester ? countMyRequestsByStatus(user) : null,
    approver ? null : listRecentVisibleRequests(user, { limit: 5 }),
    ["DIRECTOR", "FINANCE", "ADMIN"].includes(user.role) ? organizationCounts(user) : null,
    recentActivity(user, { limit: 5 }),
  ]);
  const open = myCounts ? OPEN_STATUSES.reduce((sum, s) => sum + (myCounts[s] ?? 0), 0) : 0;
  return { awaiting, stats, budget, myCounts, myOpen: open, recent, org, activity };
}

/**
 * What the request form shows beside the fields, for the signed-in requester:
 * - what is left in their department's budget this year (the amount only:
 *   totals stay for managers and above),
 * - the approval path for any total: every step with the amount from which it
 *   applies, so the form can show the right people as the total changes.
 */
export async function getRequestFormContext(user, fiscalYear = currentFiscalYear()) {
  if (!canCreateRequest(user)) return null;
  const [budget, chain, finance] = await Promise.all([
    pool.query(
      `SELECT (amount_minor - committed_minor)::bigint AS available
         FROM budgets WHERE department_id = $1 AND fiscal_year = $2`,
      [user.departmentId, fiscalYear],
    ),
    loadChainContext(pool),
    pool.query("SELECT name FROM users WHERE role = 'FINANCE' AND active AND id <> $1 ORDER BY name", [user.id]),
  ]);

  // Plan as if the total were huge: every rule applies. Each step keeps its
  // threshold; the form hides the ones above the current total.
  const thresholds = Object.fromEntries(chain.rules.filter((r) => r.active).map((r) => [r.kind, r.minTotalMinor]));
  const requester = chain.usersById.get(String(user.id));
  const plan = planChain({ requester, totalMinor: Number.MAX_SAFE_INTEGER, rules: chain.rules, usersById: chain.usersById });
  const path = plan.ok
    ? plan.steps.map((step) => ({
        kind: step.kind,
        minTotalMinor: thresholds[step.kind] ?? 0,
        name: step.kind === "FINANCE" ? finance.rows.map((r) => r.name).join(", ") : chain.usersById.get(String(step.assigneeId))?.name,
      }))
    : null;

  return {
    availableMinor: budget.rows[0] ? Number(budget.rows[0].available) : null,
    path,
  };
}

/** A request the user may still edit (their own, DRAFT or RETURNED), with its items; else null. */
export async function getEditableRequest(user, number) {
  const { rows } = await pool.query(
    `SELECT r.id, r.number, r.status, r.version, r.title, r.justification, r.category,
            to_char(r.needed_by, 'YYYY-MM-DD') AS "neededBy",
            ret.comment AS "returnComment", ru.name AS "returnedBy"
       FROM requests r
       LEFT JOIN LATERAL (
         SELECT s.comment, s.decided_by FROM approval_steps s
          WHERE s.request_id = r.id AND s.round = r.round AND s.status = 'RETURNED'
          ORDER BY s.position DESC LIMIT 1
       ) ret ON r.status = 'RETURNED'
       LEFT JOIN users ru ON ru.id = ret.decided_by
      WHERE r.number = $1 AND r.requester_id = $2 AND r.status IN ('DRAFT', 'RETURNED')`,
    [number, user.id],
  );
  if (!rows[0]) return null;
  const items = await pool.query(
    `SELECT description, quantity, unit_price_minor::bigint AS "unitPriceMinor"
       FROM request_items WHERE request_id = $1 ORDER BY position`,
    [rows[0].id],
  );
  const { id, ...request } = rows[0];
  return { ...request, items: items.rows.map((i) => ({ ...i, unitPriceMinor: Number(i.unitPriceMinor) })) };
}
/**
 * Everything the request page shows, or null when the user may not see it
 * (the page then answers 404 either way, so it never reveals that a number exists).
 */
export async function getRequestDetail(user, number) {
  const { rows } = await pool.query(
    `SELECT r.id, r.number, r.status, r.version, r.round, r.title, r.justification, r.category,
            r.requester_id AS "requesterId", r.department_id AS "departmentId", r.fiscal_year AS "fiscalYear",
            r.total_minor::bigint AS "totalMinor", r.needed_by AS "neededBy",
            r.created_at AS "createdAt", r.submitted_at AS "submittedAt",
            u.name AS "requesterName", d.name AS "departmentName",
            po.po_number AS "poNumber", po.issued_at AS "poIssuedAt", ib.name AS "poIssuedByName"
       FROM requests r
       JOIN users u ON u.id = r.requester_id
       JOIN departments d ON d.id = r.department_id
       LEFT JOIN purchase_orders po ON po.request_id = r.id
       LEFT JOIN users ib ON ib.id = po.issued_by
      WHERE r.number = $1`,
    [number],
  );
  const row = rows[0];
  if (!row || !canViewRequest(user, row)) return null;

  const [items, steps, budget] = await Promise.all([
    pool.query(
      `SELECT position, description, quantity, unit_price_minor::bigint AS "unitPriceMinor",
              line_total_minor::bigint AS "lineTotalMinor"
         FROM request_items WHERE request_id = $1 ORDER BY position`,
      [row.id],
    ),
    pool.query(
      `SELECT s.round, s.position, s.kind, s.status, s.comment, s.decided_at AS "decidedAt",
              s.assignee_id AS "assigneeId", a.name AS "assigneeName", db.name AS "decidedByName"
         FROM approval_steps s
         LEFT JOIN users a ON a.id = s.assignee_id
         LEFT JOIN users db ON db.id = s.decided_by
        WHERE s.request_id = $1
        ORDER BY s.round, s.position`,
      [row.id],
    ),
    canViewBudget(user, row.departmentId)
      ? pool.query(
          `SELECT amount_minor::bigint AS "amountMinor", committed_minor::bigint AS "committedMinor"
             FROM budgets WHERE department_id = $1 AND fiscal_year = $2`,
          [row.departmentId, row.fiscalYear],
        )
      : null,
  ]);

  const { id, ...request } = row;
  const num = (v) => Number(v);
  const b = budget?.rows[0];
  return {
    ...request,
    totalMinor: num(request.totalMinor),
    items: items.rows.map((i) => ({ ...i, unitPriceMinor: num(i.unitPriceMinor), lineTotalMinor: num(i.lineTotalMinor) })),
    steps: steps.rows,
    budget: b ? { amountMinor: num(b.amountMinor), committedMinor: num(b.committedMinor) } : null,
  };
}