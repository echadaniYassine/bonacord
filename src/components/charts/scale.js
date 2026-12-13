// Axis helpers for the report charts. Pure functions (no React), tested in
// tests/unit/chart-scale.test.js.

// A "nice" axis from 0 to at least `max`: steps of 1, 2, 2.5 or 5 x 10^n.
// niceScale(184_000) -> { max: 200_000, ticks: [0, 50_000, 100_000, 150_000, 200_000] }
export function niceScale(max, count = 4) {
  if (!(max > 0)) return { max: 1, ticks: [0, 1] };
  const rough = max / count;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * magnitude).find((s) => s >= rough);
  const top = Math.ceil(max / step) * step;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => Number((i * step).toPrecision(12)));
  return { max: top, ticks };
}

// 1_250_000 (minor units) -> "12.5k" / "12,5 k" ; axis labels stay short.
export function compactMoney(minor, locale) {
  return new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(minor / 100);
}

// Short month names in the user's language: ["Jan", "Feb", …] / ["janv.", "févr.", …].
export function monthNames(locale, style = "short") {
  const format = new Intl.DateTimeFormat(locale === "fr" ? "fr-FR" : "en-US", { month: style, timeZone: "UTC" });
  return Array.from({ length: 12 }, (_, i) => format.format(new Date(Date.UTC(2026, i, 15))));
}