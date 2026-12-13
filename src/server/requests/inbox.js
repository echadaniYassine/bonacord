import "server-only";
import { z } from "zod";
import { pool } from "@/lib/db";
import { parseAmount } from "@/lib/amount";
import { TIME_ZONE } from "@/lib/format";
import { canApprove } from "@/server/auth/rbac";
import { CURRENT_STEPS, MY_TURN } from "./queries";
import { visibleRequestsWhere } from "./visibility";

// The Approvals page ("inbox"): what waits for the signed-in user, and what
// they decided before. Filters come from the URL, so they are parsed and
// checked here (never put into SQL as text: every value is a $n parameter).

export const INBOX_TABS = Object.freeze(["todo", "to_order", "decided"]);
// Tabs each approver sees: "to_order" (approved, waiting for the purchase order) is finance's.
export const tabsFor = (user) => INBOX_TABS.filter((tab) => tab !== "to_order" || user?.role === "FINANCE");
export const TODO_STATUSES = Object.freeze(["SUBMITTED", "MANAGER_APPROVED"]);
export const DECISIONS = Object.freeze(["APPROVED", "RETURNED", "REJECTED"]);
const ORG_WIDE = ["DIRECTOR", "FINANCE", "ADMIN"];
const LIMIT = 100;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => !Number.isNaN(Date.parse(s)));
const optional = (schema) => z.preprocess((v) => (v === "" || v == null ? undefined : v), schema.optional());
const amount = z.string().transform((s, ctx) => {
  const minor = parseAmount(s);
  if (minor === null) ctx.addIssue({ code: "custom", message: "amount" });
  return minor;
});

const filtersSchema = z.object({
  tab: z.enum(INBOX_TABS).catch("todo"),
  status: optional(z.string()),
  department: optional(z.coerce.number().int().positive()),
  from: optional(isoDate),
  to: optional(isoDate),
  min: optional(amount),
  max: optional(amount),
});

const first = (v) => (Array.isArray(v) ? v[0] : v);

/**
 * URL search params -> clean filters. A value that does not parse is dropped
 * (and reported in `invalid`, so the page can say so) instead of failing the page.
 */
export function parseInboxFilters(searchParams = {}, tabs = INBOX_TABS) {
  const raw = Object.fromEntries(
    ["tab", "status", "department", "from", "to", "min", "max"].map((key) => [key, first(searchParams[key])]),
  );
  const filters = { tab: tabs.includes(raw.tab) ? raw.tab : "todo" };
  const invalid = [];
  for (const key of ["department", "from", "to", "min", "max"]) {
    if (raw[key] === undefined || raw[key] === "") continue;
    const parsed = filtersSchema.shape[key].safeParse(raw[key]);
    if (parsed.success && parsed.data !== undefined) filters[key] = parsed.data;
    else invalid.push(key);
  }
  const allowed = filters.tab === "todo" ? TODO_STATUSES : filters.tab === "decided" ? DECISIONS : [];
  if (raw.status) {
    if (allowed.includes(raw.status)) filters.status = raw.status;
    else invalid.push("status");
  }
  return { filters, invalid, raw };
}

// Adds the shared filters (department, dates, amounts) as SQL conditions.
// `dateColumn` is the moment the dates apply to (submitted or decided).
function filterSql(filters, params, dateColumn) {
  const add = (value) => `$${params.push(value)}`;
  const where = [];
  if (filters.department) where.push(`r.department_id = ${add(filters.department)}`);
  if (filters.from) where.push(`${dateColumn} >= (${add(filters.from)}::date)::timestamp AT TIME ZONE ${add(TIME_ZONE)}`);
  if (filters.to) where.push(`${dateColumn} < (${add(filters.to)}::date + 1)::timestamp AT TIME ZONE ${add(TIME_ZONE)}`);
  if (filters.min != null) where.push(`r.total_minor >= ${add(filters.min)}`);
  if (filters.max != null) where.push(`r.total_minor <= ${add(filters.max)}`);
  return where;
}

const num = (v) => Number(v);

/** Requests whose current step this user decides, oldest wait first. */
export async function listToDecide(user, filters = {}) {
  if (!canApprove(user)) return [];
  const params = [user.id, user.role];
  const where = [MY_TURN, ...filterSql(filters, params, "r.submitted_at")];
  if (filters.status) where.push(`r.status = $${params.push(filters.status)}`);
  const { rows } = await pool.query(
    `WITH cur AS (${CURRENT_STEPS})
     SELECT r.number, r.title, r.status, r.version, r.total_minor::bigint AS "totalMinor",
            r.submitted_at AS "submittedAt", cur.kind AS "stepKind", cur.waiting_since AS "waitingSince",
            u.name AS "requesterName", d.name AS "departmentName",
            (SELECT count(*)::int FROM request_items i WHERE i.request_id = r.id) AS "itemCount"
       FROM cur
       JOIN requests r ON r.id = cur.request_id
       JOIN users u ON u.id = r.requester_id
       JOIN departments d ON d.id = r.department_id
      WHERE ${where.join(" AND ")}
      ORDER BY cur.waiting_since, r.id
      LIMIT ${LIMIT}`,
    params,
  );
  return rows.map((r) => ({ ...r, totalMinor: num(r.totalMinor) }));
}

