import { afterAll, describe, expect, it } from 'vitest';
import { commitIfOk, saveRequest } from '@/server/requests/service';
import { makeDepartment, makeUser, pool, tx } from './db.js';

// A small organization: employee -> manager -> director, plus finance.
async function makeOrg() {
  return tx(async (db) => {
    const dept = await makeDepartment(db);
    const director = await makeUser(db, { role: 'DIRECTOR' });
    const manager = await makeUser(db, { role: 'MANAGER', departmentId: dept });
    const employee = await makeUser(db, { role: 'EMPLOYEE', departmentId: dept });
    const colleague = await makeUser(db, { role: 'EMPLOYEE', departmentId: dept });
    const finance = await makeUser(db, { role: 'FINANCE' });
    await db.query('UPDATE users SET reports_to = $1 WHERE id = $2', [director, manager]);
    await db.query('UPDATE users SET reports_to = $1 WHERE id = ANY($2)', [manager, [employee, colleague]]);
    const as = (id, role) => ({ id, role, departmentId: role === 'FINANCE' || role === 'DIRECTOR' ? null : dept, active: true });
    return {
      dept,
      ids: { director, manager, employee, colleague, finance },
      employee: as(employee, 'EMPLOYEE'),
      colleague: as(colleague, 'EMPLOYEE'),
      manager: as(manager, 'MANAGER'),
      finance: as(finance, 'FINANCE'),
    };
  });
}

const input = (overrides = {}) => ({
  intent: 'draft',
  title: 'Laptops for the HR team',
  category: 'HARDWARE',
  neededBy: '2027-01-15',
  justification: 'Two new assistants start in January.',
  items: [
    { description: 'Laptop', quantity: 2, unitPrice: 2150000 },
    { description: 'Bag', quantity: 2, unitPrice: 45000 },
  ],
  ...overrides,
});

const save = (user, data) => commitIfOk(tx, (db) => saveRequest(db, user, data));
const load = async (number) => (await pool.query(
  'SELECT id, status, version, round, total_minor::int AS total, submitted_at FROM requests WHERE number = $1', [number],
)).rows[0];
const stepsOf = async (id) => (await pool.query(
  'SELECT round, position, kind, assignee_id::int AS assignee, status FROM approval_steps WHERE request_id = $1 ORDER BY round, position', [id],
)).rows;

