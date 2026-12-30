import { createHmac, timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { mailingTemplateTypes } from "./EmailTemplateService";
import { checkDomain } from "@/lib/bulk/dns";
import { singleSenderMatches } from "@/lib/integrations/smtp-assignment";
import {
  accountLimit,
  categoryLimit,
  dayStart,
  windowStart,
  windowEnd,
  recipientProblem,
  isValidRecipientEmail,
  minimumIntervalSeconds,
  safeInterval,
} from "@/lib/bulk/policy";

export class BulkError extends Error {}
export function releaseBlockReason() {
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production")
    return "Bu önizleme ortamında toplu e-posta gönderimi kapalı.";
  return process.env.CRM_BULK_RELEASE === "approved-v1"
    ? null : "Toplu gönderim için yayın onayı verilmedi. Bekleyen e-postalar gönderilmeyecek.";
}
export const productionReleased = () => releaseBlockReason() === null;
export const lockPolicy = (tx: Prisma.TransactionClient) =>
  tx.$queryRaw`SELECT id FROM bulk_policy WHERE id=1 FOR UPDATE`;
export type BulkSelection = {
  categoryId: string;
  templateId: string;
  accountIds: string[];
  ids: string[];
};
// Legacy campaigns stored the actual address in their recipient snapshot.
// A company's current contact address may have changed since that delivery.
export async function usedTemplateAddresses(
  db: Prisma.TransactionClient, templateId: string, emails: string[], currentJobId?: string,
) {
  const addresses = [...new Set(emails.filter(Boolean))];
  if (!addresses.length) return new Set<string>();
  const history = await db.$queryRaw<{ email: string }[]>`
    SELECT lower(btrim(j.email)) AS email FROM bulk_jobs j
    WHERE j.quota_attempt = '' AND j."templateId" = ${templateId} AND lower(btrim(j.email)) = ANY(${addresses}::text[])
      AND j.state NOT IN ('SKIPPED', 'CANCELLED')
      ${currentJobId ? Prisma.sql`AND j.id <> ${currentJobId} AND j.state <> 'QUEUED'` : Prisma.empty}
    UNION
    SELECT lower(btrim(recipient->>'email')) FROM campaigns c
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(c.recipients) = 'array' THEN c.recipients ELSE '[]'::jsonb END
    ) recipient
    WHERE c.template_id = ${templateId} AND lower(btrim(recipient->>'email')) = ANY(${addresses}::text[])
      AND EXISTS (SELECT 1 FROM campaign_logs l WHERE l.campaign_id = c.id
        AND l.agency_id = recipient->>'id' AND l.status = 'SENT')
  `;
  return new Set(history.map(row => row.email));
}

export const repeatedAddressReason = "Bu şablon aynı e-posta adresi için seçildi, kuyruğa alındı veya gönderildi.";

// A definitive quota refusal is a sender event. Keep its original job,
// message id and timestamps for reports. It never becomes a recipient block.
export const quotaCooldownMs = 24 * 60 * 60 * 1000;
export async function senderCooldowns(db: Prisma.TransactionClient, now: Date, accountId?: string) {
  const rows = await db.bulkJob.groupBy({
    by: ["accountId"],
    where: {
      accountId: accountId ?? { not: null },
      quotaAttempt: { not: "" },
      finishedAt: { gt: new Date(+now - quotaCooldownMs) },
    },
    _max: { finishedAt: true },
  });
  const held = new Map<string, number>();
  for (const row of rows) {
    if (row.accountId && row._max.finishedAt)
      held.set(row.accountId, +row._max.finishedAt + quotaCooldownMs);
  }
  return held;
}

// Apply the minimum even to a queue whose old settings scheduled the next
// callback too early. The worker may be invoked several times in one minute.
export async function earliestAfterLastAttempt(db: Prisma.TransactionClient) {
  const last = await db.bulkJob.findFirst({
    where: { attemptedAt: { not: null } }, orderBy: { attemptedAt: "desc" },
    select: { attemptedAt: true, finishedAt: true },
  });
  return last?.attemptedAt
    ? Math.max(+last.attemptedAt, +(last.finishedAt || last.attemptedAt)) + minimumIntervalSeconds * 1000
    : 0;
}

export async function inspectSelection(
  db: Prisma.TransactionClient,
  input: BulkSelection,
  actor: string,
  now = new Date(),
) {
  const { categoryId, templateId, ids, accountIds } = input;
  if (
    typeof categoryId !== "string" ||
    typeof templateId !== "string" ||
    ![ids, accountIds].every(
      (a) =>
        Array.isArray(a) && a.length && a.every((x) => typeof x === "string"),
    ) || accountIds.length !== 1
  )
    throw new BulkError("Kategori, şablon, hesap ve alıcı seçin.");
  const [template, accounts, rows, policy] = await Promise.all([
    db.emailTemplate.findFirst({
      where: { id: templateId, categoryId, category: { in: mailingTemplateTypes } },
      include: { businessCategory: { select: { name: true } } },
    }),
    db.smtpAccount.findMany({
      where: { id: accountIds[0], active: true, systemRole:null, categories:{some:{id:categoryId}} },
      orderBy: { id: "asc" },
      select: {
        id: true,
        name: true,
        fromEmail: true,
        dailyLimit: true,
        warmStarted: true,
        lastBulkAt: true,
      },
    }),
    db.agency.findMany({
      where: { categoryId, id: { in: ids }, status: { not: "DELETED" } },
      orderBy: { id: "asc" },
      select: {
        id: true,
        companyName: true,
        status: true,
        isUnsubscribed: true,
        unsubscribeToken: true,
        authorizedPerson: true,
        documentNo: true,
        contacts: {
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: { email: true },
        },
      },
    }),
    db.bulkPolicy.findUniqueOrThrow({ where: { id: 1 } }),
  ]);
  if (!template) throw new BulkError("Bu kategoride gönderime uygun şablon bulunamadı.");
  if (accounts.length !== 1 || !singleSenderMatches(accounts[0].id,accountIds))
    throw new BulkError("Yalnızca bu kategoriye atanmış aktif SMTP hesabı kullanılabilir.");
  const text = (template.subject || "") + " " + template.content;
  const emails = rows.flatMap((a) =>
    a.contacts.map((c) => c.email?.trim().toLowerCase() || ""),
  );
  const [addresses, blocks, prior, earlier] = await Promise.all([
    usedTemplateAddresses(db, templateId, emails),
    db.bulkSuppression.findMany({
      where: { email: { in: emails } },
      select: { email: true },
    }),
    db.bulkJob.findMany({
      where: { agencyId: { in: ids }, templateId, quotaAttempt: "" },
      select: { agencyId: true },
    }),
    db.campaignLog.findMany({
      where: {
        agencyId: { in: ids },
        status: "SENT",
        campaign: { templateId },
      },
      select: { agencyId: true },
    }),
  ]);
  const excluded = new Set(blocks.map((x) => x.email)),
    used = new Set([...prior, ...earlier].map((x) => x.agencyId));
  const recipients: { id: string; email: string; companyName: string }[] = [],
    warnings: { name: string; reason: string }[] = [];
  let validEmailCount = 0;
  for (const a of rows) {
    const contacts = a.contacts.map((c) => c.email?.trim().toLowerCase() || "");
    if (contacts.some(isValidRecipientEmail)) validEmailCount++;
    const email =
      contacts.find((e) => !excluded.has(e) && !recipientProblem(text, a, e)) ||
      contacts[0] ||
      "";
    const reason = used.has(a.id)
      ? "İşletme bu şablonla daha önce kuyruğa alındı veya gönderildi"
      : a.isUnsubscribed
        ? "Abonelikten çıktı"
        : excluded.has(email)
          ? "Adres engel listesinde"
          : recipientProblem(text, a, email) || (addresses.has(email) ? repeatedAddressReason : null);
    if (reason) warnings.push({ name: a.companyName, reason });
    else {
      addresses.add(email);
      recipients.push({ id: a.id, email, companyName: a.companyName });
    }
  }
  const attemptedAt = { gte: dayStart(now) };
  const [earliestAttempt, all, categoryCounts, groups, pending, senders] = await Promise.all([
    earliestAfterLastAttempt(db),
    db.bulkJob.count({ where: { attemptedAt } }),
    db.bulkJob.groupBy({
      by: ["categoryId"],
      where: { attemptedAt },
      _count: true,
    }),
    db.bulkJob.groupBy({
      by: ["accountId"],
      where: { attemptedAt },
      _count: true,
    }),
    db.bulkJob.groupBy({
      by: ["runId", "categoryId"],
      where: { state: "QUEUED" },
      _count: true,
    }),
    db.smtpAccount.findMany({
      where: { active: true, systemRole:null, categories:{some:{}} },
      select: {
        id: true,
        categories:{select:{id:true}},
        lastBulkAt: true,
        warmStarted: true,
        dailyLimit: true,
      },
    }),
  ]);
  const projectedAccounts = new Map(senders.map(account => [account.id, account]));
  if (accountIds.some(id => !projectedAccounts.has(id)))
    throw new BulkError("Seçilen SMTP hesabı değişti. Önizlemeyi yenileyin.");
  const runs = await db.bulkRun.findMany({
    where: { id: { in: pending.map((g) => g.runId) } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, accountIds: true },
  });
  const pendingById = new Map(pending.map((g) => [g.runId, g]));
  const ahead = runs.flatMap((r) => {
    const g = pendingById.get(r.id)!;
    if (r.accountIds.length!==1 || !projectedAccounts.get(r.accountIds[0])?.categories.some(c=>c.id===g.categoryId)) return [];
    return [
      { category: g.categoryId, accounts: r.accountIds, remaining: g._count },
    ];
  });
  const backlog = ahead.reduce((n, g) => n + g.remaining, 0);
  const own = {
    category: categoryId,
    accounts: accountIds,
    remaining: recipients.length,
  };
  const schedule: { date: string; count: number }[] = [];
  const { maxSeconds } = safeInterval(policy.minSeconds, policy.maxSeconds);
  let day = new Date(Math.max(+now, earliestAttempt, +(policy.nextAt || now)));
  while (own.remaining) {
    const start = windowStart(day, policy),
      midnight = dayStart(start),
      sameDay = +midnight === +dayStart(now);
    const quota = new Map(
      senders.map((a) => [
        a.id,
        Math.max(
          0,
          accountLimit(a, start) -
            (sameDay
              ? groups.find((g) => g.accountId === a.id)?._count || 0
              : 0),
        ),
      ]),
    );
    const catUsage = new Map(
      categoryCounts.map((g) => [g.categoryId, sameDay ? g._count : 0]),
    );
    let capacity = Math.min(
      policy.dailyLimit - (sameDay ? all : 0),
      Math.ceil(
        (+windowEnd(start, policy) - +start) /
          (1000 * maxSeconds),
      ),
    );
    for (const g of [...ahead, own]) {
      if (capacity <= 0) break;
      for (const id of g.accounts) {
        const slots = Math.max(
          0,
          Math.min(
            g.remaining,
            capacity,
            categoryLimit - (catUsage.get(g.category) || 0),
            quota.get(id) || 0,
          ),
        );
        if (!slots) continue;
        const account = projectedAccounts.get(id)!;
        if (!account.warmStarted || !account.lastBulkAt ||
            +start - +account.lastBulkAt >= 30 * 86400000)
          account.warmStarted = start;
        account.lastBulkAt = start;
        g.remaining -= slots;
        capacity -= slots;
        quota.set(id, quota.get(id)! - slots);
        catUsage.set(g.category, (catUsage.get(g.category) || 0) + slots);
        if (g === own) {
          const date = new Intl.DateTimeFormat("sv-SE", {
            timeZone: "Europe/Istanbul",
          }).format(start);
          if (schedule.at(-1)?.date === date)
            schedule[schedule.length - 1].count += slots;
          else schedule.push({ date, count: slots });
        }
      }
    }
    day = new Date(+midnight + 86400000);
  }
  const limitReached =
    all >= policy.dailyLimit ||
    (categoryCounts.find((c) => c.categoryId === categoryId)?._count || 0) >=
      categoryLimit ||
    accounts.every(
      (a) =>
        (groups.find((g) => g.accountId === a.id)?._count || 0) >=
        accountLimit(a, now),
    );
  const today =
    schedule.find(
      (s) =>
        s.date ===
        new Intl.DateTimeFormat("sv-SE", {
          timeZone: "Europe/Istanbul",
        }).format(now),
    )?.count || 0;
  const snapshot = {
    owner: actor,
    categoryId,
    templateId,
    version: template.updatedAt,
    accounts: accounts.map((a) => [a.id, a.name, a.fromEmail, a.dailyLimit]),
    recipients,
    window: [policy.startHour, policy.startMinute, policy.endHour, policy.endMinute, policy.weekends],
    schedule,
    backlog,
  };
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret) throw new BulkError("Onay imzalama anahtarı eksik.");
  const signature = createHmac("sha256", secret)
    .update(JSON.stringify(snapshot))
    .digest("hex");
  return {
    categoryName: template.businessCategory!.name,
    templateName: template.name,
    subject: template.subject || "",
    content: template.content,
    senderLabel: accounts
      .map((a) => a.name + " <" + a.fromEmail + ">")
      .join(", "),
    recipients,
    warnings,
    selectedCount: rows.length,
    validEmailCount,
    signature,
    today,
    schedule,
    backlog,
    limitReached,
  };
}

