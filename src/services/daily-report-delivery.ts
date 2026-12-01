import { createHash, randomUUID } from "node:crypto";
import { send } from "@vercel/queue";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { crmResetPaused } from "@/lib/crm-reset-maintenance";
import { renderDailyReport, exampleDailyReport } from "@/lib/daily-report";
import { collectDailyCategories } from "./daily-report-data";
import { getDailyReportPlan } from "./daily-report-settings";
import { MailDeliveryError, MailService } from "./MailService";

const zone = "Europe/Istanbul";
const calendar = new Intl.DateTimeFormat("sv-SE", { timeZone: zone });
const turkishDate = new Intl.DateTimeFormat("tr-TR", { timeZone: zone, day: "numeric", month: "long", year: "numeric" });
const dayMs = 86_400_000;
const retryDelay = 60_000;
const lease = 180_000; // Longer than the queue handler's maximum running time.
const logCategory = "daily_report_delivery";
const uncertainMessage = "SMTP teslimi doğrulanamadı. Yinelenen e-postayı önlemek için sağlayıcı kaydı incelenmeli.";
type Status = "scheduled" | "preparing" | "sending" | "sent" | "retry" | "failed" | "uncertain";
type Journal = {
  status: Status; token: string; attempts: number; timestamp: number;
  recipient: string; errors: string[];
};
type Result = { success: boolean; state: string; error?: string };
type Claim = { run: Journal } | { result: Result; when?: number };
type Client = Pick<Prisma.TransactionClient, "systemSetting">;

const outcome = (state: string, error?: string): Result => ({ success: !error, state, ...(error ? {error} : {}) });
const period = (day: string) => {
  const end = new Date(day + "T00:00:00+03:00");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(+end) || calendar.format(end) !== day)
    throw new Error("Rapor tarihi geçersiz.");
  const start = new Date(+end - dayMs);
  return { start, end, dateLabel: turkishDate.format(start) };
};
const settingKey = (key: string) => ({ category_key: { category: logCategory, key } });

async function persist(db: Client, key: string, log: Journal) {
  const value = JSON.stringify(log);
  await db.systemSetting.upsert({ where: settingKey(key), create: { category: logCategory, key, value }, update: { value } });
}

