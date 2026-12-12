import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { Icon } from "@/components/icon";
import { logout } from "@/server/auth/actions";
import { navItemsFor } from "./nav-items";
import { SidebarLink } from "./nav-link";

// Server Components shared by the desktop sidebar and the phone menu.

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-md rounded-md">
      <span aria-hidden="true" className="flex size-9 items-center justify-center rounded-md bg-brand text-heading font-semibold text-brand-ink">
        B
      </span>
      <span className="text-heading font-semibold">Bonacord</span>
    </Link>
  );
}

export function NavList({ user, awaiting, t }) {
  return (
    <nav aria-label={t("nav.label")}>
      <ul className="flex flex-col gap-xs">
        {navItemsFor(user, { awaiting }).map((item) => (
          <li key={item.key}>
            <SidebarLink
              href={item.href}
              icon={item.icon}
              exact={item.exact}
              exclude={item.exclude}
              label={t(`nav.${item.key}`)}
              count={item.count}
              countLabel={item.count ? t("nav.waitingForYou", { count: item.count }) : undefined}
            />
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function UserBlock({ user, t }) {
  const role = t(`roles.${user.role}`);
  return (
    <div className="flex items-center gap-sm border-t border-line p-md">
      <Avatar name={user.name} />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">{user.name}</span>
        <span className="truncate text-small text-muted">
          {user.departmentName ? t("nav.userRole", { role, department: user.departmentName }) : role}
        </span>
      </div>
      <form action={logout}>
        <button
          type="submit"
          aria-label={t("nav.logout")}
          title={t("nav.logout")}
          className="flex size-9 items-center justify-center rounded-md text-ink hover:bg-neutral-soft"
        >
          <Icon name="logout" />
        </button>
      </form>
    </div>
  );
}

export function NotificationBell({ count, t }) {
  return (
    <span role="img" aria-label={t.plural("nav.notifications", count)} className="flex items-center gap-xs text-ink">
      <Icon name="bell" className="size-5" />
      {count > 0 && (
        <span aria-hidden="true" className="rounded-full bg-danger px-1.5 text-label font-medium text-brand-ink">
          {count}
        </span>
      )}
    </span>
  );
}