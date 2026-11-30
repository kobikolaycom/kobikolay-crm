export function parseAgencyListParams(params: URLSearchParams, categoryId: string) {
  const value = (key: string) => params.get(key)?.trim() || "";
  const page = Number(value("page"));
  return {
    categoryId,
    page: Number.isSafeInteger(page) && page > 0 && page <= 2147483647 ? page : 1,
    search: value("search"),
    dateFrom: value("dateFrom"),
    dateTo: value("dateTo"),
    mailInteraction: value("mailInteraction") || "all",
    representativeId: value("representativeId"),
    callStatusFilter: value("callStatusFilter") || "all",
    btkZone: value("btkZone") || "all",
    province: value("province") || "all",
    district: value("district") || "all",
    sector: value("sector"),
    pitchStatus: value("pitchStatus") || "all",
    campaignFilter: value("campaignFilter") || "all",
    sortBy: value("sortBy"),
    sortOrder: value("sortOrder"),
  };
}

export function getAgencyDateError(from?: string, to?: string) {
  for (const day of [from, to]) {
    if (!day) continue;
    const date = new Date(day + "T00:00:00Z");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) {
      return "Geçerli bir gönderim tarihi seçin.";
    }
  }
  return from && to && from > to ? "Başlangıç tarihi bitiş tarihinden sonra olamaz." : null;
}
