import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageFallback, TopBar } from "@/components/app-shell/top-bar";
import { Icon } from "@/components/icon";
import { StatusBadge } from "@/components/status-badge";
import { DICTIONARIES } from "@/i18n";
import { getT } from "@/i18n/server";
import { daysBetween, formatDate, formatMoney } from "@/lib/format";
import { canApprove } from "@/server/auth/rbac";
import { DECISIONS, TODO_STATUSES, getInbox } from "@/server/requests/inbox";
import { getShellData } from "@/server/shell";
import { QuickActions } from "./quick-actions";

// /approvals: the approver's inbox. Two tabs ("To decide", "Decided by me")
// and filters, all in the URL (?tab=decided&department=3&min=1000), so a
// filtered view survives a reload and can be shared. The filter form is a
// plain GET form: it works without JavaScript and the server reads the result.

const DONE = ["APPROVE", "RETURN", "REJECT", "CANCEL"];
const FILTER_KEYS = ["status", "department", "from", "to", "min", "max"];

export default function ApprovalsPage({ searchParams }) {
  return (
    <Suspense fallback={<PageFallback />}>
      <Approvals searchParams={searchParams} />
    </Suspense>
  );
}

async function Approvals({ searchParams }) {
  const [{ user }, { locale, t }, query] = await Promise.all([getShellData(), getT(), searchParams]);
  if (!canApprove(user)) redirect("/");

  const inbox = await getInbox(user, query);
  const { filters, raw, rows, counts } = inbox;
  const labels = DICTIONARIES[locale].approvals;
  const errors = DICTIONARIES[locale].requestDetail.errors;
  const money = (minor) => formatMoney(minor, locale);
  const now = new Date();
  const active = FILTER_KEYS.filter((key) => filters[key] != null).length;
  const done = DONE.includes(query.done) && /^DA-\d{4}-\d{4,}$/.test(query.number ?? "") ? query.done : null;

  return (
    <>
      <TopBar title={labels.title} subtitle={t.plural("approvals.subtitle", counts.todo)} />
      <main className="flex flex-col gap-lg px-lg py-lg lg:px-2xl lg:py-xl">
        {done && (
          <p role="status" className="flex items-center gap-sm rounded-md bg-success-soft p-md text-small text-success">
            <Icon name="check" />
            {t(`approvals.done.${done}`, { number: query.number })}
          </p>
        )}

        <nav aria-label={labels.tabsLabel} className="-mx-lg overflow-x-auto px-lg lg:mx-0 lg:px-0">
          <ul className="flex min-w-max gap-xl border-b border-line">
            {inbox.tabs.map((key) => {
              const current = key === filters.tab;
              return (
                <li key={key}>
                  <Link
                    href={key === "todo" ? "/approvals" : `/approvals?tab=${key}`}
                    aria-current={current ? "page" : undefined}
                    className={`-mb-px flex items-center gap-xs border-b-2 pb-2.5 ${
                      current ? "border-brand font-medium text-brand" : "border-transparent text-muted hover:text-ink"
                    }`}
                  >
                    {labels.tabs[key]}
                    <span className="font-mono text-mono">({counts[key]})</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <Filters
          tab={filters.tab}
          raw={raw}
          active={active}
          departments={inbox.departments}
          labels={labels.filters}
          statusLabel={(s) => (filters.tab === "todo" ? t(`status.${s}`) : labels.decision[s])}
        />
        {inbox.invalid.length > 0 && (
          <p role="alert" className="flex items-center gap-sm rounded-md bg-warning-soft p-md text-small text-warning">
            <Icon name="alert" />
            {labels.filters.invalid}
          </p>
        )}

        <section className="overflow-hidden rounded-lg border border-line bg-surface">
          {rows.length === 0 ? (
            <p className="px-xl py-lg text-muted">{active > 0 ? labels.empty.filtered : labels.empty[filters.tab]}</p>
          ) : filters.tab === "todo" ? (
            <ToDecideList rows={rows} labels={labels} errors={errors} t={t} money={money} now={now} locale={locale} />
          ) : filters.tab === "to_order" ? (
            <ToOrderList rows={rows} labels={labels} t={t} money={money} now={now} locale={locale} />
          ) : (
            <DecidedList rows={rows} labels={labels} t={t} money={money} locale={locale} />
          )}
        </section>
        {rows.length >= inbox.limit && (
          <p className="text-small text-muted">{t("approvals.limitNote", { count: inbox.limit })}</p>
        )}
      </main>
    </>
  );
}

// The filters as a GET form. Closed by default on every screen size, open
// while filters are applied so you can see what is filtering the list.
function Filters({ tab, raw, active, departments, labels, statusLabel }) {
  const statuses = tab === "todo" ? TODO_STATUSES : tab === "decided" ? DECISIONS : [];
  const dateLabel = { todo: labels.submittedFrom, to_order: labels.approvedFrom, decided: labels.decidedFrom }[tab];
  const field = "flex min-w-0 flex-col gap-xs";
  const input = "w-full min-w-0 rounded-md border border-line-strong bg-surface px-md py-sm";
  return (
    <details open={active > 0 || undefined} className="rounded-lg border border-line bg-surface">
      <summary className="flex min-h-11 cursor-pointer items-center gap-sm px-lg py-sm font-medium">
        <Icon name="search" />
        {labels.title}
        {active > 0 && <span className="rounded-full bg-brand px-1.75 text-label text-brand-ink">{active}</span>}
      </summary>
      <form method="get" action="/approvals" className="grid gap-lg border-t border-line p-lg sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1.3fr)]">
        {tab !== "todo" && <input type="hidden" name="tab" value={tab} />}
        {statuses.length > 0 && (
          <div className={field}>
            <label htmlFor="f-status" className="text-small font-medium">{tab === "todo" ? labels.status : labels.decision}</label>
            <select id="f-status" name="status" defaultValue={raw.status ?? ""} className={input}>
              <option value="">{tab === "todo" ? labels.anyStatus : labels.anyDecision}</option>
              {statuses.map((s) => (
                <option key={s} value={s}>{statusLabel(s)}</option>
              ))}
            </select>
          </div>
        )}
        {departments.length > 0 && (
          <div className={field}>
            <label htmlFor="f-department" className="text-small font-medium">{labels.department}</label>
            <select id="f-department" name="department" defaultValue={raw.department ?? ""} className={input}>
              <option value="">{labels.anyDepartment}</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </div>
        )}
        <fieldset className="flex min-w-0 flex-col gap-xs">
          <legend className="pb-xs text-small font-medium">{dateLabel}</legend>
          <div className="flex items-center gap-sm">
            <input type="date" name="from" aria-label={dateLabel} defaultValue={raw.from ?? ""} className={input} />
            <span className="text-small text-muted">{labels.to}</span>
            <input type="date" name="to" aria-label={labels.to} defaultValue={raw.to ?? ""} className={input} />
          </div>
        </fieldset>
        <div className="flex items-end gap-sm">
          <div className={`flex-1 ${field}`}>
            <label htmlFor="f-min" className="text-small font-medium">{labels.min}</label>
            <input id="f-min" name="min" inputMode="decimal" defaultValue={raw.min ?? ""} className={`text-right font-mono text-mono ${input}`} />
          </div>
          <div className={`flex-1 ${field}`}>
            <label htmlFor="f-max" className="text-small font-medium">{labels.max}</label>
            <input id="f-max" name="max" inputMode="decimal" defaultValue={raw.max ?? ""} className={`text-right font-mono text-mono ${input}`} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-sm sm:col-span-2 xl:col-span-4">
          <button type="submit" className="min-h-11 rounded-md bg-brand px-lg py-sm font-medium text-brand-ink hover:bg-brand/90">
            {labels.apply}
          </button>
          {active > 0 && (
            <Link href={tab === "todo" ? "/approvals" : `/approvals?tab=${tab}`} className="rounded-md px-lg py-sm font-medium text-brand hover:bg-brand-soft">
              {labels.clear}
            </Link>
          )}
        </div>
      </form>
    </details>
  );
}

const ROW = "grid grid-cols-[minmax(0,1fr)_auto] gap-x-lg gap-y-sm px-lg py-md md:items-center md:px-xl";

// Desktop: a table-like grid with a header row. Phones: one card per request,
// with Approve and Reject buttons big enough for a thumb (44px).
function ToDecideList({ rows, labels, errors, t, money, now, locale }) {
  const cols = "md:grid-cols-[minmax(0,1fr)_170px_90px_130px_230px]";
  return (
    <>
      <div aria-hidden="true" className={`hidden border-b border-line text-label font-medium uppercase text-muted md:grid ${ROW} ${cols}`}>
        <span>{labels.columns.request}</span>
        <span>{labels.columns.step}</span>
        <span>{labels.columns.waiting}</span>
        <span className="text-right">{labels.columns.amount}</span>
        <span>{labels.columns.actions}</span>
      </div>
      <ul>
        {rows.map((row) => {
          const days = daysBetween(row.waitingSince, now);
          return (
            <li key={row.number} className={`border-t border-line first:border-t-0 ${ROW} ${cols}`}>
              <div className="flex min-w-0 flex-col gap-xs">
                <div className="flex flex-wrap items-center gap-sm">
                  <span className="font-mono text-mono text-muted">{row.number}</span>
                  <span className="md:hidden">
                    <StatusBadge status={row.status} label={t(`status.${row.status}`)} />
                  </span>
                </div>
                <Link href={`/requests/${row.number}`} className="truncate font-medium text-ink hover:text-brand hover:underline">
                  {row.title}
                </Link>
                <span className="truncate text-small text-muted">
                  {row.requesterName} · {row.departmentName} · {formatDate(row.submittedAt, locale)}
                </span>
              </div>
              <span className="hidden text-small md:block">{t(`requestDetail.steps.${row.stepKind}`)}</span>
              <span className={`row-start-1 col-start-2 justify-self-end text-small md:col-start-auto md:row-start-auto md:justify-self-start ${days >= 3 ? "font-medium text-warning" : "text-muted"}`}>
                <span className="md:hidden">{labels.columns.waiting} </span>
                {t.plural("approvals.waiting", days)}
              </span>
              <span className="col-span-2 font-mono text-mono font-medium md:col-span-1 md:text-right">
                {money(row.totalMinor)} <span className="md:hidden">MAD</span>
              </span>
              <div className="col-span-2 flex flex-col gap-sm md:col-span-1">
                <QuickActions number={row.number} version={row.version} labels={labels.quick} errors={errors} />
                <Link
                  href={`/requests/${row.number}`}
                  aria-label={t("approvals.quick.openLabel", { number: row.number })}
                  className="flex min-h-11 items-center justify-center gap-xs rounded-md text-small font-medium text-brand hover:bg-brand-soft md:hidden"
                >
                  {labels.quick.open}
                  <Icon name="chevron" className="size-3.5" />
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

// Finance: approved requests waiting for their purchase order. The order is
// issued from the request page, where the items and the budget are in view.
function ToOrderList({ rows, labels, t, money, now, locale }) {
  const cols = "md:grid-cols-[minmax(0,1fr)_220px_90px_130px_170px]";
  return (
    <>
      <div aria-hidden="true" className={`hidden border-b border-line text-label font-medium uppercase text-muted md:grid ${ROW} ${cols}`}>
        <span>{labels.columns.request}</span>
        <span>{labels.columns.approved}</span>
        <span>{labels.columns.waiting}</span>
        <span className="text-right">{labels.columns.amount}</span>
        <span>{labels.columns.actions}</span>
      </div>
      <ul>
        {rows.map((row) => {
          const days = daysBetween(row.approvedAt, now);
          return (
            <li key={row.number} className={`border-t border-line first:border-t-0 ${ROW} ${cols}`}>
              <div className="flex min-w-0 flex-col gap-xs">
                <span className="font-mono text-mono text-muted">{row.number}</span>
                <span className="truncate font-medium">{row.title}</span>
                <span className="truncate text-small text-muted">{row.requesterName} · {row.departmentName}</span>
              </div>
              <span className="col-span-2 text-small text-muted md:col-span-1">
                {row.approvedByName} · {formatDate(row.approvedAt, locale)}
              </span>
              <span className={`row-start-1 col-start-2 justify-self-end text-small md:col-start-auto md:row-start-auto md:justify-self-start ${days >= 3 ? "font-medium text-warning" : "text-muted"}`}>
                {t.plural("approvals.waiting", days)}
              </span>
              <span className="col-span-2 font-mono text-mono font-medium md:col-span-1 md:text-right">
                {money(row.totalMinor)} <span className="md:hidden">MAD</span>
              </span>
              <Link
                href={`/requests/${row.number}`}
                aria-label={t("approvals.quick.orderLabel", { number: row.number })}
                className="col-span-2 flex min-h-11 items-center justify-center gap-xs rounded-md bg-brand px-md py-sm font-medium text-brand-ink hover:bg-brand/90 md:col-span-1 md:min-h-9"
              >
                <Icon name="box" />
                {labels.quick.order}
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}

const DECISION_BADGE = { APPROVED: "FINANCE_APPROVED", RETURNED: "RETURNED", REJECTED: "REJECTED" };

function DecidedList({ rows, labels, t, money, locale }) {
  const cols = "md:grid-cols-[minmax(0,1fr)_200px_170px_130px]";
  return (
    <>
      <div aria-hidden="true" className={`hidden border-b border-line text-label font-medium uppercase text-muted md:grid ${ROW} ${cols}`}>
        <span>{labels.columns.request}</span>
        <span>{labels.columns.decision}</span>
        <span>{labels.columns.status}</span>
        <span className="text-right">{labels.columns.amount}</span>
      </div>
      <ul>
        {rows.map((row) => (
          <li key={`${row.number}-${row.round}-${row.stepKind}`} className="border-t border-line first:border-t-0">
            <Link href={`/requests/${row.number}`} className={`${ROW} ${cols} hover:bg-canvas`}>
              <span className="flex min-w-0 flex-col gap-xs">
                <span className="font-mono text-mono text-muted">{row.number}</span>
                <span className="truncate font-medium">{row.title}</span>
                <span className="truncate text-small text-muted">{row.requesterName} · {row.departmentName}</span>
                {row.comment && <span className="truncate text-small italic text-muted">“{row.comment}”</span>}
              </span>
              <span className="row-start-1 col-start-2 flex flex-col items-end gap-xs md:col-start-auto md:row-start-auto md:items-start">
                <StatusBadge status={DECISION_BADGE[row.decision]} label={labels.decision[row.decision]} />
                <span className="text-small text-muted">
                  {t(`requestDetail.steps.${row.stepKind}`)} · {formatDate(row.decidedAt, locale)}
                </span>
              </span>
              <span className="hidden md:block">
                <StatusBadge status={row.status} label={t(`status.${row.status}`)} />
              </span>
              <span className="col-span-2 font-mono text-mono md:col-span-1 md:text-right">
                {money(row.totalMinor)} <span className="md:hidden">MAD</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}