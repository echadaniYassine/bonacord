// Horizontal bar: committed part of a budget (brand), and optionally the
// amount of one request on top of it (warning), as in the designs.
export function BudgetBar({ amountMinor, committedMinor, extraMinor = 0, height = "h-2", label }) {
  const pct = (part) => (amountMinor > 0 ? Math.min(100, (part / amountMinor) * 100) : 0);
  const committed = pct(committedMinor);
  const extra = Math.min(100 - committed, pct(extraMinor));
  return (
    <div
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={`flex w-full overflow-hidden rounded-full bg-neutral-soft ${height}`}
    >
      <div className="bg-brand" style={{ width: `${committed}%` }} />
      {extra > 0 && <div className="bg-warning" style={{ width: `${extra}%` }} />}
    </div>
  );
}