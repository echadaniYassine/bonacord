// Amounts typed by people -> integer minor units (centimes), and back.
// Pure: used by the form (live total) and by the server (validation),
// so both compute exactly the same numbers.

export const MAX_UNIT_PRICE_MINOR = 99_999_999_99; // 99,999,999.99 MAD per unit

// "21500", "21500.5", "21500,50", "21 500,00" -> 2150000 / 2150050 ... ; anything else -> null.
// Thousands separators other than spaces are refused: "1,500" could mean 1.5 or 1500.
export function parseAmount(text) {
  if (typeof text !== "string") return null;
  const compact = text.replace(/[\s  ]/g, "");
  const match = /^(\d{1,10})(?:[.,](\d{1,2}))?$/.exec(compact);
  if (!match) return null;
  const minor = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return minor <= MAX_UNIT_PRICE_MINOR ? minor : null;
}

// Whole quantity from 1 to 100,000 (same range as the database CHECK); else null.
export function parseQuantity(text) {
  const value = String(text ?? "").trim();
  if (!/^\d{1,6}$/.test(value)) return null;
  const n = Number(value);
  return n >= 1 && n <= 100_000 ? n : null;
}

// 2150000 -> "21500.00": the value an input shows when a saved draft is reopened.
export const minorToInput = (minor) => (Number(minor) / 100).toFixed(2);