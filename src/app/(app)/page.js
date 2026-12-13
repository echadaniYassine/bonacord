import Link from "next/link";
import { Suspense } from "react";
import { BudgetBar } from "@/components/budget-bar";
import { Icon } from "@/components/icon";
import { StatusBadge } from "@/components/status-badge";
import { PageFallback, TopBar } from "@/components/app-shell/top-bar";
import { getT } from "@/i18n/server";
import { daysBetween, formatDecimal, formatMoney, formatPercent, formatRelative } from "@/lib/format";
import { canCreateRequest } from "@/server/auth/rbac";
import { getDashboard } from "@/server/requests/queries";
import { getShellData } from "@/server/shell";

// Dashboard: one page for every role. The data layer loads only what the role
// may see (getDashboard), and this page picks which cards to show.
export default function DashboardPage() {
  return (
    <Suspense fallback={<PageFallback />}>
      <Dashboard />
    </Suspense>
  );
}

async function Dashboard() {
  const [{ user }, { locale, t }] = await Promise.all([getShellData(), getT()]);
  const data = await getDashboard(user);
  const now = new Date();
  const money = (minor) => formatMoney(minor, locale);
  const year = data.budget?.fiscalYear ?? now.getUTCFullYear();
  // Org-wide roles see numbers for every department, whatever their own department.
  const orgWide = ["DIRECTOR", "FINANCE", "ADMIN"].includes(user.role);
  const scope = orgWide || !user.departmentName ? t("common.organization") : user.departmentName;

  return (
    <>
      <TopBar
        title={t("dashboard.title")}
        subtitle={`${scope} · ${t("common.fiscalYear", { year })}`}
        actions={
          canCreateRequest(user) && (
            <Link
              href="/requests/new"
              className="hidden min-h-10 items-center gap-sm rounded-md bg-brand px-lg py-sm font-medium text-brand-ink hover:bg-brand/90 sm:flex"
            >
              <Icon name="plus" />
              {t("nav.newRequest")}
            </Link>
          )
        }
      />
      <main className="flex flex-col gap-xl px-lg py-lg lg:px-2xl lg:py-xl">
        <section className="grid grid-cols-2 gap-md lg:grid-cols-4 lg:gap-lg">
          {kpisFor(user, data, { t, locale, now, money }).map(({ key, ...kpi }) => (
            <Kpi key={key} {...kpi} />
          ))}
        </section>

        <div className="grid items-start gap-lg xl:grid-cols-[minmax(0,1fr)_360px]">
          {data.awaiting ? (
            <ToApprove awaiting={data.awaiting} t={t} money={money} now={now} />
          ) : (
            <RecentRequests rows={data.recent} mine={user.role === "EMPLOYEE"} t={t} money={money} />
          )}

          <div className="flex flex-col gap-lg">
            {data.budget && <BudgetCard budget={data.budget} t={t} money={money} />}
            {data.myCounts && <ByStatusCard counts={data.myCounts} t={t} />}
            <ActivityCard events={data.activity} t={t} locale={locale} now={now} />
          </div>
        </div>
      </main>
    </>
  );
}

