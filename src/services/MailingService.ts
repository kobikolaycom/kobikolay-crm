import { type Campaign } from "@prisma/client";
import prisma from "@/lib/prisma";

export class MailingError extends Error {}
const expiredAfter = 120_000;
export const mailingRunFields = {
  id: true, name: true, categoryId: true, categoryName: true, senderLabel: true, targetCount: true, cursor: true,
  sentCount: true, status: true, claimedAt: true, pauseReason: true, createdAt: true,
} as const;
type Summary = Pick<Campaign, keyof typeof mailingRunFields>;
export function runSummary(run: Summary) {
  const uncertain = !!run.claimedAt && Date.now() - run.claimedAt.getTime() >= expiredAfter;
  return {
    id: run.id, name: run.name, categoryName: run.categoryName, sender: run.senderLabel, total: run.targetCount,
    cursor: run.cursor, sent: run.sentCount, status: run.status, busy: !!run.claimedAt && !uncertain,
    error: uncertain ? "Son alıcının teslim durumu doğrulanamadı. Yeniden denemeden önce geçmişi kontrol edin." : run.pauseReason,
  };
}
export type MailingProgress = ReturnType<typeof runSummary>;

export async function decideMailing(id: string, ownerId: string, allowedCategoryIds?: string[]) {
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM campaigns WHERE id = ${id} FOR UPDATE`;
    const r = await tx.campaign.findFirst({ where: { id, ownerId, status: "SENDING", ...(allowedCategoryIds ? {categoryId:{in:allowedCategoryIds}} : {}) } });
    if (!r) throw new MailingError("Devam eden gönderim bulunamadı.");
    const s = runSummary(r);
    if (s.busy) throw new MailingError("Alıcı işleniyor. Gönderim durumunu yenileyin.");
    const run = await tx.campaign.update({where:{id},data:{status:"CANCELLED",claimToken:null,claimedAt:null}});
    return runSummary(run);
  });
}

export async function bulkHistory(categoryIds?: string[]) {
  const runs = await prisma.bulkRun.findMany({
    where: categoryIds ? { categoryId: { in: categoryIds } } : {},
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 100,
    select: { id: true, categoryName: true, templateName: true, accountIds: true, createdAt: true },
  });
  if (!runs.length) return [];
  const [results, accounts] = await Promise.all([
    prisma.bulkJob.groupBy({
      by: ["runId", "state", "accountId", "sender"],
      where: { runId: { in: runs.map(run => run.id) } },
      _count: true,
    }),
    prisma.smtpAccount.findMany({
      where: { id: { in: [...new Set(runs.flatMap(run => run.accountIds))] } },
      select: { id: true, name: true, fromEmail: true },
    }),
  ]);
  const labels = new Map(accounts.map(a => [a.id, a.name + " <" + a.fromEmail + ">"]));
  return runs.map(run => {
    const counts = results.filter(row => row.runId === run.id);
    const senders = new Map(labels);
    for (const row of counts) if (row.accountId && row.sender) senders.set(row.accountId, row.sender);
    const sum = (states?: string[]) => counts.reduce((n, r) => n + (!states || states.includes(r.state) ? r._count : 0), 0);
    return {
      ...run,
      total: sum(),
      sent: sum(["SENT"]),
      pending: sum(["QUEUED", "DISPATCHING"]),
      problems: sum(["ERROR", "REJECTED", "BOUNCED", "COMPLAINT", "SKIPPED"]),
      senders: run.accountIds.map(id => senders.get(id) || id).join(", "),
    };
  });
}
