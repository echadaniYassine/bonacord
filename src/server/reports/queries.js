import "server-only";
import { z } from "zod";
import { pool } from "@/lib/db";
import { CATEGORIES } from "@/lib/categories";
import { TIME_ZONE } from "@/lib/format";
import { canViewReports } from "@/server/auth/rbac";
import { CURRENT_STEPS, currentFiscalYear } from "@/server/requests/queries";

// The SQL reports (milestone 8a), written by hand to show CTEs and window functions.
//
// "Committed" spending = requests finance approved (the budget is reserved at that
// moment) or ordered, in their current round. Each one is dated by the finance
// approval, in the organization's time zone, and counted in its fiscal year:
// a decision that falls outside that year is clamped to January or December.
//
// Every value reaches SQL as a $n parameter. Only the org-wide roles (director,
// finance, admin) may read these reports: getReports() checks it, and so does
// the CSV route.

export const REPORTS = Object.freeze(["spending", "approval-time", "waiting", "categories", "burndown"]);
export const STEP_KINDS = Object.freeze(["LINE_MANAGER", "DIRECTOR", "FINANCE"]);

const COMMITTED = `
  committed AS (
    SELECT r.id, r.department_id, r.category, r.total_minor,
           extract(month FROM least(greatest(s.decided_at AT TIME ZONE $2,
                                             make_timestamp($1, 1, 1, 0, 0, 0)),
                                    make_timestamp($1, 12, 31, 23, 59, 59)))::int AS month
      FROM requests r
      JOIN approval_steps s ON s.request_id = r.id AND s.round = r.round
                           AND s.kind = 'FINANCE' AND s.status = 'APPROVED'
     WHERE r.status IN ('FINANCE_APPROVED', 'ORDERED') AND r.fiscal_year = $1
  )`;

/**
 * Spending by department and month: one row per department and month (zeros
 * included, from a CROSS JOIN with the 12 months), with the running total of
 * the year (window SUM ... ORDER BY month) and the department's share of the month.
 */
export async function spendingByDepartmentMonth(year, db = pool) {
  const { rows } = await db.query(
    `WITH ${COMMITTED},
     months AS (SELECT generate_series(1, 12) AS month),
     cells AS (
       SELECT d.id AS department_id, d.name AS department, m.month,
              coalesce(sum(c.total_minor), 0)::bigint AS total_minor,
              count(c.id)::int AS requests
         FROM departments d
        CROSS JOIN months m
         LEFT JOIN committed c ON c.department_id = d.id AND c.month = m.month
        GROUP BY d.id, d.name, m.month
     )
     SELECT department_id AS "departmentId", department, month, requests,
            total_minor AS "totalMinor",
            sum(total_minor) OVER (PARTITION BY department_id ORDER BY month)::bigint AS "runningMinor",
            CASE WHEN sum(total_minor) OVER (PARTITION BY month) = 0 THEN 0
                 ELSE round(100.0 * total_minor / sum(total_minor) OVER (PARTITION BY month), 1)::float
            END AS "monthSharePercent"
       FROM cells
      ORDER BY department, month`,
    [year, TIME_ZONE],
  );
  return rows.map((r) => ({ ...r, totalMinor: Number(r.totalMinor), runningMinor: Number(r.runningMinor) }));
}

/**
 * Approval time per step (line manager, director, finance) and from submission
 * to the finance approval ("TOTAL"): count, average, median and 90th percentile,
 * in days. A step starts when the previous decision of its round was made
 * (window LAG over the decided steps), or at the submission for the first one.
 */
