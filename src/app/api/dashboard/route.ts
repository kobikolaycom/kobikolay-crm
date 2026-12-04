import { requireReportCategory, reportApiError, reportJson } from "@/lib/report-access";
import { categoryMailingStatus } from "@/services/category-mailing-status";
import { getDashboardReport } from "@/services/category-report";
import { apiCategoryParameter } from "@/lib/report-params";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const query = new URL(request.url).searchParams;
    const { access, category } = await requireReportCategory(apiCategoryParameter(query));
    if (query.get("section") === "mailing") return reportJson(await categoryMailingStatus(category.id));
    return reportJson({ category, ...(await getDashboardReport(category.id, undefined, access.taskOwnerId, access.userId)) });
  } catch (error) { return reportApiError(error); }
}