export async function confirmRun(
  input: BulkSelection,
  actor: string,
  id: string,
  signature: string,
  resolveIds?: (tx: Prisma.TransactionClient) => Promise<string[]>,
) {
  const blocked = releaseBlockReason();
  if (blocked) throw new BulkError(blocked);
  if (
    !/^[0-9a-f-]{36}$/i.test(id) ||
    typeof signature !== "string" ||
    !/^[0-9a-f]{64}$/.test(signature)
  )
    throw new BulkError("Gönderim özetini onaylayın.");
  if (process.env.VERCEL_ENV === "production") {
    if (!Array.isArray(input.accountIds) || input.accountIds.length!==1) throw new BulkError("Bu kategoriye atanmış tek gönderici hesabı gerekli.");
    const accounts = await prisma.smtpAccount.findMany({ where: { id: input.accountIds[0], active: true, systemRole:null, categories:{some:{id:input.categoryId}} },
      select: { id: true, security: true, fromEmail: true, dkimSelector: true } });
    if (accounts.length !== 1 || accounts.some(a => !["TLS", "STARTTLS"].includes(a.security)))
      throw new BulkError("Etkin, şifreli SMTP hesaplarını seçin.");
    const verified = await Promise.all(accounts.map(a => checkDomain(a.fromEmail, a.dkimSelector)));
    if (verified.some(result => !result)) throw new BulkError("SPF, DKIM veya DMARC kayıtları doğrulanamadı. E-posta ayarlarını kontrol edin.");
  }
  return prisma.$transaction(
    async (tx) => {
      await lockPolicy(tx);
      const prior = await tx.bulkRun.findUnique({ where: { id } });
      if (prior?.ownerId === actor) return id;
      if ((await tx.bulkPolicy.findUniqueOrThrow({ where: { id: 1 } })).paused)
        throw new BulkError("Toplu gönderim duraklatıldı.");
      const approved = resolveIds ? { ...input, ids: await resolveIds(tx) } : input;
      const p = await inspectSelection(tx, approved, actor);
      if (
        !p.recipients.length ||
        !timingSafeEqual(Buffer.from(signature), Buffer.from(p.signature))
      )
        throw new BulkError("Gönderim özeti değişti. Önizlemeyi yenileyin.");
      await tx.bulkRun.create({
        data: {
          id,
          ownerId: actor,
          categoryId: input.categoryId,
          categoryName: p.categoryName,
          templateId: input.templateId,
          templateName: p.templateName,
          subject: p.subject,
          content: p.content,
          accountIds: input.accountIds,
        },
      });
      await tx.bulkJob.createMany({
        data: p.recipients.map((r) => ({
          runId: id,
          categoryId: input.categoryId,
          templateId: input.templateId,
          agencyId: r.id,
          email: r.email,
          companyName: r.companyName,
        })),
      });
      await tx.bulkAudit.create({
        data: {
          actor,
          action: "CONFIRMED",
          detail: {
            id,
            accounts: input.accountIds,
            recipients: p.recipients.length,
          },
        },
      });
      return id;
    },
    { timeout: 120000 },
  );
}
