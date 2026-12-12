import { Avatar } from "@/components/avatar";
import { LanguageToggle } from "@/components/language-toggle";
import { getT } from "@/i18n/server";
import { getShellData } from "@/server/shell";
import { NotificationBell } from "./shell-parts";

// Page header. On desktop it is the white bar with language, notifications and
// avatar; on phones those live in the mobile header, so only the title shows here.
export async function TopBar({ title, subtitle, actions }) {
  const [{ user, unread }, { locale, t }] = await Promise.all([getShellData(), getT()]);
  return (
    <header className="flex items-center gap-lg px-lg pt-lg lg:border-b lg:border-line lg:bg-surface lg:px-2xl lg:py-lg">
      <div className="flex min-w-0 flex-1 flex-col">
        <h1 className="truncate text-heading font-semibold">{title}</h1>
        {subtitle && <p className="truncate text-small text-muted">{subtitle}</p>}
      </div>
      {actions}
      <div className="hidden items-center gap-lg lg:flex">
        <LanguageToggle locale={locale} label={t("language.label")} />
        <NotificationBell count={unread} t={t} />
        <Avatar name={user.name} />
      </div>
    </header>
  );
}

export function PageFallback() {
  return <div aria-busy="true" className="flex-1" />;
}