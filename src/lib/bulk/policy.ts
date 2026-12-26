import { randomInt } from "node:crypto";
import { windowMinutes, type MailingWindow } from "./window";
export const categoryLimit = 150;
export const minimumIntervalSeconds = 60;
export function safeInterval(min: number, max: number) {
  const minSeconds = Math.max(minimumIntervalSeconds, min);
  return { minSeconds, maxSeconds: Math.max(minSeconds, max) };
}
const dayFormatter = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Istanbul",
});
export function dayStart(date: Date) {
  return new Date(dayFormatter.format(date) + "T00:00:00+03:00");
}
export function windowEnd(now: Date, p: MailingWindow) {
  return new Date(+dayStart(now) + windowMinutes(p).end * 60000);
}
export function windowStart(now: Date, p: MailingWindow) {
  const minutes = windowMinutes(p);
  let midnight = dayStart(now).getTime();
  for (;;) {
    const weekday = new Date(midnight + 12 * 3600000).getUTCDay();
    const start = midnight + minutes.start * 60000,
      end = midnight + minutes.end * 60000;
    if ((p.weekends || (weekday !== 0 && weekday !== 6)) && now.getTime() < end)
      return new Date(Math.max(now.getTime(), start));
    midnight += 86400000;
  }
}
export function accountLimit(
  a: { dailyLimit: number; warmStarted: Date | null; lastBulkAt: Date | null },
  now: Date,
  approvedIntroduction = false,
) {
  const inactive =
    !a.lastBulkAt || now.getTime() - a.lastBulkAt.getTime() >= 30 * 86400000;
  const age =
    inactive || !a.warmStarted
      ? 0
      : Math.max(0, (now.getTime() - a.warmStarted.getTime()) / 86400000);
  return Math.min(
    a.dailyLimit,
    [20, 40, 80, approvedIntroduction ? 250 : 150][Math.min(3, Math.floor(age / 7))],
  );
}
export function interval(min: number, max: number) {
  const { minSeconds, maxSeconds } = safeInterval(min, max);
  return randomInt(minSeconds, maxSeconds + 1);
}
export function badRate(recent: { state: string }[]) {
  return (
    recent.length >= 10 &&
    recent.filter((j) => ["REJECTED", "BOUNCED", "COMPLAINT"].includes(j.state))
      .length /
      recent.length >
      0.05
  );
}
export function isValidRecipientEmail(email: string) {
  return email.length <= 254 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email);
}
export function recipientProblem(
  template: string,
  business: {
    status: string;
    companyName: string;
    authorizedPerson: string | null;
    documentNo: string;
    unsubscribeToken: string | null;
  },
  email: string,
) {
  if (business.status === "BLOCKED") return "İşletme engelli olarak işaretlenmiş.";
  if (!isValidRecipientEmail(email))
    return "Geçersiz adres";
  if (!business.unsubscribeToken) return "Çıkış bağlantısı eksik";
  const values: Record<string, unknown> = {
    ...business,
    currentDate: true,
    unsubscribeUrl: true,
    baseUrl: true,
  };
  for (const [, key] of template.matchAll(/{{([^{}]*)}}/g)) {
    if (
      ![
        "companyName",
        "documentNo",
        "authorizedPerson",
        "currentDate",
        "baseUrl",
        "unsubscribeUrl",
      ].includes(key) ||
      !String(values[key] || "").trim()
    )
      return "Boş veya desteklenmeyen değişken: " + key;
  }
  return null;
}
