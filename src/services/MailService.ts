import prisma from "@/lib/prisma";
import { crmResetPaused, crmResetMessage } from "@/lib/crm-reset-maintenance";
import { accountPassword, createMailTransport, smtpFailure } from "./SmtpService";

export interface MailAttachment {
  filename: string;
  content?: string | Buffer;
  contentType?: string;
  path?: string;
  href?: string;
}
export interface SendEmailArgs {
  to: string;
  subject: string;
  html?: string;
  text?: string;
  attachments?: MailAttachment[];
  accountId?: string;
  mailLogId?: string;
}
export class MailDeliveryError extends Error {}

export class MailService {
  static async sendEmail({ to, subject, html, text, attachments, accountId, mailLogId }: SendEmailArgs) {
    if (await crmResetPaused()) throw new MailDeliveryError(crmResetMessage);
    // Automated staff reports and task notifications keep the first active system account.
    const account = await prisma.smtpAccount.findFirst({
      where: { active: true, ...(accountId !== undefined ? { id: accountId } : {}) },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    if (!account) throw new MailDeliveryError("Etkin bir gönderici hesabı bulunamadı.");
    const delivery = await prisma.smtpDelivery.create({
      data: {
        accountId: account.id, accountName: account.name, fromEmail: account.fromEmail, fromName: account.fromName,
        recipient: to, subject, mailLogId,
      },
    });
    const transport = createMailTransport({ ...account, password: accountPassword(account) });
    try {
      await transport.sendMail({
        from: { name: account.fromName, address: account.fromEmail },
        replyTo: account.replyTo || undefined, to, subject, html, text, attachments,
      });
    } catch (error) {
      const reason = smtpFailure(error);
      await prisma.smtpDelivery.update({ where: { id: delivery.id }, data: { status: "FAILED" } });
      throw new MailDeliveryError(reason);
    } finally {
      transport.close();
    }
    await prisma.smtpDelivery.update({ where: { id: delivery.id }, data: { status: "SENT" } });
    return true;
  }

  static async sendOfferMail(companyName: string, to: string, offerId: string, accountId?: string) {
    const subject = `KobiKolay CRM: Sektörel Çözüm Önerimiz (Teklif ID: ${offerId})`;
    const html = `
      <div style="font-family: sans-serif; padding: 20px; color: #333;">
        <h2>Sayın ${companyName} Yetkilisi,</h2>
        <p>Acenteniz için hazırladığımız özel B2B sektörel çözüm önerimiz ve yazılım teklifimiz ektedir.</p>
        <p>Teklif detaylarınızı incelemek için sisteme giriş yapabilirsiniz.</p>
        <br>
        <p>Saygılarımızla,<br><strong>KobiKolay Ekibi</strong></p>
      </div>
    `;

    return this.sendEmail({ to, subject, html, accountId });
  }
}