async function underLock<T>(key: string, fn: (tx: Prisma.TransactionClient, log: Journal | null) => Promise<T>) {
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${logCategory + ":" + key}))`;
    const record = await tx.systemSetting.findUnique({ where: settingKey(key), select: { value: true } });
    return fn(tx, record ? JSON.parse(record.value) as Journal : null);
  });
}

async function claim(key: string, recipient: string, now: number, test: boolean): Promise<Claim> {
  return underLock<Claim>(key, async (tx, old) => {
    const fresh = old && now - old.timestamp < lease;
    // A test is an independent manual action. Parallel clicks and refreshes
    // cannot claim a second send; another intentional test is possible later.
    const prior = test && old && !["sending","preparing"].includes(old.status) && now - old.timestamp >= retryDelay ? null : old;
    if (prior) {
      if (prior.status === "sent") return { result: outcome("sent") };
      if (prior.status === "failed" || prior.status === "uncertain") return { result: outcome(prior.status, prior.errors.at(-1)) };
      if (prior.status === "preparing" || prior.status === "sending") {
        if (fresh) return { result: outcome("in-progress"), when: prior.timestamp + lease };
        if (prior.status === "sending") {
          await persist(tx, key, { ...prior, status: "uncertain", timestamp: now, errors: [...prior.errors, uncertainMessage] });
          return { result: outcome("uncertain", uncertainMessage) };
        }
      }
      if (prior.status === "retry" && now < prior.timestamp + retryDelay)
        return { result: outcome("retry"), when: prior.timestamp + retryDelay };
      if (prior.attempts >= 2) {
        const error = "Rapor hazırlama işlemi tamamlanamadı.";
        await persist(tx, key, { ...prior, status: "failed", timestamp: now, errors: [...prior.errors, error] });
        return { result: outcome("failed", error) };
      }
    }
    const run: Journal = { status: "preparing", token: randomUUID(), attempts: (prior?.attempts || 0) + 1,
      timestamp: now, recipient, errors: prior?.errors || [] };
    await persist(tx, key, run);
    return { run };
  });
}

async function transition(key: string, run: Journal, status: Status, now: number, error?: string) {
  return underLock(key, async (tx, current) => {
    if (!current || current.token !== run.token || !["preparing","sending"].includes(current.status)) return false;
    await persist(tx, key, { ...current, status, timestamp: now, errors: error ? [...current.errors, error] : current.errors });
    return true;
  });
}

const queueTopic = "crm-daily-report";
type Plan = Awaited<ReturnType<typeof getDailyReportPlan>>;

function planId(settings: Plan) {
  return createHash("sha256").update(JSON.stringify([settings.email, settings.time, settings.revision])).digest("hex");
}

function scheduledAt(day: string, settings: Plan) {
  return +new Date(day + "T" + settings.time + ":00+03:00");
}

async function enqueue(day: string, plan: string, due: number, now: number) {
  await send(queueTopic, {day, plan}, { delaySeconds: Math.max(0, Math.ceil((due - now) / 1000)), retentionSeconds: 604800 });
}

export async function scheduleDailyReports(now = new Date(), source: "settings" | "cron" = "settings") {
  if (process.env.VERCEL_ENV !== "production") return;
  const settings = await getDailyReportPlan();
  if (!settings.email) return;
  // Settings changes never trigger a missed delivery. Cron may recover its
  // own delayed wake-up only for a schedule already in force at the due time.
  for (const day of [calendar.format(now), calendar.format(new Date(+now + dayMs))]) {
    const due = scheduledAt(day, settings);
    const existedWhenDue = !settings.revision || Date.parse(settings.revision) <= due;
    if (due > +now || (source === "cron" && existedWhenDue)) await enqueue(day, planId(settings), due, +now);
  }
}

async function deliver(day: string, test: boolean, requestedEmail?: string, clock = () => new Date(), queuedPlan?: string): Promise<Result> {
  if (!test && process.env.VERCEL_ENV !== "production") return outcome("non-production");
  const { start, end, dateLabel } = period(day);
  const settings = await getDailyReportPlan();
  const { email } = settings;
  const plan = planId(settings);
  const due = scheduledAt(day, settings);
  if (!test && ((queuedPlan !== undefined && plan !== queuedPlan) || (settings.revision && Date.parse(settings.revision) > due)))
    return outcome("superseded");
  if (await crmResetPaused()) {
    if (!test && +clock() < +end + 7 * dayMs) await enqueue(day, plan, +clock() + 10 * retryDelay, +clock());
    return outcome("maintenance", test ? "CRM bakımı sırasında test gönderilemez." : undefined);
  }
  if (!email) return test ? outcome("unconfigured", "Önce günlük rapor için bir e-posta adresi kaydedin.") : outcome("unconfigured");
  if (requestedEmail !== undefined && requestedEmail.trim().toLowerCase() !== email.trim().toLowerCase())
    return outcome("invalid-recipient", "Test yalnızca kayıtlı rapor adresine gönderilebilir.");
  const now = +clock();
  if (!test && due > now) {
    await enqueue(day, plan, due, now);
    return outcome("scheduled");
  }
  const key = test ? "test:" + email.toLowerCase() : day;
  const claimed = await claim(key, email, now, test);
  if ("result" in claimed) {
    if (!test && claimed.when) await enqueue(day, plan, claimed.when, now);
    return claimed.result;
  }
  const { run } = claimed;
  let sending = false;
  try {
    const report = renderDailyReport(test ? exampleDailyReport(dateLabel) : { dateLabel, categories: await collectDailyCategories(start, end) });
    // The administrator can change the recipient/time while a large report is
    // being prepared. A stale queue item must never submit to the old address.
    const latest = await getDailyReportPlan();
    const nextDue = scheduledAt(day, latest);
    if (!latest.email || latest.email !== email || (!test && planId(latest) !== plan)) {
      await underLock(key, async (tx, current) => {
        if (current?.token === run.token && current.status === "preparing")
          await persist(tx, key, { ...current, status: "scheduled", attempts: current.attempts - 1, timestamp: +clock() });
      });
      if (!test && latest.email && nextDue > +clock()) await enqueue(day, planId(latest), nextDue, +clock());
      return test ? outcome("changed", "Rapor adresi değişti. Yeni adresi kontrol edip testi tekrarlayın.") : outcome("scheduled");
    }
    if (!test) {
      // If this function dies after SMTP starts or before the final database
      // write, the watchdog records uncertainty instead of resending blindly.
      await enqueue(day, plan, +clock() + lease, +clock());
    }
    if (!(await transition(key, run, "sending", +clock()))) return outcome("superseded");
    sending = true;
    await MailService.sendEmail({ to: email, ...report, subject: test ? "[TEST] " + report.subject : report.subject });
  } catch (cause) {
    const safeToRetry = !sending || cause instanceof MailDeliveryError && cause.retrySafe;
    const error = !sending ? "Rapor verileri hazırlanamadı." : cause instanceof MailDeliveryError ? cause.message : uncertainMessage;
    const status = !safeToRetry ? "uncertain" : !test && run.attempts < 2 ? "retry" : "failed";
    const recorded = await transition(key, run, status, +clock(), status === "uncertain" ? uncertainMessage : error);
    if (!recorded) return outcome("superseded");
    console.warn("Günlük rapor gönderim sonucu", {day, test, attempt:run.attempts, status});
    if (status === "retry") {
      await enqueue(day, plan, +clock() + retryDelay, +clock());
      return outcome("retry");
    }
    return outcome(status, status === "uncertain" ? uncertainMessage : error);
  }
  // Separate from the SMTP catch: an ambiguous DB write following SMTP
  // acceptance must never be turned into a retryable SMTP failure.
  await transition(key, run, "sent", +clock());
  return outcome("sent");
}

export const processDailyReport = (day = calendar.format(new Date()), clock = () => new Date(), plan?: string) => deliver(day, false, undefined, clock, plan);
export async function sendDailyReportTest(requestedEmail?: string) {
  const result = await deliver(calendar.format(new Date()), true, requestedEmail);
  if (result.success && result.state !== "sent") return outcome(result.state, "Test gönderimi devam ediyor. Teslim henüz doğrulanmadı.");
  return result;
}
