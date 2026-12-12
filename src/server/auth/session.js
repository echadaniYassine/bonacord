import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { pool } from "@/lib/db";

export const SESSION_COOKIE = "bonacord_session";
export const SESSION_HOURS = 8; // absolute lifetime: a working day

const hashToken = (token) => createHash("sha256").update(token).digest("hex");

// Creates the session row and sets the cookie. Call only from a Server Action
// or route handler: cookies cannot be set once a page starts streaming.
export async function createSession(userId) {
  const token = randomBytes(32).toString("base64url"); // 256 bits
  const expires = new Date(Date.now() + SESSION_HOURS * 3600 * 1000);
  await pool.query(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)",
    [hashToken(token), userId, expires],
  );
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true, // not readable by JavaScript in the page
    secure: process.env.NODE_ENV === "production", // HTTPS only in production
    sameSite: "lax", // not sent on cross-site POSTs
    path: "/",
    expires,
  });
}

// Returns the signed-in user, or null. The user row is read fresh on every
// request, so a deactivated account or changed role applies immediately.
// React cache(): the layout and the page both ask for the user; within one
// request the database is queried once and both get the same answer.
export const getSessionUser = cache(async function getSessionUser() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const { rows } = await pool.query(
    `UPDATE sessions s SET last_seen_at = now()
       FROM users u LEFT JOIN departments d ON d.id = u.department_id
      WHERE s.token_hash = $1 AND s.expires_at > now()
        AND u.id = s.user_id AND u.active
     RETURNING u.id, u.name, u.email, u.role, u.department_id AS "departmentId",
               d.name AS "departmentName", u.active`,
    [hashToken(token)],
  );
  return rows[0] ?? null;
});

export async function destroySession() {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) await pool.query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]);
  store.delete(SESSION_COOKIE);
}

// Housekeeping, run on login: expired sessions are useless rows.
export async function pruneExpiredSessions() {
  await pool.query("DELETE FROM sessions WHERE expires_at <= now()");
}