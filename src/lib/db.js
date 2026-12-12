import "server-only";
import pg from "pg";

// One Pool per server process. In dev, hot reload re-runs modules,
// so the pool is cached on globalThis to avoid leaking connections.
const globalForDb = globalThis;

export const pool =
  globalForDb.__bonacordPool ??
  new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10 });

if (process.env.NODE_ENV !== "production") globalForDb.__bonacordPool = pool;

// Run fn inside a transaction. fn receives a client; always use $1 params.
export async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}