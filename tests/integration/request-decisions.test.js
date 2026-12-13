import { afterAll, describe, expect, it } from 'vitest';
import { commitIfOk, decideRequest, saveRequest } from '@/server/requests/service';
import { makeDepartment, makeUser, pool, tx } from './db.js';

const YEAR = new Date().getUTCFullYear();

// employee -> manager -> director; finance outside the department; a budget of 100,000.00 MAD.
async function makeOrg({ budgetMinor = 10000000 } = {}) {
  return tx(async (db) => {
    const dept = await makeDepartment(db);
    const otherDept = await makeDepartment(db);
    const ids = {
      director: await makeUser(db, { role: 'DIRECTOR' }),
      manager: await makeUser(db, { role: 'MANAGER', departmentId: dept }),
      otherManager: await makeUser(db, { role: 'MANAGER', departmentId: otherDept }),
      employee: await makeUser(db, { role: 'EMPLOYEE', departmentId: dept }),
      finance: await makeUser(db, { role: 'FINANCE' }),
    };
    await db.query('UPDATE users SET reports_to = $1 WHERE id = $2', [ids.director, ids.manager]);
    await db.query('UPDATE users SET reports_to = $1 WHERE id = $2', [ids.manager, ids.employee]);
    await db.query('INSERT INTO budgets (department_id, fiscal_year, amount_minor) VALUES ($1, $2, $3)', [dept, YEAR, budgetMinor]);
    const as = (key, role, departmentId = null) => ({ id: ids[key], role, departmentId, active: true });
    return {
      dept, ids,
      employee: as('employee', 'EMPLOYEE', dept),
      manager: as('manager', 'MANAGER', dept),
      otherManager: as('otherManager', 'MANAGER', otherDept),
      director: as('director', 'DIRECTOR'),
      finance: as('finance', 'FINANCE'),
    };
  });
}

const run = (fn) => commitIfOk(tx, fn);
async function submitted(org, unitPrice = 4300000) {
  const r = await run((db) => saveRequest(db, org.employee, {
    intent: 'submit', title: 'Laptops', category: 'HARDWARE', neededBy: null, justification: 'New hires.',
    items: [{ description: 'Laptop', quantity: 1, unitPrice }],
  }));
  expect(r.ok).toBe(true);
  return r.number;
}
const state = async (number) => (await pool.query(
  `SELECT r.status, r.version, r.round,
          (SELECT committed_minor::int FROM budgets b WHERE b.department_id = r.department_id AND b.fiscal_year = r.fiscal_year) AS committed,
          (SELECT json_agg(s.status ORDER BY s.position) FROM approval_steps s WHERE s.request_id = r.id AND s.round = r.round) AS steps
     FROM requests r WHERE r.number = $1`, [number])).rows[0];
const act = async (user, number, action, comment = '') => {
  const { version } = await state(number);
  return run((db) => decideRequest(db, user, { number, action, expectedVersion: version, comment }));
};

