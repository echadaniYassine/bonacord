import "server-only";
import { z } from "zod";
import { pool } from "@/lib/db";
import { TIME_ZONE } from "@/lib/format";
import { canViewAuditLog } from "@/server/auth/rbac";
import { describeChange } from "./diff";

// The audit log viewer (admin only). The triggers write one row per changed
// table row; the viewer shows one entry per action, i.e. per transaction:
// rows with the same (at, tx_id). now() is fixed for a whole transaction, so
// rows written before tx_id existed (NULL, grouped as 0) still group by time.
//
// Paging is keyset ("seek") paging on (at, tx): "Older" asks for entries
// before the last one shown, "Newer" for entries after the first one. Unlike
// OFFSET it stays fast on a big log, and entries never shift between pages
// when new ones arrive. Every value reaches SQL as a $n parameter.

export const PAGE_SIZE = 50;
const MAX_CHANGES_SHOWN = 30; // per entry; the seed alone is one entry of ~340 rows

// Actions written by the app (set_config('app.action', …)), plus the trigger's
// fallback when no action was set. Labels: i18n "audit.actions".
export const AUDIT_ACTIONS = Object.freeze([
  "request.save", "request.submit", "request.approve", "request.return", "request.reject",
  "request.cancel", "request.order", "seed", "insert", "update", "delete",
]);

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => !Number.isNaN(Date.parse(s)));
// Cursor: "<microseconds since 1970>.<tx>", both integers (exact, unlike a JS Date).
const cursor = z.string().regex(/^\d{1,17}\.\d{1,19}$/);
const optional = (schema) => z.preprocess((v) => (v === "" || v == null ? undefined : v), schema.optional());

const filtersSchema = z.object({
  from: optional(isoDate),
  to: optional(isoDate),
  actor: optional(z.string().regex(/^\d{1,18}$/)),
  action: optional(z.enum(AUDIT_ACTIONS)),
  request: optional(z.string().trim().toUpperCase().regex(/^DA-\d{4}-\d{4,}$/)),
  before: optional(cursor),
  after: optional(cursor),
});
export const FILTER_KEYS = Object.freeze(["from", "to", "actor", "action", "request"]);

/** URL parameters -> checked filters. An invalid value is dropped and listed in `invalid`. */
export function parseAuditFilters(searchParams = {}) {
  const filters = {};
  const invalid = [];
  for (const [key, schema] of Object.entries(filtersSchema.shape)) {
    const raw = typeof searchParams[key] === "string" ? searchParams[key] : undefined;
    const result = schema.safeParse(raw);
    if (result.success) {
      if (result.data !== undefined) filters[key] = result.data;
    } else invalid.push(key);
  }
  if (filters.before && filters.after) delete filters.after; // one direction at a time
  return { filters, invalid };
}

const splitCursor = (value) => {
  const [micros, tx] = value.split(".");
  return { micros, tx };
};

// WHERE for audit rows ("a"), from the filters. Returns { sql, params }.
function whereFor(filters, params, requestId) {
  const add = (value) => {
    params.push(value);
    return `$${params.length}`;
  };
  const where = [];
  if (filters.from) where.push(`a.at >= (${add(filters.from)}::date)::timestamp AT TIME ZONE ${add(TIME_ZONE)}`);
  if (filters.to) where.push(`a.at < (${add(filters.to)}::date + 1)::timestamp AT TIME ZONE ${add(TIME_ZONE)}`);
  if (filters.actor) where.push(`a.actor_id = ${add(filters.actor)}`);
  if (filters.action) where.push(`a.action = ${add(filters.action)}`);
  if (filters.request) {
    // the request row itself, or a row that belongs to it (items, steps, PO)
    const id = add(requestId ?? "0");
    where.push(`((a.entity = 'requests' AND a.entity_id = ${id})
                 OR (coalesce(a.after, a.before) ->> 'request_id')::bigint = ${id})`);
  }
  const at = (c) => `'epoch'::timestamptz + ${add(splitCursor(c).micros)}::bigint * interval '1 microsecond'`;
  if (filters.before) where.push(`(a.at, coalesce(a.tx_id, 0)) < (${at(filters.before)}, ${add(splitCursor(filters.before).tx)}::bigint)`);
  if (filters.after) where.push(`(a.at, coalesce(a.tx_id, 0)) > (${at(filters.after)}, ${add(splitCursor(filters.after).tx)}::bigint)`);
  return where.length ? where.join(" AND ") : "true";
}

/**
 * One page of entries, newest first.
 * @returns {{ entries, olderCursor, newerCursor }}
 */
