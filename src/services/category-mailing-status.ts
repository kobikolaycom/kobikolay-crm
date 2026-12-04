import prisma from "@/lib/prisma";
import { crmResetPaused } from "@/lib/crm-reset-maintenance";
import { accountLimit, categoryLimit, dayStart, windowStart } from "@/lib/bulk/policy";
import { releaseBlockReason } from "@/services/BulkMailing";
import { singleSenderMatches } from "@/lib/integrations/smtp-assignment";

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

  const [dispatch, runs, account] = await Promise.all([
    prisma.bulkJob.findFirst({ where: { categoryId, state: "DISPATCHING" }, select: { attemptedAt: true } }),
    prisma.bulkRun.findMany({
      where: { categoryId, jobs: { some: { categoryId, state: "QUEUED" } } }, select: { accountIds: true },
    }),
    prisma.smtpAccount.findFirst({where:{active:true,systemRole:null,categories:{some:{id:categoryId}}},
      select:{id:true,dailyLimit:true,lastBulkAt:true,warmStarted:true}}),
  ]);
  if (dispatch) {
    return dispatch.attemptedAt && +dispatch.attemptedAt > +now - 120000
      ? { state: "sending", reason: "Bu kategoride gönderim işleniyor." }
      : { state: "unknown", reason: "Önceki gönderimin sonucu bekleniyor." };
  }
  if (!account) return closed("Bu kategoriye aktif bir SMTP hesabı atanmadı.");
  if (!runs.length) return { state: "idle", reason: "Bu kategoride sırada e-posta yok." };
  if (!runs.some(run=>singleSenderMatches(account.id,run.accountIds))) return closed("Bekleyen mailing’in eski gönderici ataması geçersiz; yanlış hesaptan gönderilmez.");
  if (+windowStart(now, policy) > +now) return closed("Gönderim saatleri dışında.");
  const attemptedAt = { gte: dayStart(now) };
  const [inCategory, total, accountUsed] = await Promise.all([
    prisma.bulkJob.count({ where: { categoryId, attemptedAt } }),
    prisma.bulkJob.count({ where: { attemptedAt } }),
    prisma.bulkJob.count({where:{accountId:account.id,attemptedAt}}),
  ]);
  if (inCategory >= categoryLimit) return closed("Kategorinin günlük limiti doldu.");
  if (total >= policy.dailyLimit) return closed("Genel günlük limit doldu.");
  if (accountUsed >= accountLimit(account, now)) return closed("Atanmış hesabın günlük limiti doldu.");
  return { state: "waiting", reason: "Bu kategorideki e-postalar gönderim sırasını bekliyor." };
}
