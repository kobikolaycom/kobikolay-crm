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

export async function decideMailing(id: string, ownerId: string) {
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM campaigns WHERE id = ${id} FOR UPDATE`;
    const r = await tx.campaign.findFirst({ where: { id, ownerId, status: "SENDING" } });
    if (!r) throw new MailingError("Devam eden gönderim bulunamadı.");
    const s = runSummary(r);
    if (s.busy) throw new MailingError("Alıcı işleniyor. Gönderim durumunu yenileyin.");
    const run = await tx.campaign.update({where:{id},data:{status:"CANCELLED",claimToken:null,claimedAt:null}});
    return runSummary(run);
  });
}
