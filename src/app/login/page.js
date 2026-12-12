import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Icon } from "@/components/icon";
import { Avatar } from "@/components/avatar";
import { LanguageToggle } from "@/components/language-toggle";
import { getT } from "@/i18n/server";
import { getSessionUser } from "@/server/auth/session";
import { demoLogin } from "@/server/auth/actions";
import { DEMO_ACCOUNTS, DEMO_PASSWORD_DEFAULT, isDemoMode } from "@/server/auth/demo";
import { LoginForm } from "./login-form";

// Server Component: runs on the server for each request (it reads cookies),
// so the session check and the translations never reach the browser as code.
// The request-time part sits inside <Suspense>, as Cache Components requires.
export default function LoginPage() {
  return (
    <Suspense fallback={<div aria-busy="true" className="min-h-dvh bg-canvas" />}>
      <Login />
    </Suspense>
  );
}

async function Login() {
  if (await getSessionUser()) redirect("/");
  const { locale, t } = await getT();
  const demo = isDemoMode();

  const steps = [
    ["filePlus", t("login.steps.request")],
    ["check", t("login.steps.manager")],
    ["wallet", t("login.steps.finance")],
    ["box", t("login.steps.order")],
  ];
  const formLabels = {
    email: t("login.email"),
    password: t("login.password"),
    submit: t("login.submit"),
    submitting: t("login.submitting"),
    errors: {
      invalid_input: t("login.errors.invalid_input"),
      invalid_credentials: t("login.errors.invalid_credentials"),
      rate_limited: t("login.errors.rate_limited"),
    },
  };

  return (
    <div className="flex min-h-dvh flex-col lg:flex-row">
      {/* Brand panel: a full column on desktop, a header band on phones. */}
      <section className="flex flex-col gap-lg bg-brand p-lg text-brand-ink lg:w-[560px] lg:shrink-0 lg:justify-between lg:p-3xl">
        <div className="flex items-center justify-between gap-md">
          <div className="flex items-center gap-md">
            <span aria-hidden="true" className="flex size-9 items-center justify-center rounded-md bg-surface text-heading font-semibold text-brand">
              B
            </span>
            <span className="text-heading font-semibold">Bonacord</span>
          </div>
          <div className="lg:hidden">
            <LanguageToggle locale={locale} label={t("language.label")} />
          </div>
        </div>

        <div className="flex flex-col gap-lg lg:max-w-[440px]">
          <h2 className="text-heading font-semibold lg:text-display">{t("login.tagline")}</h2>
          <p className="hidden text-subheading font-medium lg:block">{t("login.intro")}</p>
          <ul className="hidden flex-col gap-sm lg:flex">
            {steps.map(([icon, label]) => (
              <li key={icon} className="flex items-center gap-sm">
                <Icon name={icon} />
                {label}
              </li>
            ))}
          </ul>
        </div>

        <p className="hidden text-small lg:block lg:max-w-[440px]">{t("login.footer")}</p>
      </section>

      <main className="flex flex-1 flex-col items-center px-lg py-xl lg:px-3xl">
        <div className="hidden w-full justify-end lg:flex">
          <LanguageToggle locale={locale} label={t("language.label")} />
        </div>

        <div className="flex w-full max-w-[420px] flex-1 flex-col justify-center gap-lg">
          <div className="flex flex-col gap-xs">
            <h1 className="text-display font-semibold">{t("login.title")}</h1>
            <p className="text-muted">{t("login.subtitle")}</p>
          </div>

          <p className="flex items-start gap-sm rounded-md bg-brand-soft p-md text-small">
            <Icon name="info" className="mt-px size-4 text-brand" />
            {t("login.notice")}
          </p>

          {demo && (
            <>
              <div className="flex flex-col gap-sm">
                <h2 className="text-label font-medium uppercase text-muted">{t("login.demoAccounts")}</h2>
                <ul className="flex flex-col gap-sm">
                  {DEMO_ACCOUNTS.map((account) => {
                    const role = t(`roles.${account.role}`);
                    const detail = account.department ? `${role} · ${t(`departments.${account.department}`)}` : role;
                    return (
                      <li key={account.role}>
                        {/* A Server Action per account; only the role is sent, the server picks the user. */}
                        <form action={demoLogin}>
                          <input type="hidden" name="role" value={account.role} />
                          <button
                            type="submit"
                            aria-label={t("login.signInAs", { name: account.name, role })}
                            className="flex min-h-13 w-full items-center gap-md rounded-md border border-line bg-surface px-md py-sm text-left hover:border-line-strong"
                          >
                            <Avatar name={account.name} />
                            <span className="flex min-w-0 flex-1 flex-col">
                              <span className="font-medium">
                                {account.name} {t("login.demoSuffix")}
                              </span>
                              <span className="text-small text-muted">{detail}</span>
                            </span>
                            <Icon name="chevron" className="size-4 text-muted" />
                          </button>
                        </form>
                      </li>
                    );
                  })}
                </ul>
              </div>

              <div className="flex items-center gap-md text-small text-muted">
                <span className="h-px flex-1 bg-line" />
                {t("login.or")}
                <span className="h-px flex-1 bg-line" />
              </div>
            </>
          )}

          <LoginForm
            labels={formLabels}
            demoPasswordHint={
              demo ? t("login.demoPassword", { password: process.env.DEMO_PASSWORD || DEMO_PASSWORD_DEFAULT }) : null
            }
          />
        </div>

        <p className="mt-xl self-start text-small text-muted lg:hidden">{t("login.footerShort")}</p>
      </main>
    </div>
  );
}
