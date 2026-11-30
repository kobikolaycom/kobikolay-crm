export const REPORT_CATEGORY_PARAM = "kategori";
export const REPORT_PAGE_SIZE = 50;

export const activityPeriods = ["all", "today", "week", "month"] as const;
export const operationKinds = ["all", "CALL_LOG", "TASK_ASSIGNMENT", "SELF_REMINDER", "MANUAL_NOTE", "EMAIL"] as const;
export type ActivityPeriod = typeof activityPeriods[number];
export type OperationKind = typeof operationKinds[number];
export type OperationType = Exclude<OperationKind, "all">;
export type ReportKind = "dashboard" | "activities";
export type ReportFilters = { period: ActivityPeriod; type: OperationKind; representativeId: string };
export type HistoryParams = ReportFilters & { page: number };

export const emptyReportFilters: ReportFilters = { period: "all", type: "all", representativeId: "all" };
export const periodLabels: Record<ActivityPeriod, string> = { all: "Tüm Tarihler", today: "Bugün", week: "Son 7 Gün", month: "Son 30 Gün" };
export const typeLabels: Record<OperationKind, string> = { all: "Tüm İşlemler", CALL_LOG: "Çağrı", TASK_ASSIGNMENT: "Görev", SELF_REMINDER: "Hatırlatıcı", MANUAL_NOTE: "Not", EMAIL: "E-posta" };
export const statusLabels: Record<string, string> = { PENDING: "Bekliyor", COMPLETED: "Tamamlandı", CANCELLED: "İptal", SENT: "Gönderildi", FAILED: "Başarısız" };
export const callStatusLabels: Record<string, string> = { REACHED: "Ulaşıldı", NO_ANSWER: "Cevap Yok", BUSY: "Meşgul", WRONG_NUMBER: "Yanlış No", GOOD: "İyi", NORMAL: "Normal", BAD: "Kötü" };

export class ReportInputError extends Error {}

export function firstParam(value: string | string[] | undefined) {
  return typeof value === "string" ? value : undefined;
}
export function categoryParameter(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim() || value.length > 200 || value.trim() === "all") return null;
  return value.trim();
}
export function requireCategoryParameter(value: unknown): string {
  const id = categoryParameter(value);
  if (!id) throw new ReportInputError("Devam etmek için bir kategori seçin.");
  return id;
}
export function apiCategoryParameter(query: URLSearchParams) {
  const ids = query.getAll("category_id");
  if (ids.length !== 1) throw new ReportInputError("Tam olarak bir kategori seçin.");
  return requireCategoryParameter(ids[0]);
}

export function parseHistoryParams(params: Record<string, unknown>, strict = false): HistoryParams {
  const invalid = (message: string) => { if (strict) throw new ReportInputError(message); };
  const rawPeriod = params.filter ?? params.period ?? "all";
  const rawType = params.type ?? "all";
  const rawRepresentative = params.representativeId ?? "all";
  const rawPage = params.page ?? "1";
  const period = typeof rawPeriod === "string" && activityPeriods.includes(rawPeriod as ActivityPeriod) ? rawPeriod as ActivityPeriod : (invalid("Geçersiz tarih filtresi."), "all");
  const type = typeof rawType === "string" && operationKinds.includes(rawType as OperationKind) ? rawType as OperationKind : (invalid("Geçersiz işlem türü."), "all");
  const representativeId = typeof rawRepresentative === "string" && rawRepresentative.trim() && rawRepresentative.length <= 200 ? rawRepresentative.trim() : (invalid("Geçersiz temsilci."), "all");
  const number = typeof rawPage === "string" || typeof rawPage === "number" ? Number(rawPage) : NaN;
  const page = Number.isSafeInteger(number) && number > 0 ? number : (invalid("Geçersiz sayfa."), 1);
  return { period, type, representativeId, page };
}

export function reportHref(path: "/dashboard" | "/activities", categoryId?: string | null, filters?: Partial<HistoryParams>) {
  if (!categoryId) return path;
  const params = new URLSearchParams({ [REPORT_CATEGORY_PARAM]: categoryId });
  if (path === "/activities") {
    if (filters?.period && filters.period !== "all") params.set("filter", filters.period);
    if (filters?.type && filters.type !== "all") params.set("type", filters.type);
    if (filters?.representativeId && filters.representativeId !== "all") params.set("representativeId", filters.representativeId);
    if (filters?.page && filters.page > 1) params.set("page", String(filters.page));
  }
  return `${path}?${params}`;
}

export function foldTurkish(value: string) {
  return value.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "").replace(/ı/g, "i");
}

export function istanbulToday(now = new Date()) {
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul" }).format(now);
  return new Date(`${day}T00:00:00+03:00`);
}
export function reportPeriodStart(period: ActivityPeriod, now = new Date()) {
  if (period === "all") return undefined;
  const days = period === "today" ? 0 : period === "week" ? 6 : 29;
  return new Date(istanbulToday(now).getTime() - days * 86400000);
}
