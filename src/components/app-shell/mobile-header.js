import { LanguageToggle } from "@/components/language-toggle";
import { getT } from "@/i18n/server";
import { getShellData } from "@/server/shell";
import { MobileMenu } from "./mobile-menu";
import { TabLink } from "./nav-link";
import { navItemsFor } from "./nav-items";
import { Logo, NavList, NotificationBell, UserBlock } from "./shell-parts";

// Phones and tablets (below 1024px): a header with the menu button, and a tab bar at the bottom.
export async function MobileHeader() {
  const [{ user, unread, awaiting }, { locale, t }] = await Promise.all([getShellData(), getT()]);
  return (
    <header className="flex h-15 items-center gap-sm border-b border-line bg-surface px-lg lg:hidden">
      <MobileMenu openLabel={t("nav.openMenu")} closeLabel={t("nav.closeMenu")} title={t("nav.menu")}>
        <div className="flex flex-1 flex-col gap-lg px-lg pb-lg">
          <NavList user={user} awaiting={awaiting} t={t} />
          <div className="self-start">
            <LanguageToggle locale={locale} label={t("language.label")} />
          </div>
          <div className="mt-auto">
            <UserBlock user={user} t={t} />
          </div>
        </div>
      </MobileMenu>
      <Logo />
      <div className="ml-auto">
        <NotificationBell count={unread} t={t} />
      </div>
    </header>
  );
}

export async function BottomTabs() {
  const [{ user, awaiting }, { t }] = await Promise.all([getShellData(), getT()]);
  const items = navItemsFor(user, { awaiting });
  return (
    <nav
      aria-label={t("nav.label")}
      className="fixed inset-x-0 bottom-0 z-10 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      {items.map((item) => (
        <TabLink
          key={item.key}
          href={item.href}
          icon={item.icon}
          exact={item.exact}
          exclude={item.exclude}
          label={t(`nav.tabs.${item.key}`)}
          count={item.count}
          countLabel={item.count ? t("nav.waitingForYou", { count: item.count }) : undefined}
        />
      ))}
    </nav>
  );
}