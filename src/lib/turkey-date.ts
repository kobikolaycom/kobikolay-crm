// Date-only inputs represent a calendar day in Turkey, not UTC midnight.
export function istanbulDayKey(now = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul" }).format(now);
}

export function isDayKey(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function istanbulDateOnly(day: string): Date {
  if (!isDayKey(day)) throw new Error("Geçerli bir tarih seçin.");
  return new Date(day + "T00:00:00+03:00");
}

export function shiftDay(day: string, days: number): string {
  if (!isDayKey(day)) throw new Error("Geçerli bir tarih seçin.");
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function nextMonday(day: string): string {
  const weekday = new Date(day + "T00:00:00Z").getUTCDay();
  return shiftDay(day, (8 - weekday) % 7 || 7);
}