describe('request decisions', () => {
  afterAll(() => pool.end());

  it('manager then finance approve: budget reserved, requester notified', async () => {
    const org = await makeOrg();
    const n = await submitted(org);
    expect(await act(org.manager, n, 'APPROVE')).toMatchObject({ ok: true, status: 'MANAGER_APPROVED' });
    expect(await state(n)).toMatchObject({ status: 'MANAGER_APPROVED', steps: ['APPROVED', 'PENDING'], committed: 0 });
    expect(await act(org.finance, n, 'APPROVE')).toMatchObject({ ok: true, status: 'FINANCE_APPROVED' });
    expect(await state(n)).toMatchObject({ status: 'FINANCE_APPROVED', steps: ['APPROVED', 'APPROVED'], committed: 4300000 });
    const { rows } = await pool.query(
      `SELECT n.type FROM notifications n JOIN requests r ON r.id = n.request_id
        WHERE r.number = $1 AND n.recipient_id = $2`, [n, org.ids.employee]);
    expect(rows.map((r) => r.type)).toEqual(['REQUEST_APPROVED']);
  });

  it('finance cannot approve before the manager (not their turn)', async () => {
    const org = await makeOrg();
    const n = await submitted(org);
    expect(await act(org.finance, n, 'APPROVE')).toEqual({ ok: false, error: 'not_allowed' });
  });

  it('the requester cannot approve their own request, and nobody outside sees it', async () => {
    const org = await makeOrg();
    const n = await submitted(org);
    expect(await act(org.employee, n, 'APPROVE')).toEqual({ ok: false, error: 'not_allowed' });
    expect(await act(org.otherManager, n, 'APPROVE')).toEqual({ ok: false, error: 'not_found' });
  });

  it('return and reject need a comment; return skips the remaining steps', async () => {
    const org = await makeOrg();
    const n = await submitted(org);
    expect(await act(org.manager, n, 'RETURN', '  ')).toEqual({ ok: false, error: 'comment_required' });
    expect(await act(org.manager, n, 'RETURN', 'Cheaper model?')).toMatchObject({ ok: true, status: 'RETURNED' });
    expect(await state(n)).toMatchObject({ status: 'RETURNED', steps: ['RETURNED', 'SKIPPED'] });
  });

  it('finance refuses when the budget is too small, and nothing changes', async () => {
    const org = await makeOrg({ budgetMinor: 1000000 }); // 10,000.00 MAD
    const n = await submitted(org); // 43,000.00 MAD
    await act(org.manager, n, 'APPROVE');
    const before = await state(n);
    expect(await act(org.finance, n, 'APPROVE')).toEqual({ ok: false, error: 'insufficient_budget' });
    expect(await state(n)).toEqual(before);
  });

  it('two finance approvals at once cannot overspend the same budget', async () => {
    const org = await makeOrg({ budgetMinor: 5000000 }); // room for one 43,000.00 request, not two
    const a = await submitted(org);
    const b = await submitted(org);
    await act(org.manager, a, 'APPROVE');
    await act(org.manager, b, 'APPROVE');
    const [va, vb] = [(await state(a)).version, (await state(b)).version];
    const results = await Promise.all([
      run((db) => decideRequest(db, org.finance, { number: a, action: 'APPROVE', expectedVersion: va })),
      run((db) => decideRequest(db, org.finance, { number: b, action: 'APPROVE', expectedVersion: vb })),
    ]);
    expect(results.map((r) => r.ok ? 'ok' : r.error).sort()).toEqual(['insufficient_budget', 'ok']);
    expect((await state(a)).committed).toBe(4300000);
  });

  it('a stale version is refused', async () => {
    const org = await makeOrg();
    const n = await submitted(org);
    const { version } = await state(n);
    await act(org.manager, n, 'APPROVE');
    const late = await run((db) => decideRequest(db, org.manager, { number: n, action: 'REJECT', expectedVersion: version, comment: 'No' }));
    expect(late).toEqual({ ok: false, error: 'stale' });
  });

  it('cancelling after finance approval releases the budget', async () => {
    const org = await makeOrg();
    const n = await submitted(org);
    await act(org.manager, n, 'APPROVE');
    await act(org.finance, n, 'APPROVE');
    expect(await act(org.employee, n, 'CANCEL')).toMatchObject({ ok: true, status: 'CANCELLED' });
    expect(await state(n)).toMatchObject({ status: 'CANCELLED', committed: 0 });
  });

  it('cancelling during approval skips the pending steps', async () => {
    const org = await makeOrg();
    const n = await submitted(org);
    expect(await act(org.employee, n, 'CANCEL')).toMatchObject({ ok: true, status: 'CANCELLED' });
    expect(await state(n)).toMatchObject({ steps: ['SKIPPED', 'SKIPPED'] });
  });

  it('above 50,000.00 MAD the director decides after the manager', async () => {
    const org = await makeOrg();
    const n = await submitted(org, 6000000);
    expect(await act(org.finance, n, 'APPROVE')).toEqual({ ok: false, error: 'not_allowed' });
    expect(await act(org.manager, n, 'APPROVE')).toMatchObject({ status: 'SUBMITTED' });
    expect(await act(org.director, n, 'APPROVE')).toMatchObject({ status: 'MANAGER_APPROVED' });
    expect(await state(n)).toMatchObject({ steps: ['APPROVED', 'APPROVED', 'PENDING'] });
  });
});