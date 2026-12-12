"use server";

import { cookies } from "next/headers";
import { LOCALE_COOKIE, isLocale } from "./index";

// Server Action behind the EN/FR toggle. Works without JavaScript (plain form post).
export async function setLocale(formData) {
  const locale = formData.get("locale");
  if (!isLocale(locale)) return;
  (await cookies()).set(LOCALE_COOKIE, locale, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
}