export async function listAuditEntries(filters, { limit = PAGE_SIZE } = {}, db = pool) {
  let requestId = null;
  if (filters.request) {
    const { rows } = await db.query("SELECT id::text FROM requests WHERE number = $1", [filters.request]);
    requestId = rows[0]?.id ?? null;
    if (!requestId) return { entries: [], olderCursor: null, newerCursor: null };
  }
  const params = [];
  const where = whereFor(filters, params, requestId);
  // "Newer" reads upwards from the cursor, then the page is put back newest first.
  const direction = filters.after ? "ASC" : "DESC";
  params.push(limit + 1);

  const { rows } = await db.query(
    `WITH page AS (
       SELECT a.at, coalesce(a.tx_id, 0) AS tx
         FROM audit_log a
        WHERE ${where}
        GROUP BY a.at, coalesce(a.tx_id, 0)
        ORDER BY a.at ${direction}, coalesce(a.tx_id, 0) ${direction}
        LIMIT $${params.length}
     )
     SELECT p.at, p.tx::text AS tx,
            (extract(epoch FROM p.at) * 1000000)::bigint::text AS micros,
            min(a.actor_id)::text AS "actorId", min(u.name) AS "actorName",
            min(a.action) AS action, count(*)::int AS changes,
            array_agg(DISTINCT a.entity ORDER BY a.entity) AS entities
       FROM page p
       JOIN audit_log a ON a.at = p.at AND coalesce(a.tx_id, 0) = p.tx
       LEFT JOIN users u ON u.id = a.actor_id
      GROUP BY p.at, p.tx
      ORDER BY p.at DESC, p.tx DESC`,
    params,
  );

  const more = rows.length > limit;
  let page = rows;
  if (more) page = filters.after ? rows.slice(1) : rows.slice(0, limit); // drop the extra row on the far side
  const key = (r) => `${r.micros}.${r.tx}`;
  const entries = await withChanges(page, db);
  return {
    entries,
    // Older exists if we read downwards and found more, or if we came from a "Newer" link.
    olderCursor: page.length && (filters.after || more) ? key(page.at(-1)) : null,
    newerCursor: page.length && (filters.before || (filters.after && more)) ? key(page[0]) : null,
  };
}

// The row changes of each entry (at most MAX_CHANGES_SHOWN each, ROW_NUMBER over
// each entry), and the request number each entry is about.
async function withChanges(entries, db) {
  if (entries.length === 0) return [];
  const { rows } = await db.query(
    `WITH keys AS (
       SELECT * FROM unnest($1::text[], $2::bigint[]) AS k (micros, tx)
     ),
     rows AS (
       SELECT k.micros, k.tx, a.id, a.entity, a.entity_id, a.before, a.after,
              row_number() OVER (PARTITION BY k.micros, k.tx ORDER BY a.id) AS n
         FROM keys k
         JOIN audit_log a
           ON a.at = 'epoch'::timestamptz + k.micros::bigint * interval '1 microsecond'
          AND coalesce(a.tx_id, 0) = k.tx
     )
     SELECT r.micros, r.tx::text AS tx, r.entity, r.entity_id::text AS "entityId", r.before, r.after,
            coalesce(rq.number, rq2.number) AS "requestNumber"
       FROM rows r
       LEFT JOIN requests rq ON r.entity = 'requests' AND rq.id = r.entity_id
       LEFT JOIN requests rq2 ON rq2.id = (coalesce(r.after, r.before) ->> 'request_id')::bigint
      WHERE r.n <= $3
      ORDER BY r.micros, r.tx, r.n`,
    [entries.map((e) => e.micros), entries.map((e) => e.tx), MAX_CHANGES_SHOWN],
  );
  const byKey = new Map(entries.map((e) => [`${e.micros}.${e.tx}`, { ...e, rows: [], requests: new Set() }]));
  for (const row of rows) {
    const entry = byKey.get(`${row.micros}.${row.tx}`);
    entry.rows.push({ entity: row.entity, entityId: row.entityId, ...describeChange(row.before, row.after) });
    if (row.requestNumber) entry.requests.add(row.requestNumber);
  }
  return [...byKey.values()].map(({ requests, ...e }) => ({
    ...e,
    key: `${e.micros}.${e.tx}`,
    requestNumbers: [...requests].sort(),
    hiddenChanges: Math.max(0, e.changes - e.rows.length),
  }));
}

/** People for the filter: everyone who appears in the log, by name. */
export async function auditActors(db = pool) {
  const { rows } = await db.query(
    `SELECT u.id::text AS id, u.name FROM users u
      WHERE EXISTS (SELECT 1 FROM audit_log a WHERE a.actor_id = u.id)
      ORDER BY u.name`,
  );
  return rows;
}

/** Everything the /audit page shows, or null when the user may not see the log. */
export async function getAuditLog(user, searchParams) {
  if (!canViewAuditLog(user)) return null;
  const { filters, invalid } = parseAuditFilters(searchParams);
  const [page, actors] = await Promise.all([listAuditEntries(filters), auditActors()]);
  return { filters, invalid, actors, ...page };
}