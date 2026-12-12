import { describe, expect, it } from "vitest";
import { pool, tx, makeUser, uid } from "./db.js";
import { LOGIN_LIMITS, isLoginBlocked, recordLoginAttempt } from "@/server/auth/rate-limit";

const fakeIp = () => `203.0.113.${Math.floor(Math.random() * 250)}-${uid()}`; // TEST-NET range + suffix

describe("login rate limiting", () => {
  it(`blocks an email after ${LOGIN_LIMITS.perEmail} failures`, async () => {
    const email = `${uid()}@test.example`;
    for (let i = 0; i < LOGIN_LIMITS.perEmail - 1; i++) {
      await recordLoginAttempt(pool, { email, ip: fakeIp(), succeeded: false });
    }
    expect(await isLoginBlocked(pool, { email, ip: fakeIp() })).toBe(false);
    await recordLoginAttempt(pool, { email: email.toUpperCase(), ip: fakeIp(), succeeded: false });
    expect(await isLoginBlocked(pool, { email, ip: fakeIp() })).toBe(true); // case-insensitive
  });

  it(`blocks an address after ${LOGIN_LIMITS.perIp} failures on any accounts`, async () => {
    const ip = fakeIp();
    for (let i = 0; i < LOGIN_LIMITS.perIp; i++) {
      await recordLoginAttempt(pool, { email: `${uid()}@test.example`, ip, succeeded: false });
    }
    expect(await isLoginBlocked(pool, { email: `${uid()}@test.example`, ip })).toBe(true);
  });

  it("ignores failures older than the window", async () => {
    const email = `${uid()}@test.example`;
    for (let i = 0; i < LOGIN_LIMITS.perEmail; i++) {
      await pool.query(
        "INSERT INTO login_attempts (email, ip, succeeded, at) VALUES ($1, $2, false, now() - make_interval(mins => $3))",
        [email, fakeIp(), LOGIN_LIMITS.windowMinutes + 1],
      );
    }
    expect(await isLoginBlocked(pool, { email, ip: fakeIp() })).toBe(false);
  });

  it("a successful login clears that email's failures", async () => {
    const email = `${uid()}@test.example`;
    for (let i = 0; i < LOGIN_LIMITS.perEmail - 1; i++) {
      await recordLoginAttempt(pool, { email, ip: fakeIp(), succeeded: false });
    }
    await recordLoginAttempt(pool, { email, ip: fakeIp(), succeeded: true });
    await recordLoginAttempt(pool, { email, ip: fakeIp(), succeeded: false });
    expect(await isLoginBlocked(pool, { email, ip: fakeIp() })).toBe(false);
  });
});

describe("sessions table", () => {
  it("stores only a SHA-256 hex hash, never a raw token", async () => {
    await expect(tx(async (c) => {
      const userId = await makeUser(c, { role: "FINANCE" });
      await c.query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ('raw-token', $1, now() + interval '1 hour')", [userId]);
    })).rejects.toThrow(/sessions_token_hash_check/);
  });

  it("refuses a session that expires before it starts", async () => {
    await expect(tx(async (c) => {
      const userId = await makeUser(c, { role: "FINANCE" });
      await c.query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (repeat('a', 64), $1, now() - interval '1 second')", [userId]);
    })).rejects.toThrow(/sessions_check/);
  });
});
