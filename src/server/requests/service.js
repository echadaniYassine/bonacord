// Write side of requests: every change runs in ONE database transaction, with
// the request row locked (SELECT … FOR UPDATE) and the workflow decided by the
// pure function decide() from milestone 4. Either everything is saved (request,
// items, approval steps, notifications, audit log) or nothing is.
//
// Functions take a database client already inside a transaction (`db`), so the
// same code runs from Server Actions (src/server/requests/actions.js) and from
// the integration tests. The user always comes from the session.

import { canActAsRequester, canCreateRequest, canViewRequest } from "../auth/rbac.js";
import { planChain } from "../workflow/chain.js";
import { decide } from "../workflow/machine.js";

const fail = (error, extra = {}) => ({ ok: false, error, ...extra });

class Rollback extends Error {
  constructor(result) {
    super("rollback");
    this.result = result;
  }
}

// Runs fn(db) in a transaction that commits only if it returns { ok: true }.
// A refused step (stale version, missing justification…) undoes everything
// done before it in the same call, e.g. the edit saved just before a failed submit.
export async function commitIfOk(tx, fn) {
  try {
    return await tx(async (db) => {
      const result = await fn(db);
      if (!result.ok) throw new Rollback(result);
      return result;
    });
  } catch (error) {
    if (error instanceof Rollback) return error.result;
    throw error;
  }
}

// Who did what, for the audit triggers (read back by audit_row()).
async function setAuditContext(db, actorId, action) {
  await db.query("SELECT set_config('app.actor_id', $1, true), set_config('app.action', $2, true)", [
    String(actorId),
    action,
  ]);
}

// Loads and locks a request by its number. Other transactions that want to
// change it wait here until this one ends, so two changes never interleave.
export async function lockRequest(db, number) {
  const { rows } = await db.query(
    `SELECT id, number, requester_id AS "requesterId", department_id AS "departmentId",
            status, version, round, title, justification,
            total_minor::bigint AS "totalMinor", fiscal_year AS "fiscalYear"
       FROM requests WHERE number = $1 FOR UPDATE`,
    [number],
  );
  if (!rows[0]) return null;
  return { ...rows[0], totalMinor: Number(rows[0].totalMinor) };
}

async function replaceItems(db, requestId, items) {
  await db.query("DELETE FROM request_items WHERE request_id = $1", [requestId]);
  for (const [index, item] of items.entries()) {
    await db.query(
      `INSERT INTO request_items (request_id, position, description, quantity, unit_price_minor)
       VALUES ($1, $2, $3, $4, $5)`,
      [requestId, index + 1, item.description, item.quantity, item.unitPrice],
    );
  }
}

const totalOf = (items) => items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);

// Approval rules and the reporting lines, as planChain() expects them.
export async function loadChainContext(db) {
  const [rules, users] = await Promise.all([
    db.query(
      `SELECT kind, min_total_minor::bigint AS "minTotalMinor", position, active FROM approval_rules`,
    ),
    db.query(`SELECT id, name, role, reports_to AS "reportsTo", active FROM users`),
  ]);
  return {
    rules: rules.rows.map((r) => ({ ...r, minTotalMinor: Number(r.minTotalMinor) })),
    usersById: new Map(users.rows.map((u) => [String(u.id), u])),
  };
}

// NOTIFY effects -> rows in notifications. "FINANCE" means every active
// finance user except the requester (they cannot decide their own request).
export async function notify(db, request, effects) {
  for (const effect of effects) {
    if (effect.type !== "NOTIFY") continue;
    if (effect.to === "FINANCE") {
      await db.query(
        `INSERT INTO notifications (recipient_id, type, request_id)
         SELECT id, $1, $2 FROM users WHERE role = 'FINANCE' AND active AND id <> $3`,
        [effect.event, request.id, request.requesterId],
      );
    } else {
      const recipient = effect.to === "REQUESTER" ? request.requesterId : effect.to;
      await db.query("INSERT INTO notifications (recipient_id, type, request_id) VALUES ($1, $2, $3)", [
        recipient,
        effect.event,
        request.id,
      ]);
    }
  }
}

