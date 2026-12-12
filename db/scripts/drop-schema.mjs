// Drops and recreates the public schema (all tables, data and audit log).
// Used by `npm run db:fresh`. Local databases only, unless ALLOW_DB_RESET=1.
import pg from 'pg';
import { loadEnv, requireUrl, assertResettable } from './env.mjs';

loadEnv();
const varName = process.argv[2] ?? 'DATABASE_URL';
const url = requireUrl(varName);
assertResettable(url);

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await client.query('DROP SCHEMA public CASCADE');
  await client.query('CREATE SCHEMA public');
  console.log(`Schema reset (${varName}).`);
} finally {
  await client.end();
}
