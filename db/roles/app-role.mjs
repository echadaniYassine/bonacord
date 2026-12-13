// Least-privilege grants for the role the web app connects with.
// The app can read every table, but can only write the tables and operations it
// actually uses. It owns nothing, so it cannot run DDL (DROP, ALTER, CREATE),
// and it can only append to audit_log (the audit triggers run as the app role).
// Migrations and the seed keep using the owner role.

// Every write the app's code performs (checked against src/ with grep).
export const APP_WRITES = {
  approval_steps: ['INSERT', 'UPDATE'],
  audit_log: ['INSERT'], // written by the audit triggers
  budgets: ['UPDATE'],
  doc_counters: ['INSERT', 'UPDATE'], // written by next_doc_number()
  login_attempts: ['INSERT', 'DELETE'],
  notifications: ['INSERT'],
  purchase_orders: ['INSERT'],
  request_items: ['INSERT', 'DELETE'],
  requests: ['INSERT', 'UPDATE'],
  sessions: ['INSERT', 'UPDATE', 'DELETE'],
};

// Never visible to the app.
const HIDDEN_TABLES = ['pgmigrations'];

const ROLE_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

export function assertRoleName(role) {
  if (!ROLE_NAME.test(role)) throw new Error(`Invalid role name "${role}"`);
  return role;
}

// Returns the SQL statements (in order) that reset and apply the app role's
// privileges. `tables` is the list of tables in the public schema.
export function grantStatements(role, database, tables) {
  assertRoleName(role);
  const q = (name) => `"${name.replaceAll('"', '""')}"`;
  const visible = tables.filter((t) => !HIDDEN_TABLES.includes(t));
  const missing = Object.keys(APP_WRITES).filter((t) => !tables.includes(t));
  if (missing.length) throw new Error(`Tables missing, run the migrations first: ${missing.join(', ')}`);

  const statements = [
    `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${role}`,
    `REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${role}`,
    `REVOKE ALL ON SCHEMA public FROM ${role}`,
    `GRANT CONNECT ON DATABASE ${q(database)} TO ${role}`,
    `GRANT USAGE ON SCHEMA public TO ${role}`,
  ];
  if (visible.length) statements.push(`GRANT SELECT ON ${visible.map(q).join(', ')} TO ${role}`);
  for (const [table, privileges] of Object.entries(APP_WRITES)) {
    statements.push(`GRANT ${privileges.join(', ')} ON ${q(table)} TO ${role}`);
  }
  statements.push(
    `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${role}`,
    `GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO ${role}`,
  );
  return statements;
}

export async function applyAppRole(client, { role, password = null }) {
  assertRoleName(role);
  const { rows: existing } = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role]);
  const login = password ? `LOGIN PASSWORD ${client.escapeLiteral(password)}` : 'NOLOGIN';
  const options = `${login} NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS`;
  await client.query(existing.length ? `ALTER ROLE ${role} ${options}` : `CREATE ROLE ${role} ${options}`);

  const { rows: db } = await client.query('SELECT current_database() AS name');
  const { rows: tables } = await client.query(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
  );
  for (const sql of grantStatements(role, db[0].name, tables.map((t) => t.tablename))) {
    await client.query(sql);
  }
}
