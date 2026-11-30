import { requireReportCategory, reportApiError, reportJson } from "@/lib/report-access";
import { getDashboardReport } from "@/services/category-report";
import { apiCategoryParameter } from "@/lib/report-params";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const { category } = await requireReportCategory(apiCategoryParameter(new URL(request.url).searchParams));
    return reportJson({ category, ...(await getDashboardReport(category.id)) });
  } catch (error) { return reportApiError(error); }
}
