// CSV for spreadsheets (RFC 4180): comma separated, CRLF line ends, quotes
// doubled, and a UTF-8 byte order mark so Excel reads accents correctly.
// Pure functions, tested in tests/unit/csv.test.js.

// A text cell starting with = + - @ (or a tab / carriage return) would run as a
// formula when opened in a spreadsheet ("CSV injection"): it gets a leading
// apostrophe. Numbers are written as they are (a negative amount stays a number).
const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value) {
  if (value == null) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  let text = String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) || text !== text.trim() ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(headers, rows) {
  const lines = [headers, ...rows].map((row) => row.map(csvCell).join(","));
  return `﻿${lines.join("\r\n")}\r\n`;
}

// Minor units -> a plain decimal number for spreadsheets: 4860050 -> 48600.5
export const minorToNumber = (minor) => (minor == null ? null : Number(minor) / 100);

// Days with one decimal, or empty.
export const days = (value) => (value == null ? null : Math.round(value * 10) / 10);