"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/icon";

// Client Component only because it needs the current URL (usePathname) to
// mark the active entry. Labels arrive already translated from the server.
// exclude: a sub-path that has its own entry ("/requests/new" is not "My requests").
function isActive(pathname, href, exact, exclude) {
  if (exact) return pathname === href;
  if (exclude && pathname.startsWith(exclude)) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SidebarLink({ href, icon, label, exact, exclude, count, countLabel }) {
  const active = isActive(usePathname(), href, exact, exclude);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex h-10 items-center gap-md rounded-md px-md py-sm ${
        active ? "bg-brand-soft font-medium text-brand" : "text-ink hover:bg-neutral-soft"
      }`}
    >
      <Icon name={icon} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count > 0 && (
        <span className="rounded-full bg-brand px-1.75 py-px text-label font-medium text-brand-ink">
          <span aria-hidden="true">{count}</span>
          <span className="sr-only">{countLabel}</span>
        </span>
      )}
    </Link>
  );
}

export function TabLink({ href, icon, label, exact, exclude, count, countLabel }) {
  const active = isActive(usePathname(), href, exact, exclude);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex min-h-14 flex-1 flex-col items-center justify-center gap-xs text-small ${
        active ? "font-medium text-brand" : "text-muted"
      }`}
    >
      <span className="relative">
        <Icon name={icon} className="size-5" />
        {count > 0 && (
          <span className="absolute -top-1.5 left-3 rounded-full bg-brand px-1.5 text-label font-medium text-brand-ink">
            <span aria-hidden="true">{count}</span>
            <span className="sr-only">{countLabel}</span>
          </span>
        )}
      </span>
      {label}
    </Link>
  );
}