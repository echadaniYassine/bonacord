import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageFallback, TopBar } from "@/components/app-shell/top-bar";
import { BudgetBar } from "@/components/budget-bar";
import { Icon } from "@/components/icon";
import { StatusBadge } from "@/components/status-badge";
import { DICTIONARIES } from "@/i18n";
import { getT } from "@/i18n/server";
import { daysBetween, formatCount, formatDate, formatMoney } from "@/lib/format";
import { canActAsRequester } from "@/server/auth/rbac";
import { getRequestDetail } from "@/server/requests/queries";
import { getShellData } from "@/server/shell";
import { canDecideStep, currentStep } from "@/server/workflow/machine";
import { CancelForm, DecisionForm, OrderForm } from "./decision-form";

// /requests/DA-2026-0063: one request, with its approval timeline and, for the
// person whose turn it is, the decision buttons. Server Component: the data is
// read on the server (only if this user may see the request) and the page is
// streamed inside a Suspense boundary, because it reads the session cookie.

const DONE = ["SUBMIT", "APPROVE", "RETURN", "REJECT", "CANCEL", "ORDER"];
const EDITABLE = ["DRAFT", "RETURNED"];
const CANCELLABLE = ["DRAFT", "RETURNED", "SUBMITTED", "MANAGER_APPROVED", "FINANCE_APPROVED"];
const RESERVED = ["FINANCE_APPROVED", "ORDERED"];
const ENDED = ["REJECTED", "CANCELLED"];

