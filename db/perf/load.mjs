// Fills PERF_DATABASE_URL with synthetic volume for performance checks:
//   npm run db:perf            (60,000 requests)
//   npm run db:perf -- 200000  (any count)
// Resets that database first (local only, like db:fresh), migrates and seeds it.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { loadEnv, requireUrl, assertResettable } from '../scripts/env.mjs';

loadEnv();
const url = requireUrl('PERF_DATABASE_URL');
assertResettable(url);
const count = Number(process.argv[2] ?? 60000);
if (!Number.isInteger(count) || count < 1) throw new Error('Count must be a positive integer');

const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' });
run('node', ['db/scripts/drop-schema.mjs', 'PERF_DATABASE_URL']);
run('npx', ['node-pg-migrate', 'up', '-m', 'db/migrations', '-d', 'PERF_DATABASE_URL']);
run('node', ['db/seed/seed.mjs', 'PERF_DATABASE_URL']);

const sql = readFileSync(new URL('./load.sql', import.meta.url), 'utf8').replaceAll(':count', String(count));
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  const started = Date.now();
  const results = await client.query(sql);
  const [byStatus, totals] = results.slice(-2);
  console.table(byStatus.rows);
  console.table(totals.rows);
  console.log(`Loaded ${count} requests in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
} finally {
  await client.end();
}
