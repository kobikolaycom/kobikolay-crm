export const agencyPageSizes = [25, 50, 100, 250] as const;
export const agencyViews = ["general", "mailing", "sales"] as const;
export type AgencyView = typeof agencyViews[number];
export const stageLabels = {
  NEW: "Yeni", CONTACTED: "İletişime geçildi", INTERESTED: "İlgilendi",
  DEMO_PLANNED: "Demo planlandı", OFFERED: "Teklif verildi", CUSTOMER: "Müşteri", NEGATIVE: "Olumsuz",
} as const;
export type SalesStage = keyof typeof stageLabels;
export const agencyFilterKeys = [
  "province", "district", "sector", "representativeId", "salesStage", "callStatusFilter",
  "mailStatus", "mailInteraction", "campaignId", "dateFrom", "dateTo", "callFrom", "callTo",
  "followFrom", "followTo", "btkZone", "campaignFilter", "pitchStatus",
] as const;
export const agencySortKeys = ["name", "documentNo", "createdAt", "mailDate", "callDate", "followUp", "stage", "representative"] as const;
export const commonAgencyFilterKeys = new Set<string>(["province","district","sector","btkZone"]);

export function parseAgencyListParams(params: URLSearchParams, categoryId: string) {
  const value = (key: string) => params.get(key)?.trim().slice(0, key === "search" ? 300 : 500) || "";
  const page = Number(value("page"));
  const size = Number(value("pageSize"));
  const rawView = value("view");
  const rawSort = value("sortBy");
  return {
    categoryId,
    page: Number.isSafeInteger(page) && page > 0 && page <= 2147483647 ? page : 1,
    take: agencyPageSizes.includes(size as typeof agencyPageSizes[number]) ? size : 50,
    view: agencyViews.includes(rawView as AgencyView) ? rawView as AgencyView : "general" as const,
    search: value("search"),
    ...Object.fromEntries(agencyFilterKeys.map(key => [key, value(key)])) as Record<typeof agencyFilterKeys[number], string>,
    sortBy: agencySortKeys.includes(rawSort as typeof agencySortKeys[number]) ? rawSort : "name",
    sortOrder: value("sortOrder") === "desc" ? "desc" : "asc",
  };
}
export type AgencyListParams = ReturnType<typeof parseAgencyListParams>;

export function getAgencyDateError(from?: string, to?: string) {
  for (const day of [from, to]) {
    if (!day) continue;
    const date = new Date(day + "T00:00:00Z");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) {
      return "Geçerli bir tarih seçin.";
    }
  }
  return from && to && from > to ? "Başlangıç tarihi bitiş tarihinden sonra olamaz." : null;
}
export function validateAgencyDates(params: AgencyListParams) {
  return getAgencyDateError(params.dateFrom, params.dateTo) ||
    getAgencyDateError(params.callFrom, params.callTo) ||
    getAgencyDateError(params.followFrom, params.followTo);
}
export function validateAgencyScope(params:AgencyListParams){
  return params.categoryId==="all"&&agencyFilterKeys.some(key=>!commonAgencyFilterKeys.has(key)&&params[key]&&params[key]!=="all")
    ?"Kategoriye özel filtreler için tek bir kategori seçin.":validateAgencyDates(params);
}

export type AgencySelection = {
  mode: "ids" | "filtered";
  ids?: string[];
  excluded?: string[];
  query: string;
};

export function selectionFingerprint(params: URLSearchParams) {
  const scope = new URLSearchParams();
  for (const key of ["categoryId", "search", ...agencyFilterKeys]) {
    const value = params.get(key)?.trim();
    if (value) scope.set(key, value);
  }
  scope.set("categoryId", params.get("categoryId") || "all");
  scope.sort();
  return scope.toString();
}
