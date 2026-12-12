export const initialsOf = (name) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2) // first two words, as in the design: "Nadia El Fassi" -> "NE"
    .map((word) => word[0])
    .join("")
    .toUpperCase();

// Decorative: the name is always written next to it.
export function Avatar({ name }) {
  return (
    <span
      aria-hidden="true"
      className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-soft text-label font-medium text-brand"
    >
      {initialsOf(name)}
    </span>
  );
}
