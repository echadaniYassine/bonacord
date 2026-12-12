// Load .env when it exists (local dev). In CI the variables come from the workflow.
export function loadEnv() {
  try {
    process.loadEnvFile('.env');
  } catch {
    // no .env file: rely on the real environment
  }
}

export function requireUrl(name = 'DATABASE_URL') {
  const url = process.env[name];
  if (!url) {
    console.error(`${name} is not set. Copy .env.example to .env first.`);
    process.exit(1);
  }
  return url;
}

// Destructive scripts only run against a local database unless explicitly allowed.
export function assertResettable(url) {
  const host = new URL(url).hostname;
  const local = ['localhost', '127.0.0.1', '::1'].includes(host);
  if (!local && process.env.ALLOW_DB_RESET !== '1') {
    console.error(`Refusing to reset non-local database host "${host}". Set ALLOW_DB_RESET=1 to force.`);
    process.exit(1);
  }
}
