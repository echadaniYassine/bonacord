import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageFallback, TopBar } from "@/components/app-shell/top-bar";
import { BarList, ChartLegend, LineChart, OTHER_SERIES, SERIES, StackedColumnChart } from "@/components/charts/charts";
import { compactMoney, monthNames } from "@/components/charts/scale";
import { Icon } from "@/components/icon";
import { DICTIONARIES } from "@/i18n";
import { getT } from "@/i18n/server";
import { formatCount, formatDecimal, formatMoney, formatPercent } from "@/lib/format";
import { canViewReports } from "@/server/auth/rbac";
import { getReports } from "@/server/reports/queries";
import { getShellData } from "@/server/shell";

// /reports (director, finance, admin): the SQL reports as charts and tables.
// Server Component: the queries run on the server and the charts are SVG built
// here, so the page needs no JavaScript in the browser. The year and the
// burn-down department are in the URL (?year=2026&department=3), read with
// plain GET forms. Each report has a CSV download (a Route Handler).

const BRAND = { fill: "fill-brand", bg: "bg-brand", stroke: "stroke-brand" };

export default function ReportsPage({ searchParams }) {
  return (
    <Suspense fallback={<PageFallback />}>
      <Reports searchParams={searchParams} />
    </Suspense>
  );
}

async function Reports({ searchParams }) {
  const [{ user }, { locale, t }, query] = await Promise.all([getShellData(), getT(), searchParams]);
  if (!canViewReports(user)) redirect("/");
  const data = await getReports(user, query);
  const labels = DICTIONARIES[locale].reports;
  const ctx = {
    labels,
    t,
    locale,
    months: monthNames(locale),
    longMonths: monthNames(locale, "long"),
    money: (minor) => `${formatMoney(minor, locale)} MAD`,
    axis: (minor) => compactMoney(minor, locale),
    dayCount: (value) => (value == null ? "—" : t("reports.daysValue", { days: formatDecimal(value, locale) })),
    csv: (report, extra = {}) => `/reports/export/${report}?${new URLSearchParams({ year: String(data.year), ...extra })}`,
  };

  return (
    <>
      <TopBar title={labels.title} subtitle={t("reports.subtitle", { year: data.year })} />
      <main className="flex flex-col gap-lg px-lg py-lg lg:px-2xl lg:py-xl">
        <div className="flex flex-col gap-md rounded-lg border border-line bg-surface p-lg sm:flex-row sm:items-end">
          <form method="get" action="/reports" className="flex items-end gap-sm">
            <div className="flex flex-col gap-xs">
              <label htmlFor="r-year" className="text-small font-medium">{labels.year}</label>
              <select id="r-year" name="year" defaultValue={data.year} className="min-h-10 rounded-md border border-line-strong bg-surface px-md py-sm">
                {data.years.map((year) => (
                  <option key={year} value={year}>{year}</option>
                ))}
              </select>
            </div>
            {data.department && <input type="hidden" name="department" value={data.department.id} />}
            <button type="submit" className="min-h-10 rounded-md border border-line-strong bg-surface px-lg py-sm font-medium hover:bg-neutral-soft">
              {labels.show}
            </button>
          </form>
          <p className="flex items-start gap-sm text-small text-muted sm:flex-1 sm:justify-end sm:text-right">
            <Icon name="info" className="mt-px size-4" />
            {labels.committedNote}
          </p>
        </div>

        <Spending data={data} ctx={ctx} />

        <div className="grid items-start gap-lg xl:grid-cols-2">
          <ApprovalTimes data={data} ctx={ctx} />
          <Categories data={data} ctx={ctx} />
        </div>

        <div className="grid items-start gap-lg xl:grid-cols-2">
          <Burndown data={data} ctx={ctx} />
          <Waiting data={data} ctx={ctx} />
        </div>
      </main>
    </>
  );
}

