import pg from 'pg';

try {
  process.loadEnvFile('.env');
} catch {
  // CI provides the variables directly
}

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('TEST_DATABASE_URL is not set (see .env.example).');

export const pool = new pg.Pool({ connectionString: url, max: 30 });

// Unique suffix so tests never collide with earlier runs (rows referenced by the
// append-only audit log cannot be deleted, so tests create fresh rows instead).
export const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function makeDepartment(client, name = `Dept ${uid()}`) {
  const { rows } = await client.query('INSERT INTO departments (name) VALUES ($1) RETURNING id', [name]);
  return rows[0].id;
}

export async function makeUser(client, { role = 'EMPLOYEE', departmentId = null } = {}) {
  const { rows } = await client.query(
    'INSERT INTO users (name, email, role, department_id, password_hash) VALUES ($1, $2, $3, $4, $5) RETURNING id',
    [`User ${uid()}`, `${uid()}@test.example`, role, departmentId, 'not-a-real-hash'],
  );
  return rows[0].id;
}
