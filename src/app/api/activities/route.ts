import { requireReportCategory, reportApiError, reportJson } from "@/lib/report-access";
import { apiCategoryParameter, parseHistoryParams } from "@/lib/report-params";
import { getOperationPage, getRepresentativeOptions } from "@/services/category-report";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const query = new URL(request.url).searchParams;
    const { access, category } = await requireReportCategory(apiCategoryParameter(query));
    const filters = parseHistoryParams(Object.fromEntries(query), true);
    const [history, representatives] = await Promise.all([getOperationPage(category.id, filters, undefined, undefined, undefined, access.taskOwnerId), getRepresentativeOptions(category.id)]);
    return reportJson({ category, ...history, representatives });
  } catch (error) { return reportApiError(error); }
}
