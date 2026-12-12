import "server-only";

// Fixed limits for failed logins in a sliding 15-minute window.
// Per email: slows guessing one account's password.
// Per address: slows one client trying many accounts.
export const LOGIN_LIMITS = Object.freeze({ windowMinutes: 15, perEmail: 5, perIp: 20 });

// db is a pg Pool or client, so tests can pass the test database.
export async function isLoginBlocked(db, { email, ip }) {
  const { rows: [r] } = await db.query(
    `SELECT
       count(*) FILTER (WHERE lower(email) = lower($1)) AS by_email,
       count(*) FILTER (WHERE ip = $2) AS by_ip
     FROM login_attempts
     WHERE NOT succeeded AND at > now() - make_interval(mins => $3)
       AND (lower(email) = lower($1) OR ip = $2)`,
    [email, ip, LOGIN_LIMITS.windowMinutes],
  );
  return Number(r.by_email) >= LOGIN_LIMITS.perEmail || Number(r.by_ip) >= LOGIN_LIMITS.perIp;
}

export async function recordLoginAttempt(db, { email, ip, succeeded }) {
  await db.query("INSERT INTO login_attempts (email, ip, succeeded) VALUES ($1, $2, $3)", [
    email,
    ip,
    succeeded,
  ]);
  // A success clears the email's failures, so a user who finally remembers is not stuck.
  if (succeeded) {
    await db.query("DELETE FROM login_attempts WHERE lower(email) = lower($1) AND NOT succeeded", [email]);
  }
}

export async function pruneLoginAttempts(db) {
  await db.query("DELETE FROM login_attempts WHERE at < now() - interval '1 day'");
}