export default function RequestPage({ params, searchParams }) {
  return (
    <Suspense fallback={<PageFallback />}>
      <RequestDetail params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function RequestDetail({ params, searchParams }) {
  const [{ number }, query, { user }, { locale, t }] = await Promise.all([params, searchParams, getShellData(), getT()]);
  const request = await getRequestDetail(user, decodeURIComponent(number));
  // No such number, or not visible to this user: the same 404 either way.
  if (!request) notFound();

  const labels = DICTIONARIES[locale].requestDetail;
  const roundSteps = request.steps.filter((s) => s.round === request.round);
  const step = ENDED.includes(request.status) || request.status === "RETURNED" ? null : currentStep(roundSteps);
  const isRequester = canActAsRequester(user, request);
  const canDecide = canDecideStep(user, request, step);
  const canCancel = isRequester && CANCELLABLE.includes(request.status);
  const financeCancel = !isRequester && user.role === "FINANCE" && request.status === "FINANCE_APPROVED";
  // Same rule as decide() for ORDER: finance, not the requester, after the finance approval.
  const canOrder = financeCancel;
  const tab = query.tab === "history" ? "history" : "details";
  const done = DONE.includes(query.done) ? query.done : null;
  const decided = request.steps.filter((s) => s.decidedAt);
  const base = `/requests/${request.number}`;
  const money = (minor) => formatMoney(minor, locale);

  const aside = (
    <aside className="flex flex-col gap-lg">
      {canDecide && (
        <Card title={labels.decision.title}>
          <DecisionForm number={request.number} version={request.version} labels={labels.decision} errors={labels.errors} />
          <p className="flex items-start gap-sm text-small text-muted">
            <Icon name="info" className="mt-px size-4" />
            {labels.decision.rules}
          </p>
        </Card>
      )}

      {canOrder && (
        <Card title={labels.order.title}>
          <OrderForm number={request.number} version={request.version} labels={labels.order} errors={labels.errors} />
        </Card>
      )}

      {request.poNumber && (
        <Card title={labels.order.title}>
          <p className="text-small">
            {t("requestDetail.order.issued", {
              number: request.poNumber,
              date: formatDate(request.poIssuedAt, locale),
              name: request.poIssuedByName,
            })}
          </p>
          <a
            href={`${base}/po`}
            target="_blank"
            rel="noopener"
            className="flex min-h-11 items-center justify-center gap-sm rounded-md border border-line-strong bg-surface px-lg py-sm font-medium hover:bg-neutral-soft"
          >
            <Icon name="box" />
            {labels.order.download}
          </a>
        </Card>
      )}

      {isRequester && (EDITABLE.includes(request.status) || canCancel) && (
        <Card title={labels.requester.title}>
          {step && (
            <p className="text-small text-muted">
              {t("requestDetail.decision.waitingFor", { name: whoFor(step, t) })}
            </p>
          )}
          {EDITABLE.includes(request.status) && (
            <Link
              href={`${base}/edit`}
              className="flex min-h-11 items-center justify-center gap-sm rounded-md bg-brand px-lg py-sm font-medium text-brand-ink hover:bg-brand/90"
            >
              <Icon name="draft" />
              {labels.requester.edit}
            </Link>
          )}
          {canCancel && (
            <CancelForm number={request.number} version={request.version} labels={labels.requester} errors={labels.errors} />
          )}
        </Card>
      )}

      {financeCancel && (
        <Card title={labels.requester.cancel}>
          <CancelForm
            number={request.number}
            version={request.version}
            labels={labels.requester}
            errors={labels.errors}
            reasonRequired
          />
        </Card>
      )}

      {request.budget && !ENDED.includes(request.status) && (
        <BudgetCard request={request} labels={labels.budget} t={t} money={money} />
      )}
    </aside>
  );

  return (
    <>
      <TopBar
        title={request.number}
        subtitle={t("requestDetail.meta", {
          name: request.requesterName,
          department: request.departmentName,
          created: formatDate(request.createdAt, locale),
        })}
      />
      <main className="flex flex-col gap-lg px-lg py-lg lg:px-2xl lg:py-xl">
        <Link href={isRequester ? "/requests" : "/"} className="flex items-center gap-xs self-start text-small font-medium text-brand hover:underline">
          <Icon name="chevron" className="size-3.5 rotate-180" />
          {isRequester ? labels.backToMyRequests : labels.backToDashboard}
        </Link>

        {done && (
          <p role="status" className="flex items-center gap-sm rounded-md bg-success-soft p-md text-small text-success">
            <Icon name="check" />
            {labels.done[done]}
          </p>
        )}

        <header className="flex flex-col gap-md rounded-lg border border-line bg-surface p-lg sm:flex-row sm:items-center lg:p-xl">
          <div className="flex min-w-0 flex-1 flex-col gap-xs">
            <div className="flex flex-wrap items-center gap-sm">
              <span className="font-mono text-mono text-muted">{request.number}</span>
              <StatusBadge status={request.status} label={t(`status.${request.status}`)} />
            </div>
            <h2 className="text-heading font-semibold">{request.title}</h2>
            <p className="flex flex-wrap items-center gap-x-md gap-y-xs text-small text-muted">
              <span className="flex items-center gap-xs">
                <Icon name="box" className="size-3.5" />
                {t(`categories.${request.category}`)}
              </span>
              {request.neededBy && (
                <span className="flex items-center gap-xs">
                  <Icon name="calendar" className="size-3.5" />
                  {t("requestDetail.neededBy", { date: formatDate(request.neededBy, locale) })}
                </span>
              )}
            </p>
          </div>
          <div className="flex flex-col sm:items-end">
            <p className="text-small text-muted">{labels.total}</p>
            <p className="font-mono text-heading font-semibold">{money(request.totalMinor)} MAD</p>
          </div>
        </header>

        <div className="grid items-start gap-lg xl:grid-cols-[minmax(0,1fr)_340px]">
          {/* On phones the actions come first: they are why most people open the page. */}
          <div className="xl:order-last">{aside}</div>

          <div className="flex min-w-0 flex-col gap-lg">
            <nav aria-label={labels.tabsLabel} className="flex gap-xs border-b border-line">
              <TabLink href={base} active={tab === "details"}>{labels.details}</TabLink>
              <TabLink href={`${base}?tab=history`} active={tab === "history"}>
                {t("requestDetail.history", { count: decided.length })}
              </TabLink>
            </nav>

            {tab === "details" ? (
              <>
                <Card title={labels.items}>
                  <ItemsTable items={request.items} total={request.totalMinor} labels={labels} locale={locale} money={money} t={t} />
                </Card>
                <Card title={labels.justification}>
                  <p className="whitespace-pre-line">{request.justification || <span className="text-muted">{labels.noJustification}</span>}</p>
                </Card>
                <Card title={labels.timeline}>
                  {request.round > 1 && (
                    <p className="text-small text-muted">{t("requestDetail.roundNote", { round: request.round })}</p>
                  )}
                  <Timeline request={request} steps={roundSteps} current={step} user={user} labels={labels} locale={locale} t={t} />
                </Card>
              </>
            ) : (
              <History request={request} labels={labels} locale={locale} t={t} />
            )}
          </div>
        </div>
      </main>
    </>
  );
}

function Card({ title, children }) {
  return (
    <section className="flex flex-col gap-md rounded-lg border border-line bg-surface p-lg lg:p-xl">
      <h2 className="text-subheading font-medium">{title}</h2>
      {children}
    </section>
  );
}

function TabLink({ href, active, children }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`-mb-px border-b-2 px-md py-sm font-medium ${
        active ? "border-brand text-brand" : "border-transparent text-muted hover:text-ink"
      }`}
    >
      {children}
    </Link>
  );
}