/**
 * Creates or updates a request, then submits it when input.intent === "submit".
 * @param {object} db      client inside a transaction
 * @param {object} user    signed-in user from the session
 * @param {object} input   output of requestInput (schema.js): amounts in minor units
 * @returns {{ok: true, number, status} | {ok: false, error}}
 */
export async function saveRequest(db, user, input, { now = new Date() } = {}) {
  const submit = input.intent === "submit";
  await setAuditContext(db, user.id, submit ? "request.submit" : "request.save");

  let request;
  if (input.number) {
    // Editing: only the requester, only a DRAFT or RETURNED request, only the version they saw.
    request = await lockRequest(db, input.number);
    if (!request || !canActAsRequester(user, request)) return fail("not_found");
    const edit = decide({ request, actor: user, action: "EDIT", expectedVersion: input.expectedVersion });
    if (!edit.ok) return fail(edit.error);
  } else {
    if (!canCreateRequest(user)) return fail("not_allowed");
    const fiscalYear = now.getUTCFullYear();
    const { rows } = await db.query(
      `INSERT INTO requests (number, requester_id, department_id, fiscal_year, title, category)
       VALUES (next_doc_number('DA', $1), $2, $3, $1, $4, $5)
       RETURNING id, number, status, version, round`,
      [fiscalYear, user.id, user.departmentId, input.title, input.category],
    );
    request = { ...rows[0], requesterId: user.id, departmentId: user.departmentId, fiscalYear };
  }

  const totalMinor = totalOf(input.items);
  const { rows: saved } = await db.query(
    `UPDATE requests
        SET title = $2, justification = $3, needed_by = $4, total_minor = $5, category = $6,
            version = version + 1
      WHERE id = $1
      RETURNING version`,
    [request.id, input.title, input.justification, input.neededBy, totalMinor, input.category],
  );
  await replaceItems(db, request.id, input.items);
  request = { ...request, version: saved[0].version, totalMinor, justification: input.justification };

  if (!submit) return { ok: true, number: request.number, status: request.status };

  // Submit: plan the approval chain from the rules, then let the workflow decide.
  const { rules, usersById } = await loadChainContext(db);
  const requester = usersById.get(String(user.id));
  const chain = planChain({ requester, totalMinor, rules, usersById });
  if (!chain.ok) return fail(chain.error);

  const result = decide({
    request: { ...request, itemCount: input.items.length },
    actor: user,
    action: "SUBMIT",
    expectedVersion: request.version,
    plan: chain.steps,
  });
  if (!result.ok) return fail(result.error);

  const round = request.round + 1; // a resubmission starts a new round; old steps stay as history
  await db.query(
    `UPDATE requests SET status = $2, round = $3, submitted_at = $4, version = version + 1 WHERE id = $1`,
    [request.id, result.status, round, now],
  );
  for (const step of result.steps) {
    await db.query(
      `INSERT INTO approval_steps (request_id, round, position, kind, assignee_id, status)
       VALUES ($1, $2, $3, $4, $5, 'PENDING')`,
      [request.id, round, step.position, step.kind, step.assigneeId],
    );
  }
  await notify(db, request, result.effects);
  return { ok: true, number: request.number, status: result.status };
}
export const DECISIONS = Object.freeze(["APPROVE", "RETURN", "REJECT", "CANCEL"]);
const AUDIT_ACTION = { APPROVE: "request.approve", RETURN: "request.return", REJECT: "request.reject", CANCEL: "request.cancel" };

/**
 * Approve, return, reject (approvers) or cancel (requester) one request.
 * Same pattern as saveRequest: lock, let decide() rule, apply exactly what it returned.
 * @param {object} db     client inside a transaction
 * @param {object} user   signed-in user from the session
 * @param {{number, action, expectedVersion, comment}} input
 */
