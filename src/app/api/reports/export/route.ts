import { after } from "next/server";
import { requireReportCategory, reportApiError, reportJson } from "@/lib/report-access";
import { apiCategoryParameter, emptyReportFilters, parseHistoryParams, ReportInputError, type ReportFilters } from "@/lib/report-params";
import { generateReportExport, queueReportExport } from "@/services/report-export";

export const dynamic = "force-dynamic";
export const maxDuration = 300;
export async function POST(request: Request) {
  try {
    const { access, category } = await requireReportCategory(apiCategoryParameter(new URL(request.url).searchParams), true);
    const input = await request.json().catch(() => { throw new ReportInputError("Geçersiz Excel isteği."); });
    if (!input || (input.kind !== "dashboard" && input.kind !== "activities") || !Number.isSafeInteger(input.expectedRows) || input.expectedRows < 0 || input.expectedRows > 2147483647) throw new ReportInputError("Geçersiz Excel isteği.");
    const parsed = parseHistoryParams(input.filters || {}, true);
    const filters: ReportFilters = input.kind === "dashboard" ? emptyReportFilters : { period: parsed.period, type: parsed.type, representativeId: parsed.representativeId };
    const job = await queueReportExport(access, category.id, input.kind, filters, input.expectedRows);
    if (job.status === "QUEUED") after(() => generateReportExport(job.id, access.userId, category.id));
    return reportJson(job, job.status === "READY" ? 200 : 202);
  } catch (error) { return reportApiError(error); }
}
