// Formatting for money, dates and durations, in the user's language.
// Money is stored as integer minor units (centimes): 4860000 -> "48,600.00".
// Pure functions (no server-only): usable on the server and in the browser.

const INTL_LOCALE = { en: "en-US", fr: "fr-FR" };
const intlLocale = (locale) => INTL_LOCALE[locale] ?? INTL_LOCALE.en;

// 4860000 -> "48,600.00" (en) or "48 600,00" (fr). The currency code is written
// by the caller ("MAD"), as in the designs, so columns stay aligned.
export function formatMoney(minor, locale) {
  return new Intl.NumberFormat(intlLocale(locale), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(minor) / 100);
}

// "Dec 9, 2026" (en) or "9 déc. 2026" (fr). Dates are shown in the organization's time zone.
export const TIME_ZONE = "Africa/Casablanca";

export function formatDate(value, locale) {
  return new Intl.DateTimeFormat(intlLocale(locale), {
    day: "numeric", month: "short", year: "numeric", timeZone: TIME_ZONE,
  }).format(new Date(value));
}

export function formatDateTime(value, locale) {
  return new Intl.DateTimeFormat(intlLocale(locale), {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: TIME_ZONE,
  }).format(new Date(value));
}

// 1200 -> "1,200" (en) or "1 200" (fr): whole numbers such as quantities.
export function formatCount(value, locale) {
  return new Intl.NumberFormat(intlLocale(locale), { maximumFractionDigits: 0 }).format(value);
}

// 1.84 -> "1.8" (en) or "1,8" (fr): one decimal, for day counts.
export function formatDecimal(value, locale) {
  return new Intl.NumberFormat(intlLocale(locale), { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(value);
}

// 44 -> "44%" (en) or "44 %" (fr).
export function formatPercent(value, locale) {
  return new Intl.NumberFormat(intlLocale(locale), { style: "percent", maximumFractionDigits: 0 }).format(value / 100);
}

// Whole days between two instants (never negative): "waiting 3 days".
export function daysBetween(from, to) {
  return Math.max(0, Math.floor((new Date(to) - new Date(from)) / 86_400_000));
}

// "3 hours ago", "il y a 2 jours"... from the largest unit that fits.
const UNITS = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];
export function formatRelative(value, now, locale) {
  const diff = new Date(value) - new Date(now); // negative = in the past
  const rtf = new Intl.RelativeTimeFormat(intlLocale(locale), { numeric: "auto" });
  for (const [unit, ms] of UNITS) {
    if (Math.abs(diff) >= ms) return rtf.format(Math.round(diff / ms), unit);
  }
  return rtf.format(0, "minute");
}