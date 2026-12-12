import "server-only";
import { cookies, headers } from "next/headers";
import { LOCALE_COOKIE, getTranslator, isLocale, localeFromAcceptLanguage } from "./index";

// The chosen language lives in a cookie; first visit falls back to the browser's language.
export async function getLocale() {
  const saved = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isLocale(saved)) return saved;
  return localeFromAcceptLanguage((await headers()).get("accept-language"));
}

export async function getT() {
  const locale = await getLocale();
  return { locale, t: getTranslator(locale) };
}
