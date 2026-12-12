import { getT } from "@/i18n/server";
import { getShellData } from "@/server/shell";
import { Logo, NavList, UserBlock } from "./shell-parts";

// Desktop sidebar (from 1024px). Sticky, so it stays visible while the page scrolls.
export async function Sidebar() {
  const [{ user, awaiting }, { t }] = await Promise.all([getShellData(), getT()]);
  return (
    <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-xs border-r border-line bg-surface px-lg py-xl lg:flex">
      <div className="pb-xl pl-md">
        <Logo />
      </div>
      <NavList user={user} awaiting={awaiting} t={t} />
      <div className="mt-auto">
        <UserBlock user={user} t={t} />
      </div>
    </aside>
  );
}

export function SidebarFallback() {
  return <div aria-hidden="true" className="hidden w-60 shrink-0 border-r border-line bg-surface lg:block" />;
}