function ItemsTable({ items, total, labels, locale, money, t }) {
  const form = DICTIONARIES[locale].requestForm;
  return (
    <table className="w-full text-left">
      <thead className="hidden text-label font-medium uppercase text-muted md:table-header-group">
        <tr className="border-b border-line">
          <th scope="col" className="pb-sm font-medium">{form.description}</th>
          <th scope="col" className="w-22.5 pb-sm text-right font-medium">{form.quantity}</th>
          <th scope="col" className="w-37.5 pb-sm text-right font-medium">{form.unitPrice}</th>
          <th scope="col" className="w-35 pb-sm text-right font-medium">{form.lineTotal}</th>
        </tr>
      </thead>
      <tbody>
        {items.map((item) => (
          <tr key={item.position} className="flex flex-wrap border-b border-line py-sm md:table-row">
            <td className="w-full md:w-auto md:py-sm">{item.description}</td>
            <td className="font-mono text-mono text-muted md:py-sm md:text-right md:text-ink">
              <span className="md:hidden">{formatCount(item.quantity, locale)} × {money(item.unitPriceMinor)}</span>
              <span className="hidden md:inline">{formatCount(item.quantity, locale)}</span>
            </td>
            <td className="hidden font-mono text-mono md:table-cell md:py-sm md:text-right">{money(item.unitPriceMinor)}</td>
            <td className="ml-auto font-mono text-mono font-medium md:py-sm md:text-right">{money(item.lineTotalMinor)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="flex md:table-row">
          <th scope="row" colSpan={3} className="flex-1 pt-md font-medium md:text-right">{labels.totalMad}</th>
          <td className="pt-md text-right font-mono text-mono font-semibold">{money(total)}</td>
        </tr>
      </tfoot>
    </table>
  );
}

// Who a step waits for, in words.
function whoFor(step, t, user) {
  if (step.kind === "FINANCE") return step.decidedByName ?? t("requestDetail.financeTeam");
  const name = step.decidedByName ?? step.assigneeName;
  return user && String(user.id) === String(step.assigneeId) ? t("requestDetail.you", { name }) : name;
}

const DOT = {
  done: "bg-success text-brand-ink",
  bad: "bg-danger text-brand-ink",
  back: "bg-warning text-brand-ink",
  now: "bg-warning-soft text-warning ring-2 ring-warning",
  later: "bg-neutral-soft text-muted",
};

function TimelineEntry({ dot, icon, title, who, detail, comment, last }) {
  return (
    <li className="relative flex gap-md pb-lg last:pb-0">
      {!last && <span aria-hidden="true" className="absolute top-7 bottom-0 left-3 w-px bg-line" />}
      <span className={`flex size-6 shrink-0 items-center justify-center rounded-full ${DOT[dot]}`}>
        <Icon name={icon} className="size-3.5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-xs">
        <p className="font-medium">{title}</p>
        <p className="text-small text-muted">
          {who}
          {detail && <> · {detail}</>}
        </p>
        {comment && (
          <blockquote className="rounded-md border-l-2 border-line-strong bg-canvas px-md py-sm text-small">{comment}</blockquote>
        )}
      </div>
    </li>
  );
}

const STEP_LOOK = {
  APPROVED: ["done", "check"],
  REJECTED: ["bad", "x"],
  RETURNED: ["back", "back"],
  SKIPPED: ["later", "slash"],
};

function Timeline({ request, steps, current, user, labels, locale, t }) {
  const showOrder = !ENDED.includes(request.status) && request.status !== "DRAFT";
  const entries = [];

  entries.push(
    request.submittedAt
      ? { key: "submitted", dot: "done", icon: "check", title: labels.steps.SUBMITTED, who: request.requesterName, detail: formatDate(request.submittedAt, locale) }
      : { key: "submitted", dot: "later", icon: "draft", title: labels.steps.SUBMITTED, who: request.requesterName, detail: labels.draftNote },
  );

  let since = request.submittedAt;
  for (const s of steps) {
    const who = whoFor(s, t, user);
    const title = labels.steps[s.kind];
    if (STEP_LOOK[s.status]) {
      const [dot, icon] = STEP_LOOK[s.status];
      const status = labels.stepStatus[s.status];
      const detail = s.decidedAt ? `${status} · ${formatDate(s.decidedAt, locale)}` : status;
      entries.push({ key: s.position, dot, icon, title, who, detail, comment: s.comment });
      if (s.decidedAt) since = s.decidedAt;
    } else if (current && s.position === current.position) {
      const days = daysBetween(since, new Date());
      entries.push({ key: s.position, dot: "now", icon: "clock", title, who, detail: t.plural("requestDetail.waitingDays", days) });
    } else {
      entries.push({ key: s.position, dot: "later", icon: "clock", title, who, detail: labels.stepStatus.LATER });
    }
  }

  if (showOrder) {
    entries.push(
      request.poNumber
        ? { key: "order", dot: "done", icon: "box", title: labels.steps.ORDER, who: t("requestDetail.orderIssued", { number: request.poNumber, date: formatDate(request.poIssuedAt, locale) }) }
        : { key: "order", dot: "later", icon: "box", title: labels.steps.ORDER, who: labels.orderPending },
    );
  }

  return (
    <ol className="flex flex-col">
      {entries.map(({ key, ...entry }, i) => (
        <TimelineEntry key={key} {...entry} last={i === entries.length - 1} />
      ))}
    </ol>
  );
}

function History({ request, labels, locale, t }) {
  const rounds = [...new Set(request.steps.map((s) => s.round))].sort((a, b) => b - a);
  const decided = (round) => request.steps.filter((s) => s.round === round && s.decidedAt);
  if (!request.steps.some((s) => s.decidedAt)) {
    return (
      <Card title={t("requestDetail.history", { count: 0 })}>
        <p className="text-muted">{labels.historyEmpty}</p>
      </Card>
    );
  }
  return (
    <>
      <p className="text-small text-muted">{labels.historyHelp}</p>
      {rounds.map((round) => {
        const steps = decided(round);
        if (steps.length === 0) return null;
        return (
          <Card key={round} title={t("requestDetail.roundTitle", { round })}>
            <ol className="flex flex-col">
              {steps.map((s, i) => {
                const [dot, icon] = STEP_LOOK[s.status] ?? STEP_LOOK.SKIPPED;
                return (
                  <TimelineEntry
                    key={s.position}
                    dot={dot}
                    icon={icon}
                    title={labels.steps[s.kind]}
                    who={s.decidedByName ?? whoFor(s, t)}
                    detail={`${labels.stepStatus[s.status]} · ${formatDate(s.decidedAt, locale)}`}
                    comment={s.comment}
                    last={i === steps.length - 1}
                  />
                );
              })}
            </ol>
          </Card>
        );
      })}
    </>
  );
}

function BudgetCard({ request, labels, t, money }) {
  const { amountMinor, committedMinor } = request.budget;
  const available = amountMinor - committedMinor;
  const reserved = RESERVED.includes(request.status);
  const after = available - request.totalMinor;
  const over = !reserved && after < 0;
  return (
    <Card title={t("requestDetail.budget.title", { department: request.departmentName, year: request.fiscalYear })}>
      <BudgetBar
        amountMinor={amountMinor}
        committedMinor={committedMinor}
        extraMinor={reserved ? 0 : request.totalMinor}
        label={`${labels.committed}: ${money(committedMinor)} / ${money(amountMinor)} MAD`}
      />
      <dl className="flex flex-col gap-sm text-small">
        <div className="flex justify-between gap-md">
          <dt className="text-muted">{labels.committed}</dt>
          <dd className="font-mono">{money(committedMinor)} / {money(amountMinor)}</dd>
        </div>
        <div className="flex justify-between gap-md">
          <dt className="text-muted">{labels.availableNow}</dt>
          <dd className="font-mono">{money(available)}</dd>
        </div>
        {!reserved && (
          <>
            <div className="flex justify-between gap-md">
              <dt className="text-muted">{labels.thisRequest}</dt>
              <dd className="font-mono text-warning">{t("requestDetail.budget.minusRequest", { amount: money(request.totalMinor) })}</dd>
            </div>
            <div className="flex justify-between gap-md border-t border-line pt-sm font-medium">
              <dt>{labels.availableAfter}</dt>
              <dd className={`font-mono ${over ? "text-danger" : ""}`}>{money(after)}</dd>
            </div>
          </>
        )}
      </dl>
      <p className={`flex items-start gap-sm text-small ${over ? "text-danger" : "text-muted"}`}>
        <Icon name={over ? "alert" : "info"} className="mt-px size-4" />
        {over ? labels.over : reserved ? labels.reserved : labels.notReserved}
      </p>
    </Card>
  );
}