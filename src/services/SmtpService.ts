import { constants as osConstants } from "node:os";
import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
import type { SmtpAccount } from "@prisma/client";
import prisma from "@/lib/prisma";
import { decryptSecret, encryptSecret } from "@/lib/integrations/crypto.cjs";
import { fields, validate, type Fields } from "@/lib/integrations/fields";

export const publicAccountFields = {
  dailyLimit:true, dkimSelector:true, id: true, name: true, fromName: true, fromEmail: true, host: true, port: true, security: true,
  username: true, replyTo: true, active: true, testStatus: true, testedAt: true, testError: true, updatedAt: true,
} as const;

export type MailConnection = Pick<SmtpAccount, "host" | "port" | "security" | "username"> & { password: string };
export const requiresEncryptedSmtp = () => process.env.VERCEL_ENV === "production";
export const encryptedSmtp = (security: string) => security === "TLS" || security === "STARTTLS";
export function createMailTransport(connection: MailConnection) {
  if (requiresEncryptedSmtp() && !encryptedSmtp(connection.security)) {
    throw Object.assign(new Error("Production SMTP requires encryption"), { code: "ETLS" });
  }
  return nodemailer.createTransport({
    host: connection.host, port: connection.port,
    secure: connection.security === "TLS",
    requireTLS: connection.security === "STARTTLS",
    ignoreTLS: connection.security === "NONE",
    auth: { user: connection.username, pass: connection.password },
    connectionTimeout: 7000, greetingTimeout: 7000, socketTimeout: 15000,
    tls: { rejectUnauthorized: true },
  });
}

export function smtpFailure(error: unknown) {
  const e = error as { code?: string; errno?: number; responseCode?: number };
  if (e.code === "EAUTH" || e.responseCode === 535) return "SMTP oturum açma bilgileri reddedildi.";
  if (["ENOTFOUND", "EDNS", "EAI_AGAIN"].includes(e.code || "")) return "SMTP sunucu adı çözümlenemedi.";
  if (e.code === "ETIMEDOUT") return "SMTP bağlantısı zaman aşımına uğradı.";
  if (e.code === "ECONNECTION" || e.code === "ECONNREFUSED" || e.errno === -osConstants.errno.ECONNREFUSED) return "SMTP sunucusu bağlantıyı kabul etmedi.";
  if (["ETLS", "ESOCKET", "CERT_HAS_EXPIRED", "SELF_SIGNED_CERT_IN_CHAIN"].includes(e.code || "")) return "SMTP bağlantısı veya TLS sertifikası doğrulanamadı.";
  if (Number.isInteger(e.responseCode)) return "SMTP sunucusu isteği reddetti (" + e.responseCode + ").";
  return "SMTP sunucusuyla iletişim tamamlanamadı.";
}

export function accountPassword(account: Pick<SmtpAccount, "id" | "password">) {
  return decryptSecret(account.password, "smtp." + account.id);
}

export async function testAccount(connection: MailConnection) {
  let transport: ReturnType<typeof createMailTransport> | undefined;
  try {
    transport = createMailTransport(connection);
    await transport.verify();
    return { testStatus: "connected", testedAt: new Date(), testError: null };
  } catch (error) {
    return { testStatus: "disconnected", testedAt: new Date(), testError: smtpFailure(error) };
  } finally {
    transport?.close();
  }
}

export async function editAccount(input: { id?: string; values: Fields; active: boolean; version?: string }, testOnly: boolean, actor: string) {
  const old = input.id ? await prisma.smtpAccount.findUnique({ where: { id: input.id } }) : null;
  if (input.id && !old) return { error: "SMTP hesabı bulunamadı." };
  const data: Fields = {};
  for (const { key } of fields.smtp) {
    const value = input.values[key];
    data[key] = typeof value === "string" ? (key === "password" ? value : value.trim()) : "";
  }
  // A stored password must only be submitted to its saved connection.
  const sameConnection = !!old && old.host === data.host && old.port === Number(data.port) &&
    old.security === data.security && old.username === data.username;
  if(input.values.dailyLimit === undefined)data.dailyLimit=String(old?.dailyLimit??150);
  if(input.values.dkimSelector === undefined)data.dkimSelector=old?.dkimSelector??"";
  const errors = validate("smtp", data, old?.password && sameConnection ? ["password"] : []);
  if (requiresEncryptedSmtp() && !encryptedSmtp(data.security)) errors.security = "Canlı sistemde SSL/TLS veya STARTTLS zorunludur.";
  if (!data.password && old && !sameConnection) errors.password = "Bağlantı bilgisi değişti. Bu sunucu için şifreyi girin.";
  if (Object.keys(errors).length) return { errors };
  if (old && input.version !== old.updatedAt.toISOString()) return { error: "Hesap değişti. Listeyi yenileyip tekrar deneyin." };

  const id = old?.id || randomUUID();
  const password = data.password || accountPassword(old!);
  const connection = { host: data.host, port: Number(data.port), security: data.security, username: data.username, password };
  const result = await testAccount(connection);
  const checked = { ...result, testedAt: result.testedAt.toISOString() };
  if (testOnly) {
    // A test of unsaved credentials describes the draft only.
    if (old && sameConnection && !data.password && old.name === data.name && old.fromName === data.fromName &&
        old.fromEmail === data.fromEmail && (old.replyTo || "") === data.replyTo && old.active === input.active &&
        old.dailyLimit === Number(data.dailyLimit) && (old.dkimSelector || "") === data.dkimSelector) {
      const [saved] = await prisma.smtpAccount.updateManyAndReturn({
        where: { id, updatedAt: old.updatedAt }, data: result, select: { updatedAt: true },
      });
      if (!saved) return { error: "Hesap değişti. Listeyi yenileyip tekrar deneyin." };
      return { test: checked, version: saved.updatedAt.toISOString() };
    }
    return { test: checked };
  }
  const account = {
    dailyLimit:Number(data.dailyLimit), dkimSelector:data.dkimSelector, name: data.name, fromName: data.fromName, fromEmail: data.fromEmail, replyTo: data.replyTo || null,
    ...connection, password: data.password ? encryptSecret(password, "smtp." + id) : old!.password,
    active: input.active, ...result,
  };
  const saved = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM bulk_policy WHERE id=1 FOR UPDATE`;
    if(old) {
      const write=await tx.smtpAccount.updateMany({where:{id,updatedAt:old.updatedAt},data:account});
      if(!write.count)return false;
    } else await tx.smtpAccount.create({data:{id,...account}});
    if(!old || old.dailyLimit!==account.dailyLimit) await tx.bulkAudit.create({data:{actor,action:"ACCOUNT_LIMIT",detail:{id,before:old?.dailyLimit??null,after:account.dailyLimit}}});
    return true;
  });
  if(!saved)return {error:"Hesap değişti. Listeyi yenileyin."};
  return { saved: true, id, test: checked };
}

export async function deleteAccount(id: string) {
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM smtp_accounts WHERE id = ${id} FOR UPDATE`;
    if (await tx.bulkJob.count({where:{state:{in:["QUEUED","DISPATCHING"]},run:{accountIds:{has:id}}}}) || await tx.campaign.count({ where: { smtpAccountId: id, status: "SENDING" } })) {
      return { error: "Bu hesap devam eden veya duraklatılmış bir mailing’de kullanılıyor. Önce mailingi bitirin." };
    }
    await tx.smtpAccount.deleteMany({ where: { id } });
    return { saved: true };
  });
}

export function activeSenders() {
  return prisma.smtpAccount.findMany({
    where: { active: true }, select: { id: true, name: true, fromEmail: true, updatedAt: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
}
