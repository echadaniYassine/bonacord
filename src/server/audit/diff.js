// What one audit row changed, for the viewer. Pure function (no database).

// Columns that change on every write and would only add noise.
const NOISE = new Set(["updated_at", "created_at"]);

/**
 * before/after (jsonb) -> { op, fields: [{ name, before, after }] }.
 * Insert: the new values; delete: the old ones; update: only what changed.
 * Pure function, tested in tests/unit/audit-diff.test.js.
 */
export function describeChange(before, after) {
  const op = before == null ? "INSERT" : after == null ? "DELETE" : "UPDATE";
  const names = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])].filter((n) => !NOISE.has(n) && n !== "id");
  const fields = [];
  for (const name of names) {
    const b = before?.[name] ?? null;
    const a = after?.[name] ?? null;
    if (op === "UPDATE" && JSON.stringify(a) === JSON.stringify(b)) continue;
    if (op !== "UPDATE" && (op === "INSERT" ? a : b) === null) continue;
    fields.push({ name, before: op === "INSERT" ? undefined : b, after: op === "DELETE" ? undefined : a });
  }
  return { op, fields };
}