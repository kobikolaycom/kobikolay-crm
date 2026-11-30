import { createHash, randomUUID } from "node:crypto";
import { Prisma, type Campaign } from "@prisma/client";
import prisma from "@/lib/prisma";
import { PitchService } from "./PitchService";

export class MailingError extends Error {}
type Recipient = { id: string; companyName: string; email: string };
export interface Selection { categoryId: string; templateId: string; senderId: string; ids: string[] }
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

async function selection(data: Selection, db: Prisma.TransactionClient) {
  const { categoryId, templateId, senderId, ids } = data;
  if (![categoryId, templateId, senderId].every(v => typeof v === "string" && v.length > 0) ||
      !Array.isArray(ids) || !ids.length || ids.some(id => typeof id !== "string" || !id)) throw new MailingError("Kategori, şablon, gönderici ve alıcı seçin.");
  const [template, sender, businesses] = await Promise.all([
    db.emailTemplate.findFirst({ where: { id: templateId, categoryId, category: { in: ["offer_intro", "promotion_intro"] } }, include: { businessCategory: { select: { name: true } } } }),
    db.smtpAccount.findFirst({ where: { id: senderId, active: true }, select: { id: true, name: true, fromEmail: true } }),
    db.agency.findMany({ where: { id: { in: [...new Set(ids)] }, categoryId, isUnsubscribed: false, status: { not: "DELETED" } },
      select: { id: true, companyName: true, contacts: { select: { email: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] } },
      orderBy: [{ companyName: "asc" }, { id: "asc" }] }),
  ]);
  if (!template?.businessCategory) throw new MailingError("Seçili kategoriye ait bir şablon seçin.");
  if (!sender) throw new MailingError("Seçili gönderici hesabı etkin değil veya silinmiş.");
  const recipients: Recipient[] = [];
  for (const business of businesses) {
    const email = business.contacts.find(c => c.email && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(c.email.trim()))?.email?.trim();
    if (email) recipients.push({ id: business.id, companyName: business.companyName, email });
  }
  const categoryName = template.businessCategory.name;
  const senderLabel = sender.name + " <" + sender.fromEmail + ">";
  const signature = createHash("sha256").update(JSON.stringify([categoryId, templateId, template.updatedAt, sender, recipients])).digest("hex");
  return { recipients, template, categoryName, senderLabel, signature };
}
export async function previewMailing(data: Selection) {
  const { recipients, signature, categoryName, template, senderLabel } = await selection(data, prisma);
  return { recipients, signature, categoryName, templateName: template.name, senderLabel };
}
export async function startMailing(data: Selection, ownerId: string, requestId: string, expected: string) {
  if (typeof requestId !== "string" || !/^[\da-f-]{36}$/i.test(requestId)) throw new MailingError("Önizlemeyi yenileyin.");
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${requestId}))`;
    const existing = await tx.campaign.findUnique({ where: { id: requestId } });
    if (existing) {
      if (existing.ownerId !== ownerId) throw new MailingError("Gönderim bulunamadı.");
      return runSummary(existing);
    }
    // Deletion and launch take the same account row lock.
    await tx.$queryRaw`SELECT id FROM smtp_accounts WHERE id = ${data.senderId} FOR UPDATE`;
    const { recipients, signature, categoryName, template, senderLabel } = await selection(data, tx);
    if (!recipients.length || signature !== expected) throw new MailingError("Alıcılar veya seçimler değişti. Önizlemeyi yenileyin.");
    const run = await tx.campaign.create({ data: {
      id: requestId, name: template.name, categoryId: data.categoryId, categoryName, templateId: template.id,
      smtpAccountId: data.senderId, senderLabel, ownerId, recipients, targetCount: recipients.length,
      content: template.content, subject: template.subject || "", status: "SENDING",
    } });
    return runSummary(run);
  });
}
export async function stepMailing(id: string, ownerId: string) {
  const run = await prisma.campaign.findFirst({ where: { id, ownerId } });
  if (!run) throw new MailingError("Gönderim bulunamadı.");
  if (run.status !== "SENDING" || run.claimToken || run.pauseReason) return runSummary(run);
  const token = randomUUID();
  const claimed = await prisma.campaign.updateMany({ where: {
    id, ownerId, status: "SENDING", cursor: run.cursor, claimToken: null, pauseReason: null,
  }, data: { claimToken: token, claimedAt: new Date() } });
  if (!claimed.count) return runSummary(await prisma.campaign.findUniqueOrThrow({ where: { id } }));
  let reason: string | undefined;
  const recipient = (run.recipients as unknown as Recipient[])[run.cursor];
  try {
    const outcome = await PitchService.sendPitch({ agencyId: recipient.id, categoryId: run.categoryId!, ownerId,
      senderId: run.smtpAccountId!, email: recipient.email, template: { content: run.content, subject: run.subject } });
    if (!outcome.success) reason = outcome.error || "Gönderim tamamlanamadı.";
  } catch {
    reason = "Teslim durumu doğrulanamadı. Gönderim geçmişini kontrol edin.";
  }
  await prisma.campaign.updateMany({ where: { id, claimToken: token }, data: {
    claimToken: null, claimedAt: null, pauseReason: reason || null,
    ...(reason ? {} : { cursor: { increment: 1 }, sentCount: { increment: 1 },
      status: run.cursor + 1 === run.targetCount ? "COMPLETED" : "SENDING" }),
  } });
  return runSummary(await prisma.campaign.findUniqueOrThrow({ where: { id } }));
}

export async function decideMailing(id: string, ownerId: string, action: "retry" | "skip" | "cancel") {
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM campaigns WHERE id = ${id} FOR UPDATE`;
    const r = await tx.campaign.findFirst({ where: { id, ownerId, status: "SENDING" } });
    if (!r) throw new MailingError("Devam eden gönderim bulunamadı.");
    const s = runSummary(r);
    if (s.busy || (!s.error && action !== "cancel")) throw new MailingError("Alıcı işleniyor. Gönderim durumunu yenileyin.");
    const skip = action === "skip";
    const run = await tx.campaign.update({ where: { id }, data: {
      pauseReason: null, claimToken: null, claimedAt: null, cursor: { increment: skip ? 1 : 0 },
      status: action === "cancel" ? "CANCELLED" : skip && r.cursor + 1 >= r.targetCount ? "COMPLETED" : "SENDING",
    } });
    return runSummary(run);
  });
}
