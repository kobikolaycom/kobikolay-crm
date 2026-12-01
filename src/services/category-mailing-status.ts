import prisma from "@/lib/prisma";
import { crmResetPaused } from "@/lib/crm-reset-maintenance";
import { accountLimit, categoryLimit, dayStart, windowStart } from "@/lib/bulk/policy";
import { releaseBlockReason } from "@/services/BulkMailing";

export type CategoryMailingStatus = {
  state: "closed" | "sending" | "waiting" | "idle" | "unknown";
  reason: string;
};
const closed = (reason: string): CategoryMailingStatus => ({ state: "closed", reason });

export async function categoryMailingStatus(categoryId: string, now = new Date()): Promise<CategoryMailingStatus> {
  const releaseReason = releaseBlockReason();
  if (releaseReason) return closed(releaseReason);
  const [policy, maintenance] = await Promise.all([
    prisma.bulkPolicy.findUnique({ where: { id: 1 } }),
    crmResetPaused(),
  ]);
  if (maintenance) return closed("CRM bakımı sürüyor.");
  if (!policy) return closed("Gönderim kuralları tanımlanmamış.");
  if (policy.paused) return closed(policy.reason || "Toplu gönderim duraklatıldı.");

  const [dispatch, runs] = await Promise.all([
    prisma.bulkJob.findFirst({ where: { categoryId, state: "DISPATCHING" }, select: { attemptedAt: true } }),
    prisma.bulkRun.findMany({
      where: { categoryId, jobs: { some: { categoryId, state: "QUEUED" } } }, select: { accountIds: true },
    }),
  ]);
  if (dispatch) {
    return dispatch.attemptedAt && +dispatch.attemptedAt > +now - 120000
      ? { state: "sending", reason: "Bu kategoride gönderim işleniyor." }
      : { state: "unknown", reason: "Önceki gönderimin sonucu bekleniyor." };
  }
  if (!runs.length) return { state: "idle", reason: "Bu kategoride sırada e-posta yok." };
  if (+windowStart(now, policy) > +now) return closed("Gönderim saatleri dışında.");
  const accountIds = [...new Set(runs.flatMap(run => run.accountIds))];
  const attemptedAt = { gte: dayStart(now) };
  const [inCategory, total, accounts, byAccount] = await Promise.all([
    prisma.bulkJob.count({ where: { categoryId, attemptedAt } }),
    prisma.bulkJob.count({ where: { attemptedAt } }),
    prisma.smtpAccount.findMany({ where: { active: true, id: { in: accountIds } },
      select: { id: true, dailyLimit: true, lastBulkAt: true, warmStarted: true } }),
    prisma.bulkJob.groupBy({ by: ["accountId"], where: { accountId: { in: accountIds }, attemptedAt }, _count: true }),
  ]);
  if (inCategory >= categoryLimit) return closed("Kategorinin günlük limiti doldu.");
  if (total >= policy.dailyLimit) return closed("Genel günlük limit doldu.");
  if (!accounts.length) return closed("Kuyrukta seçilmiş aktif bir gönderici hesabı yok.");
  const usage = new Map(byAccount.map(row => [row.accountId, row._count]));
  if (accounts.every(account => (usage.get(account.id) ?? 0) >= accountLimit(account, now)))
    return closed("Seçilen hesapların günlük limiti doldu.");
  return { state: "waiting", reason: "Bu kategorideki e-postalar gönderim sırasını bekliyor." };
}
