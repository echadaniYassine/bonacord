import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageFallback, TopBar } from "@/components/app-shell/top-bar";
import { Avatar } from "@/components/avatar";
import { Icon } from "@/components/icon";
import { DICTIONARIES } from "@/i18n";
import { getT } from "@/i18n/server";
import { formatDateTime, formatMoney } from "@/lib/format";
import { canViewAuditLog } from "@/server/auth/rbac";
import { AUDIT_ACTIONS, FILTER_KEYS, getAuditLog } from "@/server/audit/queries";
import { getShellData } from "@/server/shell";

// /audit (admin only): who did what, and when. One entry per action, newest
// first; open an entry to see each row it changed, field by field.
// Filters and paging are in the URL (?actor=3&before=…), read with a GET form
// and plain links, so a view can be reloaded or shared. Server Component only.

export default function AuditPage({ searchParams }) {
  return (
    <Suspense fallback={<PageFallback />}>
      <Audit searchParams={searchParams} />
    </Suspense>
  );
}

async function Audit({ searchParams }) {
  const [{ user }, { locale, t }, query] = await Promise.all([getShellData(), getT(), searchParams]);
  if (!canViewAuditLog(user)) redirect("/");
  const log = await getAuditLog(user, query);
  const labels = DICTIONARIES[locale].audit;
  const active = FILTER_KEYS.filter((key) => log.filters[key] != null).length;
  // Paging links keep the filters and replace the cursor.
  const pageHref = (cursorKey, value) => {
    const params = new URLSearchParams();
    for (const key of FILTER_KEYS) if (log.filters[key]) params.set(key, log.filters[key]);
    params.set(cursorKey, value);
    return `/audit?${params}`;
  };

  return (
    <>
      <TopBar title={labels.title} subtitle={labels.subtitle} />
      <main className="flex flex-col gap-lg px-lg py-lg lg:px-2xl lg:py-xl">
        <Filters filters={log.filters} actors={log.actors} active={active} labels={labels} />
        {log.invalid.length > 0 && (
          <p role="alert" className="flex items-center gap-sm rounded-md bg-warning-soft p-md text-small text-warning">
            <Icon name="alert" />
            {labels.filters.invalid}
          </p>
        )}

        <section aria-label={labels.listLabel} className="overflow-hidden rounded-lg border border-line bg-surface">
          {log.entries.length === 0 ? (
            <p className="px-xl py-lg text-muted">{active > 0 ? labels.emptyFiltered : labels.empty}</p>
          ) : (
            <ol>
              {log.entries.map((entry) => (
                <Entry key={entry.key} entry={entry} labels={labels} locale={locale} t={t} />
              ))}
            </ol>
          )}
        </section>

        {(log.newerCursor || log.olderCursor) && (
          <nav aria-label={labels.paging} className="flex items-center justify-between gap-md">
            {log.newerCursor ? (
              <Link href={pageHref("after", log.newerCursor)} className="flex min-h-10 items-center gap-xs rounded-md border border-line-strong bg-surface px-lg py-sm font-medium hover:bg-neutral-soft">
                <Icon name="chevron" className="size-3.5 rotate-180" />
                {labels.newer}
              </Link>
            ) : (
              <span />
            )}
            {log.olderCursor && (
              <Link href={pageHref("before", log.olderCursor)} className="flex min-h-10 items-center gap-xs rounded-md border border-line-strong bg-surface px-lg py-sm font-medium hover:bg-neutral-soft">
                {labels.older}
                <Icon name="chevron" className="size-3.5" />
              </Link>
            )}
          </nav>
        )}
      </main>
    </>
  );
}