// One report card: title, description, CSV link, content, and the numbers as a table.
function Report({ id, title, description, csvHref, csvLabel, children, table, tableLabel }) {
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-lg rounded-lg border border-line bg-surface p-lg lg:p-xl">
      <div className="flex flex-wrap items-start gap-md">
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 id={id} className="text-subheading font-medium">{title}</h2>
          <p className="text-small text-muted">{description}</p>
        </div>
        <a
          href={csvHref}
          download
          className="flex min-h-9 items-center gap-xs rounded-md border border-line-strong px-md py-xs text-small font-medium hover:bg-neutral-soft"
        >
          <Icon name="download" className="size-3.5" />
          {csvLabel}
        </a>
      </div>
      {children}
      {table && (
        <details className="group">
          <summary className="flex min-h-9 cursor-pointer items-center gap-xs text-small font-medium text-brand">
            <Icon name="chevron" className="size-3.5 group-open:rotate-90" />
            {tableLabel}
          </summary>
          {/* focusable, so keyboard users can scroll a wide table */}
          <div tabIndex={0} role="region" aria-label={`${title} · ${tableLabel}`} className="mt-sm overflow-x-auto">
            {table}
          </div>
        </details>
      )}
    </section>
  );
}

const th = "border-b border-line px-sm py-xs text-left text-label font-medium uppercase text-muted";
const thNum = `${th} text-right`;
const td = "border-b border-line px-sm py-xs";
const tdNum = `${td} text-right font-mono text-mono whitespace-nowrap`;

// 1. Spending by department and month ------------------------------------------
function Spending({ data, ctx }) {
  const { labels, months, longMonths, money, axis } = ctx;
  // Colors follow the department (by creation order), never its rank, so a
  // department keeps its color from one year to the next. Past five, "Other".
  const departments = [...new Map(data.spending.map((r) => [String(r.departmentId), r.department])).entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => Number(a.id) - Number(b.id));
  const valuesOf = (ids) =>
    months.map((_, i) =>
      data.spending.filter((r) => ids.includes(String(r.departmentId)) && r.month === i + 1).reduce((s, r) => s + r.totalMinor, 0),
    );
  const named = departments.slice(0, SERIES.length);
  const others = departments.slice(SERIES.length);
  const series = [
    ...named.map((d, i) => ({ key: d.id, label: d.name, color: SERIES[i], values: valuesOf([d.id]) })),
    ...(others.length ? [{ key: "other", label: labels.spending.other, color: OTHER_SERIES, values: valuesOf(others.map((d) => d.id)) }] : []),
  ];
  const totals = months.map((_, i) => series.reduce((s, x) => s + x.values[i], 0));
  const yearTotal = totals.reduce((a, b) => a + b, 0);

  const table = (
    <table className="w-full min-w-max border-collapse">
      <caption className="sr-only">{labels.spending.title}</caption>
      <thead>
        <tr>
          <th scope="col" className={th}>{labels.spending.department}</th>
          {months.map((m, i) => (
            <th key={m} scope="col" className={thNum}><abbr title={longMonths[i]} className="no-underline">{m}</abbr></th>
          ))}
          <th scope="col" className={thNum}>{labels.spending.total}</th>
        </tr>
      </thead>
      <tbody>
        {departments.map((d) => {
          const values = valuesOf([d.id]);
          return (
            <tr key={d.id}>
              <th scope="row" className={`${td} text-left font-normal`}>{d.name}</th>
              {values.map((v, i) => (
                <td key={months[i]} className={tdNum}>{v ? axis(v) : "–"}</td>
              ))}
              <td className={`${tdNum} font-medium`}>{money(values.reduce((a, b) => a + b, 0))}</td>
            </tr>
          );
        })}
        <tr>
          <th scope="row" className={`${td} text-left font-medium`}>{labels.spending.total}</th>
          {totals.map((v, i) => (
            <td key={months[i]} className={`${tdNum} font-medium`}>{v ? axis(v) : "–"}</td>
          ))}
          <td className={`${tdNum} font-semibold`}>{money(yearTotal)}</td>
        </tr>
      </tbody>
    </table>
  );

  return (
    <Report
      id="report-spending"
      title={labels.spending.title}
      description={labels.spending.description}
      csvHref={ctx.csv("spending")}
      csvLabel={labels.csv.download}
      table={table}
      tableLabel={labels.showTable}
    >
      <div className="flex flex-wrap items-end justify-between gap-md">
        <div>
          <p className="text-small text-muted">{ctx.t("reports.spending.yearTotal", { year: data.year })}</p>
          <p className="font-mono text-heading font-semibold">{money(yearTotal)}</p>
        </div>
        <ChartLegend items={series.map((s) => ({ key: s.key, label: s.label, color: s.color }))} />
      </div>
      {yearTotal === 0 ? (
        <p className="text-muted">{labels.empty}</p>
      ) : (
        <StackedColumnChart months={months} series={series} formatAxis={axis} formatValue={money} label={labels.spending.chartLabel} />
      )}
    </Report>
  );
}

