import { firstParam, operationKinds, REPORT_CATEGORY_PARAM, type OperationKind } from "./report-params";
import { isDayKey, istanbulDayKey, shiftDay } from "./turkey-date";

export const CALENDAR_DAY_SIZE = 50;
export const CALENDAR_PREVIEW_SIZE = 3;
export type CalendarParams = { month: string; day: string; kind: OperationKind; page: number };

function isMonth(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && value >= "1900-01" && value <= "9998-12";
}

export function parseCalendarParams(params: Record<string, string | string[] | undefined>, now = new Date()): CalendarParams {
  const today = istanbulDayKey(now);
  const month = isMonth(params.ay) ? params.ay : today.slice(0, 7);
  const day = isDayKey(params.gun) && params.gun.slice(0, 7) === month ? params.gun : today.slice(0, 7) === month ? today : month + "-01";
  const rawKind = firstParam(params.tur);
  const kind = operationKinds.includes(rawKind as OperationKind) ? rawKind as OperationKind : "all";
  const page = Number(firstParam(params.sayfa));
  return { month, day, kind, page: Number.isSafeInteger(page) && page > 0 && page <= 1_000_000_000 ? page : 1 };
}

export function shiftMonth(month: string, amount: number) {
  const date = new Date(month + "-01T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + amount);
  const result = date.toISOString().slice(0, 7);
  return isMonth(result) ? result : month;
}

export function calendarGrid(month: string) {
  if (!isMonth(month)) throw new Error("Geçersiz takvim ayı.");
  const first = month + "-01";
  const weekday = new Date(first + "T00:00:00Z").getUTCDay();
  const start = shiftDay(first, -(weekday + 6) % 7);
  return { days: Array.from({ length: 42 }, (_, i) => shiftDay(start, i)), start, until: shiftDay(start, 42) };
}

export function calendarHref(categoryId: string, params: CalendarParams) {
  const query = new URLSearchParams({ [REPORT_CATEGORY_PARAM]: categoryId, ay: params.month, gun: params.day });
  if (params.kind !== "all") query.set("tur", params.kind);
  if (params.page > 1) query.set("sayfa", String(params.page));
  return `/calendar?${query}`;
}

export function calendarDayLabel(day: string) {
  return new Intl.DateTimeFormat("tr-TR", { timeZone: "UTC", day: "numeric", month: "long", weekday: "long" }).format(new Date(day + "T00:00:00Z"));
}

export function calendarMonthLabel(month: string) {
  return new Intl.DateTimeFormat("tr-TR", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(month + "-01T00:00:00Z"));
}