describe('request service: save and submit', () => {
  afterAll(() => pool.end());

  it('saves a draft with its items and computes the total on the server', async () => {
    const org = await makeOrg();
    const result = await save(org.employee, input());
    expect(result).toMatchObject({ ok: true, status: 'DRAFT' });
    expect(result.number).toMatch(/^DA-\d{4}-\d{4,}$/);
    const row = await load(result.number);
    expect(row).toMatchObject({ status: 'DRAFT', total: 4390000, round: 0, submitted_at: null });
    const { rows: items } = await pool.query(
      'SELECT position, description, line_total_minor::int AS line FROM request_items WHERE request_id = $1 ORDER BY position', [row.id],
    );
    expect(items).toEqual([
      { position: 1, description: 'Laptop', line: 4300000 },
      { position: 2, description: 'Bag', line: 90000 },
    ]);
  });

  it('submits: plans the chain, opens round 1 and notifies the line manager', async () => {
    const org = await makeOrg();
    const result = await save(org.employee, input({ intent: 'submit' }));
    expect(result).toMatchObject({ ok: true, status: 'SUBMITTED' });
    const row = await load(result.number);
    expect(row.round).toBe(1);
    expect(row.submitted_at).not.toBeNull();
    expect(await stepsOf(row.id)).toEqual([
      { round: 1, position: 1, kind: 'LINE_MANAGER', assignee: Number(org.ids.manager), status: 'PENDING' },
      { round: 1, position: 2, kind: 'FINANCE', assignee: null, status: 'PENDING' },
    ]);
    const { rows: notes } = await pool.query('SELECT recipient_id::int AS r, type FROM notifications WHERE request_id = $1', [row.id]);
    expect(notes).toEqual([{ r: Number(org.ids.manager), type: 'REQUEST_SUBMITTED' }]);
  });

  it('adds the director step from 50,000.00 MAD', async () => {
    const org = await makeOrg();
    const big = input({ intent: 'submit', items: [{ description: 'Racking', quantity: 1, unitPrice: 5000000 }] });
    const result = await save(org.employee, big);
    const kinds = (await stepsOf((await load(result.number)).id)).map((s) => s.kind);
    expect(kinds).toEqual(['LINE_MANAGER', 'DIRECTOR', 'FINANCE']);
  });

  it('refuses to submit without a justification, and saves nothing', async () => {
    const org = await makeOrg();
    const draft = await save(org.employee, input());
    const before = await load(draft.number);
    const result = await save(org.employee, input({
      intent: 'submit', number: draft.number, expectedVersion: before.version, justification: '',
    }));
    expect(result).toEqual({ ok: false, error: 'justification_required' });
    // the whole call was rolled back: still a draft, same version, old justification
    const after = await load(draft.number);
    expect(after).toMatchObject({ status: 'DRAFT', version: before.version });
    const { rows } = await pool.query('SELECT justification FROM requests WHERE id = $1', [after.id]);
    expect(rows[0].justification).toBe('Two new assistants start in January.');
  });

  it('refuses an edit based on an old version (someone changed it meanwhile)', async () => {
    const org = await makeOrg();
    const draft = await save(org.employee, input());
    const { version } = await load(draft.number);
    expect((await save(org.employee, input({ number: draft.number, expectedVersion: version, title: 'First edit' }))).ok).toBe(true);
    const stale = await save(org.employee, input({ number: draft.number, expectedVersion: version, title: 'Second edit' }));
    expect(stale).toEqual({ ok: false, error: 'stale' });
  });

  it('two submits at the same moment: one wins, the other gets "stale"', async () => {
    const org = await makeOrg();
    const draft = await save(org.employee, input());
    const { id, version } = await load(draft.number);
    const both = await Promise.all([1, 2].map(() =>
      save(org.employee, input({ intent: 'submit', number: draft.number, expectedVersion: version }))));
    expect(both.map((r) => r.ok ? 'ok' : r.error).sort()).toEqual(['ok', 'stale']);
    expect((await stepsOf(id)).filter((s) => s.round === 1)).toHaveLength(2); // one chain, not two
  });

  it('does not let a colleague edit someone else\'s request', async () => {
    const org = await makeOrg();
    const draft = await save(org.employee, input());
    const { version } = await load(draft.number);
    const result = await save(org.colleague, input({ number: draft.number, expectedVersion: version, title: 'Hijacked' }));
    expect(result).toEqual({ ok: false, error: 'not_found' });
  });

  it('refuses editing a submitted request', async () => {
    const org = await makeOrg();
    const sent = await save(org.employee, input({ intent: 'submit' }));
    const { version } = await load(sent.number);
    const result = await save(org.employee, input({ number: sent.number, expectedVersion: version }));
    expect(result).toEqual({ ok: false, error: 'illegal_transition' });
  });

  it('does not let finance create a request', async () => {
    const org = await makeOrg();
    expect(await save(org.finance, input())).toEqual({ ok: false, error: 'not_allowed' });
  });

  it('a returned request is resubmitted in a new round, old steps kept', async () => {
    const org = await makeOrg();
    const sent = await save(org.employee, input({ intent: 'submit' }));
    const row = await load(sent.number);
    // the manager returns it (milestone 5c will do this through the service)
    await tx(async (db) => {
      await db.query(
        `UPDATE approval_steps SET status = 'RETURNED', decided_by = $2, decided_at = now(), comment = 'Cheaper model?'
          WHERE request_id = $1 AND round = 1 AND position = 1`, [row.id, org.ids.manager]);
      await db.query(`UPDATE approval_steps SET status = 'SKIPPED' WHERE request_id = $1 AND round = 1 AND position = 2`, [row.id]);
      await db.query(`UPDATE requests SET status = 'RETURNED', version = version + 1 WHERE id = $1`, [row.id]);
    });
    const { version } = await load(sent.number);
    const again = await save(org.employee, input({ intent: 'submit', number: sent.number, expectedVersion: version }));
    expect(again).toMatchObject({ ok: true, status: 'SUBMITTED' });
    const steps = await stepsOf(row.id);
    expect(steps.map((s) => `${s.round}:${s.kind}:${s.status}`)).toEqual([
      '1:LINE_MANAGER:RETURNED', '1:FINANCE:SKIPPED', '2:LINE_MANAGER:PENDING', '2:FINANCE:PENDING',
    ]);
    expect((await load(sent.number)).round).toBe(2);
  });
});