import { Icon } from "@/components/icon";

// One badge per request status, as on the Figma "Components" page (Status/*).
const STYLES = {
  DRAFT: ["bg-neutral-soft text-neutral", "draft"],
  SUBMITTED: ["bg-warning-soft text-warning", "clock"],
  MANAGER_APPROVED: ["bg-brand-soft text-brand", "check"],
  FINANCE_APPROVED: ["bg-success-soft text-success", "check"],
  ORDERED: ["bg-success-soft text-success", "box"],
  RETURNED: ["bg-warning-soft text-warning", "back"],
  REJECTED: ["bg-danger-soft text-danger", "x"],
  CANCELLED: ["bg-neutral-soft text-neutral", "slash"],
};

// The label is passed in already translated, so this stays a plain component.
export function StatusBadge({ status, label }) {
  const [colors, icon] = STYLES[status] ?? STYLES.DRAFT;
  return (
    <span className={`inline-flex shrink-0 items-center gap-xs rounded-full py-0.75 pr-2.5 pl-2 text-label font-medium ${colors}`}>
      <Icon name={icon} className="size-3.5" />
      {label}
    </span>
  );
}