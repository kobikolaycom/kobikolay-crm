import prisma from "@/lib/prisma";
import { MailStatus } from "@prisma/client";
import { MailDeliveryError, MailService } from "./MailService";
import { EmailTemplateService } from "./EmailTemplateService";
import { AgencyService } from "@/services/AgencyService";
import { escapeHtml, getBaseUrl } from "@/lib/utils";

export interface PitchRequest {
  agencyId: string; categoryId: string; senderId: string; ownerId: string; email: string;
  template: { content: string; subject: string };
}
export class PitchService {
  static async sendPitch({ agencyId, categoryId, senderId, ownerId, email, template }: PitchRequest) {
    const agency = await prisma.agency.findFirst({
      where: { id: agencyId, categoryId, status: { not: "DELETED" }, isUnsubscribed: false },
      include: { category: true, contacts: { where: { email: { not: null } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] } },
    });
    if (!agency || !agency.contacts.some(c => c.email?.trim() === email)) {
      return { success: false, error: "Alıcının kategorisi, izni veya e-posta adresi değişti." };
    }
    const agencyName = agency.companyName;
    const authorizedPerson = agency.authorizedPerson;
    const greeting = authorizedPerson
      ? `Sayın ${authorizedPerson},`
      : "Sayın Yetkili,";

    const variables = { companyName: agencyName, authorizedPerson, documentNo: agency.documentNo, unsubscribeToken: agency.unsubscribeToken || undefined };
    const parsed = EmailTemplateService.parseTemplate(template.content, variables);
    const introHtml = /<[a-z/][\s\S]*>/i.test(parsed) ? parsed : parsed.replace(/\n/g, "<br>");
    const baseUrl = getBaseUrl();
    const unsubscribeUrl = `${baseUrl}/unsubscribe?token=${agency.unsubscribeToken}`;

    const fullHtml = `
      <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 640px; margin: 0 auto; background: #ffffff; border: 1px solid #e8ecf1; border-radius: 16px; overflow: hidden;">

        <!-- Header -->
        <div style="background: linear-gradient(135deg, #4f46e5, #7c3aed); padding: 28px 32px; text-align: center;">
          <h1 style="margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.5px;">
            <a href="https://acenteyazilim.com" style="color: #ffffff; text-decoration: none;">KobiKolay B2B</a>
          </h1>
          <p style="margin: 6px 0 0 0; color: rgba(255,255,255,0.8); font-size: 13px;">
            Dijital Altyapı Çözümleri
          </p>
        </div>

        <!-- Body -->
        <div style="padding: 32px;">
          <p style="font-size: 16px; font-weight: 600; color: #1e293b; margin: 0 0 20px 0;">
            ${escapeHtml(greeting)}
          </p>
          <div style="font-size: 14px; color: #475569; line-height: 1.8; margin-bottom: 28px;">
            ${introHtml}
          </div>
        </div>

        <!-- Footer -->
        <div style="background: #f8fafc; border-top: 1px solid #e8ecf1; padding: 20px 32px; text-align: center;">
          <p style="margin: 0 0 4px 0; font-size: 13px; color: #64748b;">Saygılarımızla,</p>
          <p style="margin: 0; font-size: 14px; font-weight: 700; color: #1e293b;">KobiKolay Ekibi</p>
          <p style="margin: 8px 0 0 0; font-size: 11px; color: #94a3b8; line-height: 1.5;">
            Barbaros Mah. Şebboy Sokak No:4/1 İç Kapı No:1 Ataşehir/İstanbul (Dijitalpark Teknokent)
          </p>
          <hr style="border: none; border-top: 1px solid #e8ecf1; margin: 16px 0;">
          <p style="margin: 0; font-size: 11px; color: #94a3b8; line-height: 1.5;">
            Bu e-posta KobiKolay B2B CRM sistemi üzerinden gönderilmiştir.<br>
            E-posta listesinden çıkmak için <a href="${unsubscribeUrl}" style="color: #4f46e5; text-decoration: underline;">buraya tıklayabilirsiniz</a>.
          </p>
        </div>
      </div>
    `;

    const emailSubject = template.subject ? EmailTemplateService.parseTemplate(template.subject, variables) : agencyName + " — Dijital Çözüm Önerimiz";
    const now = new Date();
    const trDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul" }).format(now);
    const dayStart = new Date(trDay + "T00:00:00+03:00");
    const recent = new Date(now.getTime() - 3600_000);
    const reservation = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(461903821)`;
      const active = { OR: [{ status: MailStatus.SENT, sentAt: { gte: dayStart } }, { status: MailStatus.PENDING, createdAt: { gte: recent } }] };
      if (await tx.mailLog.count({ where: active }) >= 800) return { error: "Günlük gönderim sınırına ulaşıldı." };
      if (await tx.mailLog.findFirst({ where: { agencyId, OR: [
        { status: "SENT", sentAt: { gte: recent } }, { status: "PENDING", createdAt: { gte: recent } },
      ] }, select: { id: true } })) return { error: "Bu alıcı için son bir saatte gönderim yapıldı veya gönderim bekliyor." };
      return { log: await tx.mailLog.create({ data: {
        agencyId, subject: emailSubject, content: "Tanıtım · " + agency.category?.name + " · " + email,
        status: "PENDING", sentById: ownerId,
      } }) };
    });
    if (!reservation.log) return { success: false, error: reservation.error };
    const mailLog = reservation.log;
    const tid = mailLog.trackingId;
    const trackingPixel = `<img src="${baseUrl}/api/track?tid=${tid}&type=open" width="1" height="1" style="display:none;border:0;" alt="" />`;

    let trackedHtml = fullHtml;

    const lastDivIndex = trackedHtml.lastIndexOf('</div>');
    if (lastDivIndex !== -1) {
      trackedHtml = trackedHtml.slice(0, lastDivIndex) + trackingPixel + trackedHtml.slice(lastDivIndex);
    } else {
      trackedHtml += trackingPixel;
    }

    try {
      await MailService.sendEmail({ to: email, subject: emailSubject, html: trackedHtml, accountId: senderId, mailLogId: mailLog.id });
    } catch (error) {
      const reason = error instanceof MailDeliveryError ? error.message : "Teslim durumu doğrulanamadı. Gönderim geçmişini kontrol edin.";
      await prisma.mailLog.update({ where: { id: mailLog.id }, data: { status: "FAILED", errorMessage: reason } });
      return { success: false, error: reason };
    }
    await prisma.mailLog.update({ where: { id: mailLog.id }, data: { status: "SENT", sentAt: new Date() } });
    await AgencyService.assignRepresentativeIfEmpty(agencyId, ownerId);
    await AgencyService.updateLastInteraction(agencyId);
    return { success: true };
  }
}
