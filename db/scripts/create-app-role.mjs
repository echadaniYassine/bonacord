// Creates or updates the least-privilege role the app connects with.
//   node db/scripts/create-app-role.mjs [OWNER_URL_VAR] [APP_URL_VAR]
// Defaults: OWNER_URL_VAR=DATABASE_URL, APP_URL_VAR=APP_DATABASE_URL.
// The owner URL runs migrations and the seed. The role name and password are
// read from the app URL, and the app's server then connects with that URL.
// Safe to run again: run it after each new migration.
import pg from 'pg';
import { loadEnv, requireUrl } from './env.mjs';
import { applyAppRole } from '../roles/app-role.mjs';

loadEnv();
const ownerVar = process.argv[2] ?? 'DATABASE_URL';
const appVar = process.argv[3] ?? 'APP_DATABASE_URL';
const ownerUrl = requireUrl(ownerVar);
const appUrl = new URL(requireUrl(appVar));
const role = decodeURIComponent(appUrl.username);
const password = decodeURIComponent(appUrl.password);

if (role === decodeURIComponent(new URL(ownerUrl).username)) {
  console.error(`${appVar} must use a different role than ${ownerVar}.`);
  process.exit(1);
}
if (password.length < 16) {
  console.error(`The password in ${appVar} must be at least 16 characters.`);
  process.exit(1);
}

const client = new pg.Client({ connectionString: ownerUrl });
await client.connect();
try {
  await applyAppRole(client, { role, password });
  console.log(`Role ${role} is ready. The app can connect with ${appVar}.`);
} finally {
  await client.end();
}