// The four key numbers, chosen by role.
function kpisFor(user, data, { t, locale, now, money }) {
  const { awaiting, stats, budget, myCounts, myOpen, org } = data;
  const count = (status) => myCounts?.[status] ?? 0;

  const cards = {
    awaiting: {
      icon: "inbox",
      label: t("dashboard.kpi.awaiting"),
      value: String(awaiting?.total ?? 0),
      note: awaiting?.oldestSince
        ? t.plural("dashboard.kpi.oldest", daysBetween(awaiting.oldestSince, now))
        : t("dashboard.kpi.nothingWaiting"),
    },
    avgTime: {
      icon: "clock",
      label: t("dashboard.kpi.avgTime"),
      value: stats ? t("common.daysShort", { count: formatDecimal(stats.mean, locale) }) : "—",
      note: stats
        ? t("dashboard.kpi.avgNote", { median: formatDecimal(stats.median, locale) })
        : t("dashboard.kpi.avgEmpty"),
    },
    budget: {
      icon: "wallet",
      label: budget?.departmentName
        ? t("dashboard.kpi.budgetUsed", { name: budget.departmentName })
        : t("dashboard.kpi.orgBudgetUsed"),
      value: budget ? formatPercent(budget.usedPercent, locale) : "—",
      note: budget
        ? t("dashboard.kpi.budgetNote", { committed: money(budget.committedMinor), total: money(budget.amountMinor) })
        : t("dashboard.kpi.noBudget", { year: now.getUTCFullYear() }),
      bar: budget,
    },
    myOpen: {
      icon: "list",
      label: t("dashboard.kpi.myOpen"),
      value: String(myOpen),
      note: t("dashboard.kpi.myOpenNote", {
        drafts: count("DRAFT"),
        inApproval: count("SUBMITTED") + count("MANAGER_APPROVED"),
      }),
    },
    returned: {
      icon: "back",
      label: t("dashboard.kpi.returned"),
      value: String(count("RETURNED")),
      note: t("dashboard.kpi.returnedNote"),
    },
    approved: {
      icon: "check",
      label: t("dashboard.kpi.approvedYear"),
      value: String(count("FINANCE_APPROVED") + count("ORDERED")),
      note: t("dashboard.kpi.approvedNote"),
    },
    inApproval: {
      icon: "inbox",
      label: t("dashboard.kpi.inApproval"),
      value: String(org?.inApproval ?? 0),
      note: t("dashboard.kpi.inApprovalNote"),
    },
    readyToOrder: {
      icon: "box",
      label: t("dashboard.kpi.readyToOrder"),
      value: String(org?.readyToOrder ?? 0),
      note: t("dashboard.kpi.readyToOrderNote"),
    },
    activeUsers: {
      icon: "user",
      label: t("dashboard.kpi.activeUsers"),
      value: String(org?.activeUsers ?? 0),
      note: t("dashboard.kpi.activeUsersNote"),
    },
  };

  const byRole = {
    EMPLOYEE: ["myOpen", "returned", "approved", "avgTime"],
    MANAGER: ["awaiting", "avgTime", "budget", "myOpen"],
    DIRECTOR: ["awaiting", "avgTime", "budget", "inApproval"],
    FINANCE: ["awaiting", "readyToOrder", "budget", "avgTime"],
    ADMIN: ["inApproval", "avgTime", "budget", "activeUsers"],
  };
  return (byRole[user.role] ?? []).map((key) => ({ key, ...cards[key] }));
}

function Kpi({ icon, label, value, note, bar }) {
  return (
    <div className="flex flex-col gap-sm rounded-lg border border-line bg-surface px-lg py-md lg:px-xl lg:py-lg">
      <div className="flex items-start justify-between gap-sm text-small text-muted">
        <span>{label}</span>
        <Icon name={icon} className="mt-0.5 size-4" />
      </div>
      <p className="text-heading font-semibold lg:text-display">{value}</p>
      {bar && <BudgetBar amountMinor={bar.amountMinor} committedMinor={bar.committedMinor} />}
      <p className="text-small text-muted">{note}</p>
    </div>
  );
}

