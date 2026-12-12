import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Icon } from "@/components/icon";
import { StatusBadge } from "@/components/status-badge";
import { PageFallback, TopBar } from "@/components/app-shell/top-bar";
import { getT } from "@/i18n/server";
import { formatDate, formatMoney } from "@/lib/format";
import { canCreateRequest } from "@/server/auth/rbac";
import { STATUS_GROUPS, listMyRequests } from "@/server/requests/queries";
import { getShellData } from "@/server/shell";

const EDITABLE = ["DRAFT", "RETURNED"];

// "My requests": the signed-in user's own requests, filtered by a status tab.
// The tab lives in the URL (?status=in_approval), so it survives a reload and
// can be shared; the server validates it against a fixed list.
export default function MyRequestsPage({ searchParams }) {
  return (
    <Suspense fallback={<PageFallback />}>
      <MyRequests searchParams={searchParams} />
    </Suspense>
  );
}

async function MyRequests({ searchParams }) {
  const [{ user }, { locale, t }, params] = await Promise.all([getShellData(), getT(), searchParams]);
  // Roles that never create requests (director, finance, admin) have nothing here.
  if (!canCreateRequest(user)) redirect("/");

  const group = Object.hasOwn(STATUS_GROUPS, params.status) ? params.status : "all";
  // Set by the form after a successful submit; only a well-formed number is shown back.
  const submitted = /^DA-\d{4}-\d{4,}$/.test(params.submitted ?? "") ? params.submitted : null;
  const { rows, groupCounts } = await listMyRequests(user, { group });

  return (
    <>
      <TopBar title={t("myRequests.title")} subtitle={t.plural("myRequests.subtitle", groupCounts.all)} />
      <main className="flex flex-col gap-lg px-lg py-lg lg:px-2xl lg:py-xl">
        {submitted && (
          <p role="status" className="flex items-center gap-sm rounded-md bg-success-soft p-md text-success">
            <Icon name="check" />
            {t("myRequests.submittedBanner", { number: submitted })}
          </p>
        )}
        <nav aria-label={t("myRequests.tabsLabel")} className="-mx-lg overflow-x-auto px-lg lg:mx-0 lg:px-0">
          <ul className="flex min-w-max gap-xl border-b border-line">
            {Object.keys(STATUS_GROUPS).map((key) => {
              const current = key === group;
              return (
                <li key={key}>
                  <Link
                    href={key === "all" ? "/requests" : `/requests?status=${key}`}
                    aria-current={current ? "page" : undefined}
                    className={`-mb-px flex items-center gap-xs border-b-2 pb-2.5 ${
                      current ? "border-brand font-medium text-brand" : "border-transparent text-muted hover:text-ink"
                    }`}
                  >
                    {t(`myRequests.tabs.${key}`)}
                    <span className="font-mono text-mono">({groupCounts[key]})</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <section className="overflow-hidden rounded-lg border border-line bg-surface">
          {rows.length === 0 ? (
            <p className="px-xl py-lg text-muted">{t("myRequests.empty")}</p>
          ) : (
            <ul>
              {rows.map((row) => (
                <li key={row.number} className="border-t border-line first:border-t-0">
                  <Link
                    // drafts and returned requests open in the form; the others in the detail page (5c)
                    href={EDITABLE.includes(row.status) ? `/requests/${row.number}/edit` : `/requests/${row.number}`}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-lg gap-y-xs px-lg py-md hover:bg-canvas md:grid-cols-[120px_minmax(0,1fr)_150px_170px_110px_16px] md:px-xl"
                  >
                    <span className="font-mono text-mono text-muted">{row.number}</span>
                    <span className="col-span-2 row-start-2 flex min-w-0 flex-col md:col-span-1 md:row-start-auto">
                      <span className="truncate font-medium">{row.title}</span>
                      <span className="text-small text-muted">{t.plural("myRequests.items", row.itemCount)}</span>
                    </span>
                    <span className="row-start-3 font-mono text-mono md:row-start-auto md:text-right">
                      {formatMoney(row.totalMinor, locale)} {t("common.mad")}
                    </span>
                    <span className="col-start-2 row-start-1 justify-self-end md:col-start-auto md:row-start-auto md:justify-self-start">
                      <StatusBadge status={row.status} label={t(`status.${row.status}`)} />
                    </span>
                    <span className="col-start-2 row-start-3 justify-self-end text-small text-muted md:col-start-auto md:row-start-auto md:justify-self-start">
                      {formatDate(row.updatedAt, locale)}
                    </span>
                    <Icon name="chevron" className="hidden size-4 text-muted md:block" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </>
  );
}