export async function approvalTimes(year, db = pool) {
  const { rows } = await db.query(
    `WITH decided AS (
       SELECT s.kind, s.decided_at,
              coalesce(lag(s.decided_at) OVER (PARTITION BY s.request_id, s.round ORDER BY s.position),
                       r.submitted_at) AS started_at,
              r.submitted_at
         FROM approval_steps s
         JOIN requests r ON r.id = s.request_id AND r.round = s.round
        WHERE s.decided_at IS NOT NULL AND r.fiscal_year = $1
     ),
     durations AS (
       SELECT kind, extract(epoch FROM decided_at - started_at) / 86400 AS days FROM decided
       UNION ALL
       -- end to end: submission -> finance approval
       SELECT 'TOTAL', extract(epoch FROM decided_at - submitted_at) / 86400
         FROM decided WHERE kind = 'FINANCE'
     )
     SELECT kind, count(*)::int AS n,
            avg(days)::float AS "avgDays",
            percentile_cont(0.5) WITHIN GROUP (ORDER BY days)::float AS "medianDays",
            percentile_cont(0.9) WITHIN GROUP (ORDER BY days)::float AS "p90Days"
       FROM durations
      GROUP BY kind`,
    [year],
  );
  const byKind = new Map(rows.map((r) => [r.kind, r]));
  return [...STEP_KINDS, "TOTAL"].map(
    (kind) => byKind.get(kind) ?? { kind, n: 0, avgDays: null, medianDays: null, p90Days: null },
  );
}

/**
 * Requests waiting longest, per approver: for each approver (or the finance
 * queue) the number of requests waiting and the oldest one (ROW_NUMBER and
 * COUNT over a window partitioned by approver). Current state, not by year.
 */
export async function waitingByApprover({ now = new Date() } = {}, db = pool) {
  const { rows } = await db.query(
    `WITH cur AS (${CURRENT_STEPS}),
     ranked AS (
       SELECT cur.kind, cur.assignee_id, cur.waiting_since, r.number, r.title, r.total_minor,
              row_number() OVER (PARTITION BY cur.assignee_id ORDER BY cur.waiting_since, r.id) AS rank,
              count(*) OVER (PARTITION BY cur.assignee_id) AS waiting
         FROM cur JOIN requests r ON r.id = cur.request_id
     )
     SELECT k.kind, u.name AS approver, k.waiting::int AS waiting,
            k.number, k.title, k.total_minor::bigint AS "totalMinor",
            k.waiting_since AS "waitingSince",
            (extract(epoch FROM $1::timestamptz - k.waiting_since) / 86400)::float AS "waitingDays"
       FROM ranked k
       LEFT JOIN users u ON u.id = k.assignee_id
      WHERE k.rank = 1
      ORDER BY k.waiting_since, k.number`,
    [now],
  );
  return rows.map((r) => ({ ...r, totalMinor: Number(r.totalMinor) }));
}

/** Committed spending per category (all six, zeros included), with share and rank. */
export async function topCategories(year, db = pool) {
  const { rows } = await db.query(
    `WITH ${COMMITTED},
     totals AS (
       SELECT cat.category, count(c.id)::int AS requests,
              coalesce(sum(c.total_minor), 0)::bigint AS total_minor
         FROM unnest($3::text[]) AS cat (category)
         LEFT JOIN committed c ON c.category = cat.category
        GROUP BY cat.category
     )
     SELECT category, requests, total_minor AS "totalMinor",
            rank() OVER (ORDER BY total_minor DESC)::int AS rank,
            CASE WHEN sum(total_minor) OVER () = 0 THEN 0
                 ELSE round(100.0 * total_minor / sum(total_minor) OVER (), 1)::float
            END AS "sharePercent"
       FROM totals
      ORDER BY total_minor DESC, category`,
    [year, TIME_ZONE, CATEGORIES],
  );
  return rows.map((r) => ({ ...r, totalMinor: Number(r.totalMinor) }));
}

/**
 * Budget burn-down: the budget left at the end of each month (budget minus the
 * running total of committed spending), for one department or all of them,
 * next to an even pace (the budget spent in 12 equal parts). Months after the
 * current one have no value yet.
 */
