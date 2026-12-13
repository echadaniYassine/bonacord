import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from './db.js';
import { APP_WRITES, applyAppRole, grantStatements } from '../../db/roles/app-role.mjs';

const ROLE = 'bonacord_app_test';

// Runs fn as the app role inside a transaction that is always rolled back.
async function asAppRole(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SET LOCAL ROLE ${ROLE}`);
    return await fn(client);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

const denied = (fn) => expect(asAppRole(fn)).rejects.toThrow(/permission denied|must be owner/);

describe('least-privilege app role', () => {
  beforeAll(async () => {
    const client = await pool.connect();
    try {
      await applyAppRole(client, { role: ROLE });
      await applyAppRole(client, { role: ROLE }); // idempotent
    } finally {
      client.release();
    }
  });

  afterAll(async () => {
    const { rows } = await pool.query('SELECT current_database() AS name');
    await pool.query(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${ROLE}`);
    await pool.query(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${ROLE}`);
    await pool.query(`REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM ${ROLE}`);
    await pool.query(`REVOKE ALL ON SCHEMA public FROM ${ROLE}`);
    await pool.query(`REVOKE ALL ON DATABASE "${rows[0].name}" FROM ${ROLE}`);
  });

  it('rejects role names that are not plain identifiers', () => {
    expect(() => grantStatements('app; DROP TABLE users', 'db', [])).toThrow('Invalid role name');
  });

  it('can read the app tables and take a document number', async () => {
    const count = await asAppRole((c) => c.query('SELECT count(*) FROM requests'));
    expect(Number(count.rows[0].count)).toBeGreaterThanOrEqual(0);
    const number = await asAppRole((c) => c.query("SELECT next_doc_number('BC', 2098) AS n"));
    expect(number.rows[0].n).toBe('BC-2098-0001');
  });

  it('cannot read the migrations table', async () => {
    await denied((c) => c.query('SELECT * FROM pgmigrations'));
  });

  it('cannot change or delete audit entries', async () => {
    await denied((c) => c.query('UPDATE audit_log SET action = action'));
    await denied((c) => c.query('DELETE FROM audit_log'));
    await denied((c) => c.query('TRUNCATE audit_log'));
  });

  it('cannot write tables the app only reads', async () => {
    await denied((c) => c.query("UPDATE users SET role = 'ADMIN'"));
    await denied((c) => c.query('DELETE FROM requests'));
    await denied((c) => c.query('UPDATE approval_rules SET active = false'));
    await denied((c) => c.query('DELETE FROM purchase_orders'));
  });

  it('cannot run DDL', async () => {
    await denied((c) => c.query('DROP TABLE sessions'));
    await denied((c) => c.query('ALTER TABLE users ADD COLUMN x int'));
    await denied((c) => c.query('CREATE TABLE stolen (x int)'));
  });

  it('has exactly the write privileges listed in APP_WRITES', async () => {
    const { rows } = await pool.query(
      `SELECT table_name, privilege_type FROM information_schema.role_table_grants
        WHERE grantee = $1 AND privilege_type <> 'SELECT' ORDER BY 1, 2`,
      [ROLE],
    );
    const actual = {};
    for (const r of rows) (actual[r.table_name] ??= []).push(r.privilege_type);
    const expected = Object.fromEntries(Object.entries(APP_WRITES).map(([t, p]) => [t, [...p].sort()]));
    expect(actual).toEqual(expected);
  });
});
