import { describe, expect, it } from 'vitest';
import { pool, tx, makeDepartment, makeUser, uid } from './db.js';

describe('audit log (written by triggers, append-only)', () => {
  it('records actor, action, before and after for an update', async () => {
    const { actorId, deptId } = await tx(async (c) => {
      const d = await makeDepartment(c);
      return { deptId: d, actorId: await makeUser(c, { role: 'ADMIN' }) };
    });
    const newName = `Renamed ${uid()}`;
    await tx(async (c) => {
      await c.query("SELECT set_config('app.actor_id', $1, true), set_config('app.action', 'department.rename', true)", [String(actorId)]);
      await c.query('UPDATE departments SET name = $1 WHERE id = $2', [newName, deptId]);
    });
    const { rows } = await pool.query(
      "SELECT actor_id, action, before->>'name' AS old, after->>'name' AS new FROM audit_log WHERE entity = 'departments' AND entity_id = $1 ORDER BY id DESC LIMIT 1",
      [deptId],
    );
    expect(rows[0]).toMatchObject({ actor_id: actorId, action: 'department.rename', new: newName });
    expect(rows[0].old).not.toBe(newName);
  });

  it('never stores password hashes', async () => {
    const userId = await tx((c) => makeUser(c, { role: 'FINANCE' }));
    const { rows } = await pool.query(
      "SELECT after FROM audit_log WHERE entity = 'users' AND entity_id = $1", [userId],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].after).not.toHaveProperty('password_hash');
  });

  it('refuses UPDATE, DELETE and TRUNCATE on audit_log', async () => {
    await expect(pool.query("UPDATE audit_log SET action = 'tampered' WHERE id = (SELECT max(id) FROM audit_log)")).rejects.toThrow(/append-only/);
    await expect(pool.query('DELETE FROM audit_log WHERE id = (SELECT max(id) FROM audit_log)')).rejects.toThrow(/append-only/);
    await expect(pool.query('TRUNCATE audit_log')).rejects.toThrow(/append-only|cannot truncate/);
  });
});
