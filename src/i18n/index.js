import en from "./en";
import fr from "./fr";

export const LOCALES = Object.freeze(["en", "fr"]);
export const DEFAULT_LOCALE = "en";
export const LOCALE_COOKIE = "bonacord_lang";

const DICTIONARIES = { en, fr };

export const isLocale = (value) => LOCALES.includes(value);

// Picks the first supported language from an Accept-Language header.
export function localeFromAcceptLanguage(header) {
  for (const part of (header ?? "").split(",")) {
    const code = part.trim().slice(0, 2).toLowerCase();
    if (isLocale(code)) return code;
  }
  return DEFAULT_LOCALE;
}

// t("login.title") or t("home.signedInAs", { name: "Karim" }).
// A missing key throws, so it can never show up as raw text in the UI.
export function getTranslator(locale) {
  const lang = isLocale(locale) ? locale : DEFAULT_LOCALE;
  const dictionary = DICTIONARIES[lang];
  function t(key, values) {
    const text = key.split(".").reduce((node, part) => node?.[part], dictionary);
    if (typeof text !== "string") throw new Error(`Missing translation: ${key}`);
    return values ? text.replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? `{${name}}`)) : text;
  }
  // t.plural("dashboard.days", 3) reads "dashboard.days.one" or "dashboard.days.other"
  // using the language's own plural rules (in French, 0 and 1 are singular).
  const rules = new Intl.PluralRules(lang);
  t.plural = (key, count, values = {}) =>
    t(`${key}.${rules.select(count) === "one" ? "one" : "other"}`, { count, ...values });
  return t;
}

export { DICTIONARIES };