function Card({ title, subtitle, action, children, flush = false }) {
  return (
    <section className={`flex flex-col rounded-lg border border-line bg-surface ${flush ? "pt-lg" : "gap-md px-xl py-lg"}`}>
      <div className={`flex items-start gap-md ${flush ? "px-xl pb-md" : ""}`}>
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="text-subheading font-medium">{title}</h2>
          {subtitle && <p className="text-small text-muted">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

const TH = "px-md py-sm text-left text-label font-medium uppercase text-muted first:pl-xl last:pr-xl";
const TD = "px-md py-sm align-middle first:pl-xl last:pr-xl";

function ToApprove({ awaiting, t, money, now }) {
  return (
    <Card
      title={t("dashboard.toApprove.title")}
      subtitle={t("dashboard.toApprove.subtitle")}
      action={
        awaiting.total > 0 && (
          <Link href="/approvals" className="flex items-center gap-sm rounded-md px-sm py-xs font-medium text-brand hover:bg-brand-soft">
            {t("dashboard.toApprove.viewAll", { count: awaiting.total })}
            <Icon name="chevron" />
          </Link>
        )
      }
      flush
    >
      {awaiting.rows.length === 0 ? (
        <p className="border-t border-line px-xl py-lg text-muted">{t("dashboard.toApprove.empty")}</p>
      ) : (
        <>
          {/* Desktop and tablet: a real table, so screen readers announce columns. */}
          <table className="hidden w-full border-collapse md:table">
            <thead className="bg-canvas">
              <tr className="border-t border-line">
                <th scope="col" className={`${TH} w-32`}>{t("common.number")}</th>
                <th scope="col" className={TH}>{t("common.request")}</th>
                <th scope="col" className={`${TH} w-36 text-right`}>{t("common.amountMad")}</th>
                <th scope="col" className={`${TH} w-20`}>{t("common.waiting")}</th>
                <th scope="col" className={`${TH} w-32`}><span className="sr-only">{t("common.actions")}</span></th>
              </tr>
            </thead>
            <tbody>
              {awaiting.rows.map((row) => (
                <tr key={row.number} className="border-t border-line hover:bg-canvas">
                  <td className={`${TD} font-mono text-mono whitespace-nowrap`}>{row.number}</td>
                  <td className={TD}>
                    <span className="block">{row.title}</span>
                    <span className="block text-small text-muted">{row.requesterName}</span>
                  </td>
                  <td className={`${TD} text-right font-mono text-mono`}>{money(row.totalMinor)}</td>
                  <td className={TD}>{t("common.daysShort", { count: daysBetween(row.waitingSince, now) })}</td>
                  <td className={TD}>
                    <ReviewLink number={row.number} label={t("common.review")} title={row.title} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Phones: one card per request, as in the mobile design. */}
          <ul className="flex flex-col gap-md border-t border-line p-md md:hidden">
            {awaiting.rows.map((row) => (
              <li key={row.number} className="flex flex-col gap-sm rounded-lg border border-line p-lg">
                <div className="flex items-center justify-between gap-sm">
                  <span className="font-mono text-mono text-muted">{row.number}</span>
                  <StatusBadge status={row.status} label={t(`status.${row.status}`)} />
                </div>
                <p className="text-subheading font-medium">{row.title}</p>
                <p className="text-small text-muted">
                  {row.requesterName} · {t("common.waiting").toLowerCase()} {t("common.daysShort", { count: daysBetween(row.waitingSince, now) })}
                </p>
                <p className="font-mono text-mono font-medium">{money(row.totalMinor)} {t("common.mad")}</p>
                <ReviewLink number={row.number} label={t("common.review")} title={row.title} wide />
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

function ReviewLink({ number, label, title, wide = false }) {
  return (
    <Link
      href={`/requests/${number}`}
      aria-label={`${label}: ${title}`}
      className={`inline-flex min-h-10 items-center justify-center gap-sm rounded-md border border-line-strong bg-surface px-lg py-sm font-medium hover:bg-neutral-soft ${wide ? "w-full" : ""}`}
    >
      {label}
      <Icon name="chevron" />
    </Link>
  );
}

function RecentRequests({ rows, mine, t, money }) {
  return (
    <Card
      title={t("dashboard.recent.title")}
      subtitle={mine ? t("dashboard.recent.mineSubtitle") : t("dashboard.recent.orgSubtitle")}
      action={
        mine && (
          <Link href="/requests" className="flex items-center gap-sm rounded-md px-sm py-xs font-medium text-brand hover:bg-brand-soft">
            {t("dashboard.recent.viewAll")}
            <Icon name="chevron" />
          </Link>
        )
      }
      flush
    >
      {rows.length === 0 ? (
        <p className="border-t border-line px-xl py-lg text-muted">{t("dashboard.recent.empty")}</p>
      ) : (
        <ul>
          {rows.map((row) => (
            <li key={row.number} className="flex flex-wrap items-center gap-x-md gap-y-xs border-t border-line px-xl py-md">
              {/* Phones: number and status, then the full title, then the amount. */}
              <span className="order-1 w-28 font-mono text-mono text-muted sm:order-none">{row.number}</span>
              <span className="order-2 ml-auto sm:order-last sm:ml-0">
                <StatusBadge status={row.status} label={t(`status.${row.status}`)} />
              </span>
              <span className="order-3 flex min-w-0 basis-full flex-col sm:order-none sm:basis-0 sm:flex-1">
                <Link
                  href={mine && ["DRAFT", "RETURNED"].includes(row.status) ? `/requests/${row.number}/edit` : `/requests/${row.number}`}
                  className="truncate hover:underline"
                >{row.title}</Link>
                {!mine && <span className="truncate text-small text-muted">{row.requesterName}</span>}
              </span>
              <span className="order-4 font-mono text-mono sm:order-none">{money(row.totalMinor)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function BudgetCard({ budget, t, money }) {
  const rows = [
    [t("dashboard.budget.total"), budget.amountMinor, ""],
    [t("dashboard.budget.committed"), budget.committedMinor, ""],
    [t("dashboard.budget.available"), budget.availableMinor, "font-medium"],
  ];
  return (
    <Card
      title={
        budget.departmentName
          ? t("dashboard.budget.title", { name: budget.departmentName, year: budget.fiscalYear })
          : t("dashboard.budget.orgTitle", { year: budget.fiscalYear })
      }
    >
      <BudgetBar
        amountMinor={budget.amountMinor}
        committedMinor={budget.committedMinor}
        height="h-2.5"
        label={t("dashboard.kpi.budgetNote", { committed: money(budget.committedMinor), total: money(budget.amountMinor) })}
      />
      <dl className="flex flex-col gap-xs">
        {rows.map(([label, minor, weight]) => (
          <div key={label} className="flex items-center justify-between gap-md">
            <dt className="text-small text-muted">{label}</dt>
            <dd className={`font-mono text-mono ${weight}`}>{money(minor)} MAD</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

const STATUS_ORDER = ["DRAFT", "SUBMITTED", "MANAGER_APPROVED", "RETURNED", "FINANCE_APPROVED", "ORDERED", "REJECTED", "CANCELLED"];

function ByStatusCard({ counts, t }) {
  const present = STATUS_ORDER.filter((status) => counts[status] > 0);
  return (
    <Card title={t("dashboard.byStatus.title")}>
      {present.length === 0 ? (
        <p className="text-muted">{t("dashboard.byStatus.empty")}</p>
      ) : (
        <ul className="flex flex-col gap-sm">
          {present.map((status) => (
            <li key={status} className="flex items-center justify-between gap-md">
              <StatusBadge status={status} label={t(`status.${status}`)} />
              <span className="font-mono text-mono font-medium">{counts[status]}</span>
            </li>
          ))}
        </ul>
      )}
      <Link href="/requests" className="flex items-center gap-sm self-start font-medium text-brand hover:underline">
        {t("nav.myRequests")}
        <Icon name="chevron" />
      </Link>
    </Card>
  );
}

const EVENT_ICON = { SUBMITTED: "filePlus", APPROVED: "check", REJECTED: "x", RETURNED: "back", ORDERED: "box" };

function ActivityCard({ events, t, locale, now }) {
  return (
    <Card title={t("dashboard.activity.title")}>
      {events.length === 0 ? (
        <p className="text-muted">{t("dashboard.activity.empty")}</p>
      ) : (
        <ul className="flex flex-col gap-md">
          {events.map((event) => (
            <li key={`${event.event}-${event.number}-${event.at}`} className="flex items-start gap-sm">
              <Icon name={EVENT_ICON[event.event] ?? "info"} className="mt-0.5 size-4 text-muted" />
              <div className="flex min-w-0 flex-col">
                <span className="text-small">
                  {t(`dashboard.activity.${event.event}`, { actor: event.actor, number: event.number })}
                </span>
                <time dateTime={new Date(event.at).toISOString()} className="text-small text-muted">
                  {formatRelative(event.at, now, locale)}
                </time>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}