// 2. Approval time -----------------------------------------------------------------
function ApprovalTimes({ data, ctx }) {
  const { labels, dayCount, locale } = ctx;
  const total = data.times.find((r) => r.kind === "TOTAL");
  const steps = data.times.filter((r) => r.kind !== "TOTAL");
  return (
    <Report
      id="report-times"
      title={labels.times.title}
      description={labels.times.description}
      csvHref={ctx.csv("approval-time")}
      csvLabel={labels.csv.download}
    >
      <div className="grid grid-cols-2 gap-md">
        <div className="flex flex-col gap-xs rounded-md bg-canvas p-md">
          <p className="text-small text-muted">{labels.times.average}</p>
          <p className="text-display font-semibold">{dayCount(total.avgDays)}</p>
        </div>
        <div className="flex flex-col gap-xs rounded-md bg-canvas p-md">
          <p className="text-small text-muted">{labels.times.p90}</p>
          <p className="text-display font-semibold">{dayCount(total.p90Days)}</p>
        </div>
      </div>
      <p className="text-small text-muted">{ctx.t.plural("reports.times.basedOn", total.n)}</p>
      <div tabIndex={0} role="region" aria-label={labels.times.tableCaption} className="overflow-x-auto">
        <table className="w-full border-collapse">
          <caption className="sr-only">{labels.times.tableCaption}</caption>
          <thead>
            <tr>
              <th scope="col" className={th}>{labels.times.step}</th>
              <th scope="col" className={thNum}>{labels.times.decisions}</th>
              <th scope="col" className={thNum}>{labels.times.avgShort}</th>
              <th scope="col" className={`${thNum} max-sm:hidden`}>{labels.times.medianShort}</th>
              <th scope="col" className={thNum}>{labels.times.p90Short}</th>
            </tr>
          </thead>
          <tbody>
            {steps.map((r) => (
              <tr key={r.kind}>
                <th scope="row" className={`${td} text-left font-normal`}>{labels.times.kinds[r.kind]}</th>
                <td className={tdNum}>{formatCount(r.n, locale)}</td>
                <td className={tdNum}>{dayCount(r.avgDays)}</td>
                <td className={`${tdNum} max-sm:hidden`}>{dayCount(r.medianDays)}</td>
                <td className={tdNum}>{dayCount(r.p90Days)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Report>
  );
}

// 3. Top categories ---------------------------------------------------------------
function Categories({ data, ctx }) {
  const { labels, money, t, locale } = ctx;
  const categories = DICTIONARIES[locale].categories;
  return (
    <Report
      id="report-categories"
      title={labels.categories.title}
      description={labels.categories.description}
      csvHref={ctx.csv("categories")}
      csvLabel={labels.csv.download}
    >
      <BarList
        color={BRAND}
        rows={data.categories.map((r) => ({
          key: r.category,
          label: categories[r.category],
          value: r.totalMinor,
          valueLabel: money(r.totalMinor),
          note: t("reports.categories.note", {
            share: formatPercent(r.sharePercent, locale),
            requests: t.plural("reports.categories.requests", r.requests),
          }),
        }))}
      />
    </Report>
  );
}

// 4. Budget burn-down --------------------------------------------------------------
function Burndown({ data, ctx }) {
  const { labels, months, money, axis, t } = ctx;
  const b = data.burndown;
  const last = [...b.months].reverse().find((m) => m.remainingMinor != null);
  const scopeName = data.department?.name ?? labels.burndown.allDepartments;
  const lines = [
    { key: "pace", label: labels.burndown.evenPace, color: OTHER_SERIES, dashed: true, values: b.months.map((m) => m.evenPaceMinor) },
    { key: "left", label: labels.burndown.left, color: BRAND, markers: true, values: b.months.map((m) => m.remainingMinor) },
  ];

  const table = (
    <table className="w-full min-w-max border-collapse">
      <caption className="sr-only">{t("reports.burndown.tableCaption", { scope: scopeName })}</caption>
      <thead>
        <tr>
          <th scope="col" className={th}>{labels.burndown.month}</th>
          <th scope="col" className={thNum}>{labels.burndown.committed}</th>
          <th scope="col" className={thNum}>{labels.burndown.left}</th>
          <th scope="col" className={thNum}>{labels.burndown.evenPace}</th>
        </tr>
      </thead>
      <tbody>
        {b.months.map((m) => (
          <tr key={m.month}>
            <th scope="row" className={`${td} text-left font-normal`}>{ctx.longMonths[m.month - 1]}</th>
            <td className={tdNum}>{money(m.spentMinor)}</td>
            <td className={tdNum}>{m.remainingMinor == null ? "–" : money(m.remainingMinor)}</td>
            <td className={tdNum}>{money(m.evenPaceMinor)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <Report
      id="report-burndown"
      title={labels.burndown.title}
      description={labels.burndown.description}
      csvHref={ctx.csv("burndown", data.department ? { department: data.department.id } : {})}
      csvLabel={labels.csv.download}
      table={b.hasBudget ? table : null}
      tableLabel={labels.showTable}
    >
      <form method="get" action="/reports" className="flex items-end gap-sm">
        <input type="hidden" name="year" value={data.year} />
        <div className="flex min-w-0 flex-1 flex-col gap-xs sm:flex-none">
          <label htmlFor="r-department" className="text-small font-medium">{labels.burndown.department}</label>
          <select
            id="r-department"
            name="department"
            defaultValue={data.department?.id ?? ""}
            className="min-h-10 w-full min-w-0 rounded-md border border-line-strong bg-surface px-md py-sm sm:w-60"
          >
            <option value="">{labels.burndown.allDepartments}</option>
            {data.departments.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
        </div>
        <button type="submit" className="min-h-10 rounded-md border border-line-strong bg-surface px-lg py-sm font-medium hover:bg-neutral-soft">
          {labels.show}
        </button>
      </form>

      {!b.hasBudget ? (
        <p className="text-muted">{t("reports.burndown.noBudget", { scope: scopeName, year: data.year })}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-md">
            <div>
              <p className="text-small text-muted">
                {last
                  ? t("reports.burndown.leftAt", { month: ctx.longMonths[last.month - 1] })
                  : t("reports.burndown.budgetOf", { year: data.year })}
              </p>
              <p className="font-mono text-heading font-semibold">{money(last ? last.remainingMinor : b.budgetMinor)}</p>
              <p className="text-small text-muted">
                {t("reports.burndown.ofBudget", {
                  budget: money(b.budgetMinor),
                  percent: formatPercent(b.budgetMinor ? Math.round(((last?.remainingMinor ?? b.budgetMinor) / b.budgetMinor) * 100) : 0, ctx.locale),
                })}
              </p>
            </div>
            <ChartLegend items={lines.map((l) => ({ key: l.key, label: l.label, color: l.color, dashed: l.dashed }))} />
          </div>
          <LineChart
            months={months}
            lines={lines}
            formatAxis={axis}
            formatValue={money}
            label={t("reports.burndown.chartLabel", { scope: scopeName })}
          />
        </>
      )}
    </Report>
  );
}

// 5. Waiting longest per approver ------------------------------------------------------
function Waiting({ data, ctx }) {
  const { labels, money, dayCount, t } = ctx;
  return (
    <Report
      id="report-waiting"
      title={labels.waiting.title}
      description={labels.waiting.description}
      csvHref={`/reports/export/waiting`}
      csvLabel={labels.csv.download}
    >
      {data.waiting.length === 0 ? (
        <p className="text-muted">{labels.waiting.empty}</p>
      ) : (
        <ol className="flex flex-col">
          {data.waiting.map((r) => (
            <li key={r.number} className="flex flex-col gap-xs border-b border-line py-md first:pt-0 last:border-b-0 last:pb-0 sm:flex-row sm:items-center sm:gap-lg">
              <div className="flex min-w-0 flex-1 flex-col">
                <p className="font-medium">
                  {r.kind === "FINANCE" ? labels.waiting.financeQueue : r.approver}
                  <span className="font-normal text-muted"> · {t.plural("reports.waiting.count", r.waiting)}</span>
                </p>
                <p className="min-w-0 truncate text-small text-muted">
                  {t("reports.waiting.oldest")}{" "}
                  <Link href={`/requests/${r.number}`} className="font-mono text-brand hover:underline">{r.number}</Link>
                  {" · "}{r.title} · {money(r.totalMinor)}
                </p>
              </div>
              <p className={`flex items-center gap-xs text-small sm:justify-end ${r.waitingDays >= 3 ? "text-warning" : "text-muted"}`}>
                <Icon name="clock" className="size-3.5" />
                {t("reports.waiting.for", { days: dayCount(r.waitingDays) })}
              </p>
            </li>
          ))}
        </ol>
      )}
    </Report>
  );
}