function Filters({ filters, actors, active, labels }) {
  const field = "flex min-w-0 flex-col gap-xs";
  const input = "w-full min-w-0 rounded-md border border-line-strong bg-surface px-md py-sm";
  const l = labels.filters;
  return (
    <details open={active > 0 || undefined} className="rounded-lg border border-line bg-surface">
      <summary className="flex min-h-11 cursor-pointer items-center gap-sm px-lg py-sm font-medium">
        <Icon name="search" />
        {l.title}
        {active > 0 && <span className="rounded-full bg-brand px-1.75 text-label text-brand-ink">{active}</span>}
      </summary>
      <form method="get" action="/audit" className="grid gap-lg border-t border-line p-lg sm:grid-cols-2 xl:grid-cols-5">
        <div className={field}>
          <label htmlFor="a-actor" className="text-small font-medium">{l.actor}</label>
          <select id="a-actor" name="actor" defaultValue={filters.actor ?? ""} className={input}>
            <option value="">{l.anyone}</option>
            {actors.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        </div>
        <div className={field}>
          <label htmlFor="a-action" className="text-small font-medium">{l.action}</label>
          <select id="a-action" name="action" defaultValue={filters.action ?? ""} className={input}>
            <option value="">{l.anyAction}</option>
            {AUDIT_ACTIONS.map((a) => (
              <option key={a} value={a}>{labels.actionNames[actionKey(a)]}</option>
            ))}
          </select>
        </div>
        <div className={field}>
          <label htmlFor="a-request" className="text-small font-medium">{l.request}</label>
          <input id="a-request" name="request" defaultValue={filters.request ?? ""} placeholder="DA-2026-0054" className={`${input} font-mono text-mono`} />
        </div>
        <div className={field}>
          <label htmlFor="a-from" className="text-small font-medium">{l.from}</label>
          <input id="a-from" name="from" type="date" defaultValue={filters.from ?? ""} className={input} />
        </div>
        <div className={field}>
          <label htmlFor="a-to" className="text-small font-medium">{l.to}</label>
          <input id="a-to" name="to" type="date" defaultValue={filters.to ?? ""} className={input} />
        </div>
        <div className="flex flex-col-reverse gap-md sm:col-span-2 sm:flex-row sm:justify-end xl:col-span-5">
          {active > 0 && (
            <Link href="/audit" className="rounded-md px-lg py-sm text-center font-medium text-brand hover:bg-brand-soft">
              {l.clear}
            </Link>
          )}
          <button type="submit" className="min-h-10 rounded-md bg-brand px-lg py-sm font-medium text-brand-ink hover:bg-brand/90">
            {l.apply}
          </button>
        </div>
      </form>
    </details>
  );
}

// Dictionary keys cannot contain dots ("request.submit" -> "request_submit").
const actionKey = (action) => action.replace(".", "_");

// One action: who, what, when; opens to the list of changed rows.
function Entry({ entry, labels, locale, t }) {
  const actor = entry.actorName ?? labels.system;
  const verb = labels.actions[actionKey(entry.action)] ?? labels.actions.other;
  const numbers = entry.requestNumbers;
  return (
    <li className="border-b border-line last:border-b-0">
      <details className="group">
        <summary className="flex cursor-pointer items-start gap-md px-lg py-md hover:bg-canvas lg:px-xl">
          <Icon name="chevron" className="mt-1 size-3.5 text-muted group-open:rotate-90" />
          <Avatar name={actor} />
          <div className="flex min-w-0 flex-1 flex-col gap-xs">
            <p>
              <span className="font-medium">{actor}</span> {verb}{" "}
              {numbers.slice(0, 3).map((n, i) => (
                <span key={n}>
                  {i > 0 && ", "}
                  <span className="whitespace-nowrap font-mono text-mono">{n}</span>
                </span>
              ))}
              {numbers.length > 3 && <span className="text-muted"> {t("audit.moreRequests", { count: numbers.length - 3 })}</span>}
            </p>
            <p className="flex flex-wrap items-center gap-x-md gap-y-xs text-small text-muted">
              <time dateTime={new Date(entry.at).toISOString()}>{formatDateTime(entry.at, locale)}</time>
              <span>{t.plural("audit.changes", entry.changes)}</span>
              <span className="font-mono text-label">{entry.action}</span>
            </p>
          </div>
        </summary>
        <div className="flex flex-col gap-sm border-t border-line bg-canvas px-lg py-md lg:pl-21">
          {numbers.length === 1 && (
            <Link href={`/requests/${numbers[0]}`} className="flex items-center gap-xs self-start text-small font-medium text-brand hover:underline">
              {t("audit.openRequest", { number: numbers[0] })}
              <Icon name="chevron" className="size-3.5" />
            </Link>
          )}
          <ul className="flex flex-col gap-sm">
            {entry.rows.map((row, i) => (
              <Change key={`${row.entity}-${row.entityId}-${i}`} row={row} labels={labels} locale={locale} />
            ))}
          </ul>
          {entry.hiddenChanges > 0 && (
            <p className="text-small text-muted">{t.plural("audit.hiddenChanges", entry.hiddenChanges)}</p>
          )}
        </div>
      </details>
    </li>
  );
}

const OP_STYLE = {
  INSERT: "bg-success-soft text-success",
  UPDATE: "bg-brand-soft text-brand",
  DELETE: "bg-danger-soft text-danger",
};

function Change({ row, labels, locale }) {
  const value = (name, v) => {
    if (v === null || v === undefined || v === "") return "—";
    if (name.endsWith("_minor") && typeof v === "number") return `${formatMoney(v, locale)} MAD`;
    if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v)) return formatDateTime(v, locale);
    if (typeof v === "object") return JSON.stringify(v);
    return String(v);
  };
  return (
    <li className="flex flex-col gap-xs rounded-md border border-line bg-surface p-md">
      <p className="flex flex-wrap items-center gap-sm text-small">
        <span className={`rounded-sm px-1.5 text-label font-medium ${OP_STYLE[row.op]}`}>{labels.ops[row.op]}</span>
        <span className="font-medium">{labels.entities[row.entity] ?? row.entity}</span>
        <span className="font-mono text-label text-muted">#{row.entityId}</span>
      </p>
      {row.fields.length > 0 && (
        <dl className="grid gap-x-md text-small sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)] sm:gap-y-xs">
          {row.fields.map((f) => (
            <div key={f.name} className="contents">
              <dt className="truncate font-mono text-label leading-4.5 text-muted">{f.name}</dt>
              <dd className="mb-xs min-w-0 break-words sm:mb-0">
                {row.op === "UPDATE" ? (
                  <>
                    <del className="text-muted">{value(f.name, f.before)}</del>
                    <span aria-hidden="true" className="text-muted"> → </span>
                    <span className="sr-only"> {labels.becomes} </span>
                    <ins className="no-underline">{value(f.name, f.after)}</ins>
                  </>
                ) : (
                  value(f.name, row.op === "INSERT" ? f.after : f.before)
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </li>
  );
}