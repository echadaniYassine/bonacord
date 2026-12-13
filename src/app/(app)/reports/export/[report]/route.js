import { DICTIONARIES } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { requireUser } from "@/server/auth/current-user";
import { canViewReports } from "@/server/auth/rbac";
import { days, minorToNumber, toCsv } from "@/server/reports/csv";
import {
  REPORTS,
  approvalTimes,
  budgetBurndown,
  parseReportParams,
  spendingByDepartmentMonth,
  topCategories,
  waitingByApprover,
} from "@/server/reports/queries";

// GET /reports/export/spending?year=2026 -> the report as a CSV file.
// Route Handler: same access rule as the page (director, finance, admin), and
// the same parameter checks (an unknown year or department falls back to the default).
export async function GET(request, { params }) {
  const user = await requireUser();
  if (!canViewReports(user)) return new Response("Forbidden", { status: 403 });
  const { report } = await params;
  if (!REPORTS.includes(report)) return new Response("Not found", { status: 404 });

  const locale = await getLocale();
  const dict = DICTIONARIES[locale];
  const h = dict.reports.csv;
  const searchParams = Object.fromEntries(request.nextUrl.searchParams);
  const { year, department } = await parseReportParams(searchParams);

  let headers;
  let rows;
  switch (report) {
    case "spending": {
      headers = [h.department, h.month, h.requests, h.committedMad, h.runningMad, h.monthShare];
      rows = (await spendingByDepartmentMonth(year)).map((r) => [
        r.department, r.month, r.requests, minorToNumber(r.totalMinor), minorToNumber(r.runningMinor), r.monthSharePercent,
      ]);
      break;
    }
    case "approval-time": {
      headers = [h.step, h.decisions, h.avgDays, h.medianDays, h.p90Days];
      rows = (await approvalTimes(year)).map((r) => [
        dict.reports.times.kinds[r.kind], r.n, days(r.avgDays), days(r.medianDays), days(r.p90Days),
      ]);
      break;
    }
    case "waiting": {
      headers = [h.approver, h.waiting, h.oldestRequest, h.title, h.amountMad, h.waitingSince, h.waitingDays];
      rows = (await waitingByApprover()).map((r) => [
        r.kind === "FINANCE" ? dict.reports.waiting.financeQueue : r.approver,
        r.waiting, r.number, r.title, minorToNumber(r.totalMinor),
        new Date(r.waitingSince).toISOString(), days(r.waitingDays),
      ]);
      break;
    }
    case "categories": {
      headers = [h.rank, h.category, h.requests, h.committedMad, h.share];
      rows = (await topCategories(year)).map((r) => [
        r.rank, dict.categories[r.category], r.requests, minorToNumber(r.totalMinor), r.sharePercent,
      ]);
      break;
    }
    case "burndown": {
      const data = await budgetBurndown(year, department?.id ?? null);
      headers = [h.month, h.budgetMad, h.committedMad, h.remainingMad, h.evenPaceMad];
      rows = data.months.map((m) => [
        m.month, minorToNumber(data.budgetMinor), minorToNumber(m.spentMinor),
        minorToNumber(m.remainingMinor), minorToNumber(m.evenPaceMinor),
      ]);
      break;
    }
  }

  const scope = report === "burndown" && department ? `-dept${department.id}` : "";
  const filename = report === "waiting" ? "bonacord-waiting.csv" : `bonacord-${report}-${year}${scope}.csv`;
  return new Response(toCsv(headers, rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}