export async function decideRequest(db, user, { number, action, expectedVersion, comment = "" }) {
  if (!DECISIONS.includes(action)) return fail("unknown_action");
  await setAuditContext(db, user.id, AUDIT_ACTION[action]);

  const request = await lockRequest(db, number);
  // Never reveal requests the user may not see: same answer as "does not exist".
  if (!request || !canViewRequest(user, request)) return fail("not_found");

  const { rows: steps } = await db.query(
    `SELECT position, kind, assignee_id AS "assigneeId", status
       FROM approval_steps WHERE request_id = $1 AND round = $2 ORDER BY position`,
    [request.id, request.round],
  );

  // The finance approval reserves money: lock the budget row so two approvals
  // in the same department cannot both spend the same remaining amount.
  let budget;
  if (action === "APPROVE") {
    const { rows } = await db.query(
      `SELECT id, amount_minor::bigint AS "amountMinor", committed_minor::bigint AS "committedMinor"
         FROM budgets WHERE department_id = $1 AND fiscal_year = $2 FOR UPDATE`,
      [request.departmentId, request.fiscalYear],
    );
    if (rows[0]) budget = { id: rows[0].id, amountMinor: Number(rows[0].amountMinor), committedMinor: Number(rows[0].committedMinor) };
  }

  const result = decide({ request, steps, actor: user, action, expectedVersion, comment, budget });
  if (!result.ok) return fail(result.error);

  await db.query("UPDATE requests SET status = $2, version = version + 1 WHERE id = $1", [request.id, result.status]);
  if (result.stepUpdate) {
    const s = result.stepUpdate;
    await db.query(
      `UPDATE approval_steps SET status = $4, decided_by = $5, decided_at = now(), comment = $6
        WHERE request_id = $1 AND round = $2 AND position = $3`,
      [request.id, request.round, s.position, s.status, s.decidedBy, s.comment],
    );
  }
  if (result.skipRemaining) {
    await db.query(
      "UPDATE approval_steps SET status = 'SKIPPED' WHERE request_id = $1 AND round = $2 AND status = 'PENDING'",
      [request.id, request.round],
    );
  }
  for (const effect of result.effects) {
    if (effect.type === "RESERVE_BUDGET") {
      // budgets_committed_range (CHECK) refuses going over the budget, even if this code had a bug.
      await db.query("UPDATE budgets SET committed_minor = committed_minor + $2 WHERE id = $1", [budget.id, effect.amountMinor]);
    } else if (effect.type === "RELEASE_BUDGET") {
      await db.query(
        `UPDATE budgets SET committed_minor = committed_minor - $3 WHERE department_id = $1 AND fiscal_year = $2`,
        [request.departmentId, request.fiscalYear, effect.amountMinor],
      );
    }
  }
  await notify(db, request, result.effects);
  return { ok: true, number: request.number, status: result.status };
}
/**
 * Issue the purchase order of a finance-approved request (finance only).
 * The PO number comes from next_doc_number('BC', year) in the same
 * transaction, so numbers have no gaps and no duplicates; the UNIQUE
 * (request_id) constraint makes a second PO for the same request impossible.
 * @param {object} db     client inside a transaction
 * @param {object} user   signed-in user from the session
 * @param {{number, expectedVersion}} input
 * @returns {{ok: true, number, poNumber} | {ok: false, error}}
 */
export async function issuePurchaseOrder(db, user, { number, expectedVersion }, { now = new Date() } = {}) {
  await setAuditContext(db, user.id, "request.order");

  const request = await lockRequest(db, number);
  if (!request || !canViewRequest(user, request)) return fail("not_found");

  const result = decide({ request, actor: user, action: "ORDER", expectedVersion });
  if (!result.ok) return fail(result.error);

  const { rows } = await db.query("SELECT next_doc_number('BC', $1) AS n", [now.getUTCFullYear()]);
  const poNumber = rows[0].n;
  await db.query("INSERT INTO purchase_orders (request_id, po_number, issued_by, issued_at) VALUES ($1, $2, $3, $4)", [
    request.id,
    poNumber,
    user.id,
    now,
  ]);
  await db.query("UPDATE requests SET status = $2, version = version + 1 WHERE id = $1", [request.id, result.status]);
  await notify(db, request, result.effects);
  return { ok: true, number: request.number, poNumber };
}