"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { pool } from "@/lib/db";
import { burnPasswordCheck, verifyPassword } from "./password";
import { createSession, destroySession, pruneExpiredSessions } from "./session";
import { isLoginBlocked, pruneLoginAttempts, recordLoginAttempt } from "./rate-limit";
import { DEMO_ACCOUNTS, isDemoMode } from "./demo";

// Server Actions: these run only on the server, called from <form action={...}>.
// Inputs are validated with Zod; error codes are translated by the page.

const LoginSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(200),
});

async function clientIp() {
  // On Vercel, x-forwarded-for is set by the platform; elsewhere it can be spoofed,
  // which is why the per-email limit exists too.
  const forwarded = (await headers()).get("x-forwarded-for");
  return forwarded?.split(",")[0].trim() || "unknown";
}

async function findUserByEmail(email) {
  const { rows } = await pool.query(
    "SELECT id, password_hash, active FROM users WHERE lower(email) = lower($1)",
    [email],
  );
  return rows[0] ?? null;
}

export async function login(_previousState, formData) {
  const parsed = LoginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { error: "invalid_input" };
  const { email, password } = parsed.data;
  const ip = await clientIp();

  if (await isLoginBlocked(pool, { email, ip })) return { error: "rate_limited" };

  const user = await findUserByEmail(email);
  const ok =
    user && user.active && user.password_hash
      ? await verifyPassword(password, user.password_hash)
      : await burnPasswordCheck(password);

  await recordLoginAttempt(pool, { email, ip, succeeded: ok });
  // Same message for unknown email, wrong password or inactive account.
  if (!ok) return { error: "invalid_credentials" };

  await Promise.all([pruneExpiredSessions(), pruneLoginAttempts(pool)]);
  await createSession(user.id);
  redirect("/");
}

// One-click demo login. Only the four fixed demo accounts, only when DEMO_MODE=1.
export async function demoLogin(formData) {
  if (!isDemoMode()) return;
  const account = DEMO_ACCOUNTS.find((a) => a.role === formData.get("role"));
  if (!account) return;
  const user = await findUserByEmail(account.email);
  if (!user?.active) return;
  await createSession(user.id);
  redirect("/");
}

export async function logout() {
  await destroySession();
  redirect("/login");
}
