import { requireUser } from "@/server/auth/current-user";
import { logout } from "@/server/auth/actions";
import { getT } from "@/i18n/server";
import { Icon } from "@/components/icon";

// Temporary home page: proves the session works end to end.
// The real role-aware dashboard is milestone 5.
export default async function HomePage() {
  const user = await requireUser(); // redirects to /login when signed out
  const { t } = await getT();

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-lg p-xl">
      <h1 className="text-display font-semibold">Bonacord</h1>
      <p>{t("home.signedInAs", { name: user.name, role: t(`roles.${user.role}`) })}</p>
      <p className="text-muted">{t("home.next")}</p>
      <form action={logout}>
        <button
          type="submit"
          className="flex min-h-11 items-center gap-sm rounded-md border border-line-strong bg-surface px-lg py-sm font-medium hover:bg-neutral-soft"
        >
          <Icon name="logout" />
          {t("home.logout")}
        </button>
      </form>
    </main>
  );
}
