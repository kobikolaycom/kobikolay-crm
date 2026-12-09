import { constants as osConstants } from "node:os";
import prisma from "@/lib/prisma";
import { crmResetPaused, crmResetMessage } from "@/lib/crm-reset-maintenance";
import { accountPassword, createMailTransport, smtpFailure } from "./SmtpService";
import { SYSTEM_SMTP_ROLE } from "@/lib/integrations/smtp-assignment";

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
  categoryId?: string;
  mailLogId?: string;
  messageId?: string;
  unsubscribeUrl?: string;
}
export class MailDeliveryError extends Error {
  constructor(message:string, public rejected=false, public spam=false, public retrySafe=false,
    public suppressRecipient=false) { super(message); }
}

function permanentRecipientFailure(code: number, command = "", reply = "") {
  if (!(code >= 500 && code < 600) || !/^(?:RCPT|DATA)\b/i.test(command)) return false;
  // A server can reject an entire message (size, sender identity, content)
  // even when the destination mailbox is valid.
  const enhanced = reply.match(/^\s*(?:\d{3}[ -])?([245]\.\d{1,3}\.\d{1,3})\b/m)?.[1];
  if (enhanced) return /^(?:5\.1\.(?:1|2|3|4|6|10)|5\.2\.1)$/.test(enhanced);
  return /^RCPT\b/i.test(command) &&
    /\b(?:user unknown|unknown (?:user|recipient)|no such (?:user|mailbox)|recipient (?:not found|unknown))\b/i.test(reply);
}

async function markFailed(id: string) {
  try {
    await prisma.smtpDelivery.update({ where: { id }, data: { status: "FAILED" } });
  } catch {
    // Preserve what is known about SMTP even when updating the audit row fails.
    console.warn("Başarısız SMTP denemesi teslim kaydına işlenemedi.", { id });
  }
}

export class MailService {
  static async sendEmail({ to, subject, html, text, attachments, accountId, categoryId, mailLogId, messageId, unsubscribeUrl }: SendEmailArgs) {
    let account;
    let delivery;
    let transport;
    let headers: Record<string, string> | undefined;
    try {
      if (await crmResetPaused()) throw new MailDeliveryError(crmResetMessage, false, false, true);
      if ((mailLogId || unsubscribeUrl) && !categoryId)
        throw new MailDeliveryError("Kategoriye atanmış gönderici gerekli.", false, false, true);
      if (unsubscribeUrl) {
        const url = new URL(unsubscribeUrl);
        if (url.pathname !== "/api/unsubscribe" || !url.searchParams.get("token") || !url.searchParams.get("jobId") ||
            (url.protocol !== "https:" && !(process.env.VERCEL_ENV !== "production" && ["localhost","127.0.0.1","[::1]"].includes(url.hostname)))) {
          throw new MailDeliveryError("Abonelikten çıkış bağlantısı doğrulanamadı.", false, false, true);
        }
        headers = { "List-Unsubscribe": "<" + url.href + ">", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" };
      }
      // Marketing can only use its category's single assigned account.
      // Internal reports and notifications exclusively use the designated system account.
      account = await prisma.smtpAccount.findFirst({
        where: { active: true, ...(accountId !== undefined ? { id: accountId } : {}),
          ...(categoryId ? {systemRole:null,categories:{some:{id:categoryId}}} : {systemRole:SYSTEM_SMTP_ROLE,categories:{none:{}}}) },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      if (!account) throw new MailDeliveryError(categoryId?"Bu kategoriye atanmış etkin SMTP hesabı bulunamadı.":"Yönetici raporu ve bildirimler için etkin Sistem SMTP hesabı atanmadı.", false, false, true);
      delivery = await prisma.smtpDelivery.create({
        data: {
          accountId: account.id, accountName: account.name, fromEmail: account.fromEmail, fromName: account.fromName,
          recipient: to, subject, mailLogId,
        },
      });
      transport = createMailTransport({ ...account, password: accountPassword(account) });
    } catch (error) {
      if (delivery) await markFailed(delivery.id);
      if (error instanceof MailDeliveryError) throw error;
      throw new MailDeliveryError("Gönderim hazırlığı tamamlanamadı. SMTP teslimi başlatılmadı.", false, false, true);
    }
    try {
      await transport.sendMail({
        from: { name: account.fromName, address: account.fromEmail },
        replyTo: account.replyTo || undefined, to, subject, html, text, attachments, messageId, headers,
      });
    } catch (error) {
      const reason = smtpFailure(error);
      await markFailed(delivery.id);
      const response = error as {responseCode?:number;response?:string;command?:string;code?:string;errno?:number};
      const spam = /\bspam\b|5\.7\.1|unsolicited/i.test(response.response || "");
      // A negative SMTP reply or failure before DATA is known not to have
      // delivered. Timeout/reset after DATA can mean the remote accepted it.
      const code = Number(response.responseCode);
      const retrySafe = (code >= 400 && code < 600) || ["EAUTH","EDNS","ENOTFOUND","ECONNREFUSED"].includes(response.code || "")
        || response.errno === -osConstants.errno.ECONNREFUSED
        || /^(?:STARTTLS|AUTH|EHLO|HELO|MAIL|RCPT)/i.test(response.command || "");
      const rejected = spam || (code >= 500 && /RCPT|DATA/i.test(response.command || ""));
      const suppressRecipient = spam || permanentRecipientFailure(code, response.command, response.response);
      throw new MailDeliveryError(reason, rejected, spam, retrySafe, suppressRecipient);
    } finally {
      transport.close();
    }
    await prisma.smtpDelivery.update({ where: { id: delivery.id }, data: { status: "SENT" } });
    return true;
  }

  static async sendOfferMail(companyName: string, to: string, offerId: string, accountId?: string, categoryId?: string) {
    if (!categoryId) throw new MailDeliveryError("Teklif gönderimi için işletme kategorisi gerekli.",false,false,true);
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

    return this.sendEmail({ to, subject, html, accountId, categoryId });
  }
}