export async function budgetBurndown(year, departmentId = null, { now = new Date() } = {}, db = pool) {
  const { rows } = await db.query(
    `WITH ${COMMITTED},
     budget AS (
       SELECT coalesce(sum(amount_minor), 0)::bigint AS amount_minor, count(*)::int AS budgets
         FROM budgets WHERE fiscal_year = $1 AND ($3::bigint IS NULL OR department_id = $3)
     ),
     monthly AS (
       SELECT m.month, coalesce(sum(c.total_minor), 0)::bigint AS spent_minor
         FROM generate_series(1, 12) AS m (month)
         LEFT JOIN committed c ON c.month = m.month AND ($3::bigint IS NULL OR c.department_id = $3)
        GROUP BY m.month
     ),
     last_month AS (
       -- 12 for a past year, 0 for a future one, else the current month
       SELECT CASE
                WHEN $1 < extract(year FROM $4::timestamptz AT TIME ZONE $2) THEN 12
                WHEN $1 > extract(year FROM $4::timestamptz AT TIME ZONE $2) THEN 0
                ELSE extract(month FROM $4::timestamptz AT TIME ZONE $2)::int
              END AS month
     )
     SELECT m.month, b.amount_minor AS "budgetMinor", b.budgets,
            m.spent_minor AS "spentMinor",
            CASE WHEN m.month <= l.month
                 THEN b.amount_minor - sum(m.spent_minor) OVER (ORDER BY m.month)
            END::bigint AS "remainingMinor",
            round(b.amount_minor * (12 - m.month) / 12.0)::bigint AS "evenPaceMinor"
       FROM monthly m CROSS JOIN budget b CROSS JOIN last_month l
      ORDER BY m.month`,
    [year, TIME_ZONE, departmentId, now],
  );
  const num = (v) => (v === null ? null : Number(v));
  return {
    budgetMinor: Number(rows[0]?.budgetMinor ?? 0),
    hasBudget: (rows[0]?.budgets ?? 0) > 0,
    months: rows.map((r) => ({
      month: r.month,
      spentMinor: Number(r.spentMinor),
      remainingMinor: num(r.remainingMinor),
      evenPaceMinor: Number(r.evenPaceMinor),
    })),
  };
}

/** Years that have budgets or requests (newest first), always including the current one. */
export async function reportYears(db = pool) {
  const { rows } = await db.query(
    `SELECT fiscal_year AS year FROM budgets
     UNION SELECT fiscal_year FROM requests
     UNION SELECT $1::int
     ORDER BY year DESC`,
    [currentFiscalYear()],
  );
  return rows.map((r) => r.year);
}

export async function departmentOptions(db = pool) {
  const { rows } = await db.query("SELECT id::text AS id, name FROM departments ORDER BY name");
  return rows;
}

// ?year=2026&department=3: checked against the real lists, else the defaults.
const paramsSchema = z.object({
  year: z.coerce.number().int().optional().catch(undefined),
  department: z.string().regex(/^\d{1,18}$/).optional().catch(undefined),
});

export async function parseReportParams(searchParams, db = pool) {
  const [years, departments] = await Promise.all([reportYears(db), departmentOptions(db)]);
  const raw = paramsSchema.parse({
    year: typeof searchParams?.year === "string" ? searchParams.year : undefined,
    department: typeof searchParams?.department === "string" ? searchParams.department : undefined,
  });
  const year = years.includes(raw.year) ? raw.year : currentFiscalYear();
  const department = departments.find((d) => d.id === raw.department) ?? null;
  return { year, years, department, departments };
}

/** Everything the /reports page shows, or null when the user may not see reports. */
export async function getReports(user, searchParams, { now = new Date() } = {}) {
  if (!canViewReports(user)) return null;
  const params = await parseReportParams(searchParams);
  const [spending, times, waiting, categories, burndown] = await Promise.all([
    spendingByDepartmentMonth(params.year),
    approvalTimes(params.year),
    waitingByApprover({ now }),
    topCategories(params.year),
    budgetBurndown(params.year, params.department?.id ?? null, { now }),
  ]);
  return { ...params, spending, times, waiting, categories, burndown };
}