/** Finance: requests approved by finance and waiting for their purchase order, oldest approval first. */
export async function listToOrder(user, filters = {}) {
  if (user?.role !== "FINANCE" || !user.active) return [];
  const params = [user.id];
  const where = filterSql(filters, params, "f.decided_at");
  // Start from the few requests in FINANCE_APPROVED (status index), not from
  // every finance approval ever made: MATERIALIZED keeps the planner on that path.
  const { rows } = await pool.query(
    `WITH ready AS MATERIALIZED (
       SELECT * FROM requests WHERE status = 'FINANCE_APPROVED' AND requester_id <> $1
     )
     SELECT r.number, r.title, r.status, r.version, r.total_minor::bigint AS "totalMinor",
            f.decided_at AS "approvedAt", fu.name AS "approvedByName",
            u.name AS "requesterName", d.name AS "departmentName"
       FROM ready r
       JOIN approval_steps f ON f.request_id = r.id AND f.round = r.round AND f.kind = 'FINANCE' AND f.status = 'APPROVED'
       LEFT JOIN users fu ON fu.id = f.decided_by
       JOIN users u ON u.id = r.requester_id
       JOIN departments d ON d.id = r.department_id
      WHERE ${where.length ? where.join(" AND ") : "true"}
      ORDER BY f.decided_at, r.id
      LIMIT ${LIMIT}`,
    params,
  );
  return rows.map((r) => ({ ...r, totalMinor: num(r.totalMinor) }));
}

/** Decisions this user took (approve, return, reject), newest first. */
export async function listDecidedByMe(user, filters = {}) {
  if (!canApprove(user)) return [];
  const params = [user.id];
  const visible = visibleRequestsWhere(user, { alias: "r", offset: params.length });
  params.push(...visible.params);
  const where = [
    "s.decided_by = $1",
    `s.status IN (${DECISIONS.map((d) => `'${d}'`).join(", ")})`,
    visible.sql,
    ...filterSql(filters, params, "s.decided_at"),
  ];
  if (filters.status) where.push(`s.status = $${params.push(filters.status)}`);
  const { rows } = await pool.query(
    `SELECT r.number, r.title, r.status, r.total_minor::bigint AS "totalMinor",
            s.kind AS "stepKind", s.status AS decision, s.decided_at AS "decidedAt", s.comment, s.round,
            u.name AS "requesterName", d.name AS "departmentName"
       FROM approval_steps s
       JOIN requests r ON r.id = s.request_id
       JOIN users u ON u.id = r.requester_id
       JOIN departments d ON d.id = r.department_id
      WHERE ${where.join(" AND ")}
      ORDER BY s.decided_at DESC, s.id DESC
      LIMIT ${LIMIT}`,
    params,
  );
  return rows.map((r) => ({ ...r, totalMinor: num(r.totalMinor) }));
}

/** Tab counts (without filters) and the departments the filter can offer. */
export async function inboxContext(user) {
  if (!canApprove(user)) return { counts: { todo: 0, to_order: 0, decided: 0 }, departments: [] };
  const [todo, decided, departments, toOrder] = await Promise.all([
    pool.query(
      `WITH cur AS (${CURRENT_STEPS})
       SELECT count(*)::int AS n FROM cur JOIN requests r ON r.id = cur.request_id WHERE ${MY_TURN}`,
      [user.id, user.role],
    ),
    pool.query(
      `SELECT count(*)::int AS n FROM approval_steps s
        WHERE s.decided_by = $1 AND s.status IN (${DECISIONS.map((d) => `'${d}'`).join(", ")})`,
      [user.id],
    ),
    // A manager only ever sees their own department: no department filter for them.
    ORG_WIDE.includes(user.role) ? pool.query("SELECT id, name FROM departments ORDER BY name") : null,
    user.role === "FINANCE"
      ? pool.query("SELECT count(*)::int AS n FROM requests WHERE status = 'FINANCE_APPROVED' AND requester_id <> $1", [user.id])
      : null,
  ]);
  return {
    counts: { todo: todo.rows[0].n, to_order: toOrder?.rows[0].n ?? 0, decided: decided.rows[0].n },
    departments: departments?.rows.map((d) => ({ id: Number(d.id), name: d.name })) ?? [],
  };
}

/** Everything the Approvals page needs, from the raw URL search params. */
export async function getInbox(user, searchParams) {
  const tabs = tabsFor(user);
  const { filters, invalid, raw } = parseInboxFilters(searchParams, tabs);
  const list = { todo: listToDecide, to_order: listToOrder, decided: listDecidedByMe }[filters.tab];
  const [rows, context] = await Promise.all([
    list(user, filters),
    inboxContext(user),
  ]);
  return { filters, invalid, raw, rows, tabs, limit: LIMIT, ...context };
}