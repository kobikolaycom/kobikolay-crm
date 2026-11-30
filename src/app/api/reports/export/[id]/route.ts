import { after } from "next/server";
import { requireReportCategory, reportApiError, reportJson } from "@/lib/report-access";
import { downloadReportExport, generateReportExport, reportExportStatus } from "@/services/report-export";
import { apiCategoryParameter } from "@/lib/report-params";

export const dynamic = "force-dynamic";
export const maxDuration = 300;
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const query = new URL(request.url).searchParams;
    const { access, category } = await requireReportCategory(apiCategoryParameter(query), true);
    const { id } = await context.params;
    if (query.get("download") === "1") return await downloadReportExport(access, category.id, id);
    const job = await reportExportStatus(access, category.id, id);
    if (job.status === "QUEUED") after(() => generateReportExport(id, access.userId, category.id));
    return reportJson(job);
  } catch (error) { return reportApiError(error); }
}
