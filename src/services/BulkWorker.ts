import { reserveIntroduction, recheckIntroduction } from "./AgencyIntroduction";
import { introductionDelay } from "@/lib/bulk/agency-hours";
import { crmResetPaused } from "@/lib/crm-reset-maintenance";
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { BulkError, lockPolicy, productionReleased, releaseBlockReason, repeatedAddressReason, usedTemplateAddresses, earliestAfterLastAttempt, senderCooldowns, quotaCooldownMs } from "./BulkMailing";
import {
  accountLimit,
  categoryLimit,
  interval,
  dayStart,
  windowStart,
  recipientProblem,
} from "@/lib/bulk/policy";
import { checkDomain } from "@/lib/bulk/dns";
import { mailingRateRisk, permanentRecipientPrefix } from "@/lib/bulk/smtp-rejection";
import { EmailTemplateService, mailingTemplateTypes } from "./EmailTemplateService";
import { MailService, MailDeliveryError } from "./MailService";
import { getBaseUrl } from "@/lib/utils";
import { trackDemoLink } from "@/lib/demo-link";
import { renderBulkEmail, renderBulkText, unsubscribeLinks } from "@/lib/bulk/email";
import { categoryMailBrand } from "@/lib/category-mail-brand";
import { bulkMessageId, parseBulkMessageId } from "@/lib/bulk/message-id";
import { mayDispatchToCategory } from "@/lib/agency-role";
import { singleSenderMatches } from "@/lib/integrations/smtp-assignment";

type Tx = Prisma.TransactionClient;
async function pause(tx: Tx, actor: string, reason: string) {
  await tx.bulkPolicy.update({
    where: { id: 1 },
    data: { paused: true, reason },
  });
  await tx.bulkAudit.create({
    data: { actor, action: "PAUSED", detail: { reason } },
  });
}
// A worker has a 60-second lifetime. A two-minute-old reservation can no longer
// be in an active invocation, but its remote SMTP result may still be unknown.
async function finishExpiredAttempt(tx: Tx, now: Date) {
  return tx.bulkJob.updateMany({
    where: { state: "DISPATCHING", attemptedAt: { lte: new Date(+now - 120000) } },
    data: { state: "ERROR", finishedAt: now, detail: "SMTP teslimi belirsiz. Tekrar denenmeyecek." },
  });
}
export async function changePause(actor: string, paused: boolean) {
  await prisma.$transaction(async (tx) => {
    await lockPolicy(tx);
    if (paused) return pause(tx, actor, "Kullanıcı durdurdu");
    const blocked = releaseBlockReason();
    if (blocked) throw new BulkError(blocked);
    await finishExpiredAttempt(tx, new Date());
    if (await tx.bulkJob.count({ where: { state: "DISPATCHING" } }))
      throw new BulkError(
        "Teslimi belirsiz alıcıyı sağlayıcı kaydıyla doğrulayın.",
      );
    await tx.bulkPolicy.update({
      where: { id: 1 },
      data: { paused: false, reason: "" },
    });
    await tx.bulkAudit.create({
      data: { actor, action: "RESUMED", detail: {} },
    });
  });
}
async function rateGuard(tx: Tx, accountId?: string | null, checkUnknown = true) {
  const history = (id?: string) => tx.bulkJob.findMany({
    where: {
      attemptedAt: { not: null },
      state: { notIn: ["DISPATCHING", "SKIPPED"] },
      quotaAttempt: "",
      ...(id ? { accountId: id } : {}),
    },
    orderBy: [{ attemptedAt: "desc" }, { id: "desc" }],
    take: 50,
    select: { state: true, detail: true },
  });
  const all = await history();
  const byAccount = accountId ? await history(accountId) : [];
  const allRisk = mailingRateRisk(all, checkUnknown);
  const accountRisk = mailingRateRisk(byAccount, checkUnknown);
  const risk = allRisk || accountRisk;
  if (risk) {
    const recent = allRisk ? all : byAccount;
    await pause(tx, "system", "Son " + recent.length + " denemede " +
      (risk === "unknown" ? "belirsiz ret ve geri dönüş oranı %5 üzerinde." : "toplam ret ve geri dönüş oranı %10 üzerinde."));
  }
}
export async function recordFeedback(
  actor: string,
  email: string,
  kind: string,
  jobId?: string,
  messageId?: string,
) {
  email = email.trim().toLowerCase();
  if (
    !["REJECTED", "BOUNCED", "COMPLAINT"].includes(kind) ||
    !email.includes("@")
  )
    throw new BulkError("Bildirim geçersiz.");
  const reference = messageId === undefined ? null : parseBulkMessageId(messageId);
  if (messageId !== undefined && (!reference || (jobId && jobId !== reference.jobId)))
    throw new BulkError("E-posta ileti kimliği gönderim kaydıyla eşleşmedi.");
  const targetId = reference?.jobId || jobId;
  await prisma.$transaction(async (tx) => {
    await lockPolicy(tx);
    const matches = await tx.bulkJob.findMany({
      where: { ...(targetId ? { id: targetId } : { email }), attemptedAt: { not: null } },
      select: { id: true, state: true, email: true, sender: true, accountId: true },
      take: 2,
    });
    const job = matches.length === 1 ? matches[0] : null;
    if (targetId && (!job || job.email.trim().toLowerCase() !== email))
      throw new BulkError("Adres ve gönderim kaydı eşleşmedi.");
    if (reference && (!job?.sender || bulkMessageId(job.id, job.sender) !== reference.canonical))
      throw new BulkError("E-posta ileti kimliği gönderim kaydıyla eşleşmedi.");
    if (job && job.state !== kind && job.state !== "COMPLAINT") {
      await tx.bulkJob.update({
        where: { id: job.id },
        data: { state: kind, detail: "Sağlayıcı bildirimi", finishedAt: new Date() },
      });
    }
    await tx.bulkSuppression.upsert({
      where: { email },
      create: { email, reason: kind },
      update: { reason: kind },
    });
    await tx.bulkAudit.create({
      data: { actor, action: kind, detail: { email, jobId: job?.id || null } },
    });
    if (kind === "COMPLAINT") await pause(tx, actor, "Spam şikâyeti");
    else if (matches.length > 1)
      await pause(tx, actor, "Geri bildirim birden fazla gönderimle eşleşti. Gönderim numarasıyla doğrulayın.");
    else await rateGuard(tx, job?.accountId);
  });
}


async function reserve(now: Date, automatic: boolean) {
  return prisma.$transaction(
    async (tx) => {
      await lockPolicy(tx);
      const p = await tx.bulkPolicy.findUniqueOrThrow({ where: { id: 1 } });
      if (p.paused) return { delay: null };
      const running = await tx.bulkJob.findFirst({
        where: { state: "DISPATCHING" },
      });
      if (running) {
        if (now.getTime() - running.attemptedAt!.getTime() > 120000) {
          await finishExpiredAttempt(tx, now);
          await pause(
            tx,
            "system",
            "SMTP teslimi belirsiz. Sağlayıcı kaydı gerekli.",
          );
          return { delay: null };
        }
        return { delay: 60 };
      }
      if (automatic) return reserveIntroduction(tx, now, p);
      if (!(await tx.bulkJob.count({ where: { state: "QUEUED" } })))
        return { delay: null };
      const attemptedAt = { gte: dayStart(now) };
      const [earliestAttempt, global, cat, byAccount] = await Promise.all([
        earliestAfterLastAttempt(tx),
        tx.bulkJob.count({ where: { attemptedAt } }),
        tx.bulkJob.groupBy({
          by: ["categoryId"],
          where: { attemptedAt },
          _count: true,
        }),
        tx.bulkJob.groupBy({
          by: ["accountId"],
          where: { attemptedAt },
          _count: true,
        }),
      ]);
      const tomorrow = windowStart(new Date(+dayStart(now) + 86400000), p);
      const next = windowStart(
        new Date(
          Math.max(
            +now,
            earliestAttempt,
            +(p.nextAt || now),
            global >= p.dailyLimit ? +tomorrow : 0,
          ),
        ),
        p,
      );
      if (next > now) return { delay: Math.ceil((+next - +now) / 1000) };
      const accounts = await tx.smtpAccount.findMany({
        where: { active: true, systemRole:null, categories:{some:{}} },
        select: {
          id: true,
          categories:{select:{id:true}},
          name: true,
          fromEmail: true,
          dailyLimit: true,
          lastBulkAt: true,
          warmStarted: true,
        },
        orderBy: [
          { lastBulkAt: { sort: "asc", nulls: "first" } },
          { id: "asc" },
        ],
      });
      const held = await senderCooldowns(tx, now);
      const available = accounts.filter(
        (a) => !held.has(a.id) &&
          (byAccount.find((g) => g.accountId === a.id)?._count || 0) <
          accountLimit(a, now),
      );
      const job = await tx.bulkJob.findFirst({
        where: {
          state: "QUEUED",
          categoryId: {
            notIn: cat
              .filter((g) => g._count >= categoryLimit)
              .map((g) => g.categoryId),
          },
          OR: available.flatMap(a=>a.categories.map(c=>({AND:[{categoryId:c.id},{run:{categoryId:c.id,accountIds:{equals:[a.id]}}}]}))),
        },
        include: { run: true },
        orderBy: [{ run: { createdAt: "asc" } }, { id: "asc" }],
      });
      if (!job) return { delay: Math.ceil((+tomorrow - +now) / 1000) };
      const account = available.find((a) => a.categories.some(c=>c.id===job.categoryId) && singleSenderMatches(a.id,job.run.accountIds))!;
      await tx.bulkJob.update({
        where: { id: job.id },
        data: {
          state: "DISPATCHING",
          attemptedAt: now,
          accountId: account.id,
          sender: account.name + " <" + account.fromEmail + ">",
        },
      });
      await tx.smtpAccount.update({
        where: { id: account.id },
        data: {
          lastBulkAt: now,
          warmStarted:
            !account.warmStarted ||
            !account.lastBulkAt ||
            +now - +account.lastBulkAt >= 30 * 86400000
              ? now
              : account.warmStarted,
        },
      });
      await tx.bulkPolicy.update({
        where: { id: 1 },
        data: {
          nextAt: new Date(+now + interval(p.minSeconds, p.maxSeconds) * 1000),
        },
      });
      return { job, accountId: account.id, messageSender: account.fromEmail };
    },
    { timeout: 20000 },
  );
}

export async function workOne(
  clock = () => new Date(),
  verify = checkDomain,
  automatic = false,
): Promise<number | null> {
  if (!productionReleased() || (automatic && await crmResetPaused())) return null;
  const claim = await reserve(clock(), automatic);
  if (!claim.job) return claim.delay ?? null;
  const { accountId } = claim;
  const job = { ...claim.job, email: claim.job.email.trim().toLowerCase() };
  // Keep the claim committed even if the function dies after SMTP acceptance.
  // A duplicate callback must never transmit an indeterminate delivery again.
  const sender = await prisma.smtpAccount.findFirst({
    where: { id: accountId,active:true,systemRole:null,categories:{some:{id:job.categoryId}} },
    select: { fromEmail: true, dkimSelector: true },
  });
  const validDns =
    sender && (await verify(sender.fromEmail, sender.dkimSelector));
  const preflight = await prisma.$transaction(
    async (tx) => {
      await lockPolicy(tx);
      const p = await tx.bulkPolicy.findUniqueOrThrow({ where: { id: 1 } });
      if (p.paused || (!automatic && +windowStart(clock(), p) > +clock())) {
        await tx.bulkJob.update({
          where: { id: job.id },
          data: {
            state: automatic ? "SKIPPED" : "QUEUED",
            attemptedAt: null,
            accountId: null,
            sender: null,
          },
        });
        return p.paused ? null : 60;
      }
      const [usedAddresses, account, business, blocked, owner, template] = await Promise.all([
        usedTemplateAddresses(tx, job.templateId, [job.email], job.id),
        tx.smtpAccount.findFirst({ where: { id: accountId, active: true,systemRole:null,categories:{some:{id:job.categoryId}} } }),
        tx.agency.findFirst({
          where: {
            id: job.agencyId,
            categoryId: job.categoryId,
            isUnsubscribed: false,
            status: { not: "DELETED" },
          },
          include: { contacts: { select: { email: true } }, category:{select:{name:true,mailBrand:true}} },
        }),
        tx.bulkSuppression.findUnique({ where: { email: job.email } }),
        tx.user.findUnique({
          where: { id: job.run.ownerId },
          include: { role: true },
        }),
        tx.emailTemplate.findFirst({
          where: { id: job.templateId, categoryId: job.categoryId, category: { in: mailingTemplateTypes } },
        }),
      ]);
      let detail = "";
      let state = "SENT";
      if (automatic && !(await recheckIntroduction(tx,clock(),job,template?.updatedAt,account?.fromEmail,account?.replyTo))) {
        await tx.bulkJob.update({where:{id:job.id},data:{state:"SKIPPED",detail:"Otomatik gönderim planı veya alıcı değişti.",attemptedAt:null,finishedAt:clock()}});
        return 60;
      }
      if (!owner?.isActive || !mayDispatchToCategory(owner.role, job.categoryId, owner))
        detail = "Başlatma yetkisi kaldırıldı.";
      else if (
        !business ||
        !template ||
        blocked ||
        !business.contacts.some(
          (c) => c.email?.trim().toLowerCase() === job.email,
        )
      )
        detail = "Alıcı, şablon veya ret kaydı değişti.";
      else if (usedAddresses.has(job.email))
        detail = repeatedAddressReason;
      else
        detail =
          recipientProblem(
            job.run.subject + " " + job.run.content,
            business,
            job.email,
          ) || "";
      if (detail) state = "SKIPPED";
      else if (
        !account || !singleSenderMatches(accountId,job.run.accountIds) || job.run.categoryId!==job.categoryId ||
        (process.env.VERCEL_ENV === "production" && !["TLS", "STARTTLS"].includes(account.security)) ||
        !validDns ||
        account.fromEmail !== sender?.fromEmail ||
        account.dkimSelector !== sender?.dkimSelector
      ) {
        await pause(
          tx,
          "system",
          "Kategori göndericisi etkin değil, atama değişti veya SMTP/DNS doğrulaması başarısız.",
        );
        await tx.bulkJob.update({
          where: { id: job.id },
          data: {
            state: automatic ? "SKIPPED" : "QUEUED",
            attemptedAt: null,
            accountId: null,
            sender: null,
          },
        });
        return null;
      }
      if (state === "SKIPPED") {
        await tx.bulkJob.update({
          where: { id: job.id },
          data: { state, detail, finishedAt: clock(), attemptedAt: null },
        });
        return 1;
      }
      return { account: account!, business: business! };
    },
    { timeout: 18000, maxWait: 10000 },
  );
  if (preflight === null || typeof preflight === "number") return preflight;
  const { account, business } = preflight;
  const subject = EmailTemplateService.parseTemplate(
    job.run.subject || job.run.templateName,
    business,
  );
  const body = EmailTemplateService.parseTemplate(job.run.content, business);
  const links = unsubscribeLinks(getBaseUrl(), business.unsubscribeToken!, job.id);
  const demo = trackDemoLink(body, getBaseUrl());
  const brand = categoryMailBrand(business.category ?? {name:job.run.categoryName});
  // The campaign's approved contact is its Reply-To. Keep the authenticated
  // sender and Message-ID unchanged, including for a shared SMTP account.
  const contact = (automatic || brand.href === "https://acentemuhasebe.com")
    ? account.replyTo?.trim() || account.fromEmail : account.fromEmail;
  const html = renderBulkEmail(demo.html, account.fromName, contact, links.visible, brand);
  const log = await prisma.mailLog.create({
    data: {
      // Each job has at most one dispatch. Keep the public tracking token independent of the job ID.
      ...(demo.trackingId ? { id: "bulk-" + job.id, trackingId: demo.trackingId } : {}),
      agencyId: job.agencyId,
      sentById: job.run.ownerId,
      subject,
      content: body,
      status: "PENDING",
    },
  });
  let failure: MailDeliveryError | null = null;
  try {
    await MailService.sendEmail({
      to: job.email,
      accountId,
      categoryId: job.categoryId,
      messageId: bulkMessageId(job.id, claim.messageSender),
      mailLogId: log.id,
      subject,
      text: renderBulkText(demo.textUrl ? body + "\n\nDemo formu " + demo.textUrl : body,
        account.fromName, contact, links.visible),
      unsubscribeUrl: links.oneClick,
      html:
        html +
        '<img alt="" width="1" height="1" src="' +
        getBaseUrl() +
        "/api/track?type=open&amp;tid=" +
        encodeURIComponent(log.trackingId || "") +
        '">',
    });
  } catch (e) {
    failure =
      e instanceof MailDeliveryError
        ? e
        : new MailDeliveryError("Teslim doğrulanamadı.");
  }
  return prisma.$transaction(
    async (tx) => {
      await lockPolicy(tx);
      const p = await tx.bulkPolicy.findUniqueOrThrow({ where: { id: 1 } });
      const state = failure
        ? failure.rejected
          ? "REJECTED"
          : "ERROR"
        : "SENT";
      const quota = state === "REJECTED" && failure?.senderQuota === true && failure.retrySafe && !failure.spam;
      const detail = failure?.message || "";
      if (failure?.spam || state === "ERROR")
        await pause(tx, "system", failure?.spam ? "SMTP spam/politika veya gönderici sınırı reddi." : detail);
      if (state === "REJECTED" && !quota && !failure?.spam)
        await tx.bulkSuppression.upsert({
          where: { email: job.email },
          create: { email: job.email, reason: state },
          update: { reason: state },
        });
      await tx.mailLog.update({
        where: { id: log.id },
        data: {
          status: state === "SENT" ? "SENT" : "FAILED",
          sentAt: state === "SENT" ? clock() : null,
          errorMessage: detail || null,
        },
      });
      const finishedAt = clock();
      const closed = await tx.bulkJob.updateMany({
        where: { id: job.id, state: "DISPATCHING" },
        data: { state, detail, finishedAt, ...(quota ? { quotaAttempt: job.id } : {}) },
      });
      if (quota && closed.count === 1) {
        await tx.bulkAudit.create({ data: {
          actor: "system", action: "SENDER_QUOTA",
          detail: { jobId: job.id, accountId, until: new Date(+finishedAt + quotaCooldownMs).toISOString() },
        } });
        // No retry loop. A later scheduled tick rechecks the sender, eligibility
        // and all global stops under the policy lock before creating a new job.
        return null;
      }
      if (state === "SENT") {
        await tx.agency.updateMany({
          where: { id: job.agencyId },
          data: { lastInteractionAt: clock() },
        });
        await tx.agency.updateMany({
          where: { id: job.agencyId, representativeId: null },
          data: { representativeId: job.run.ownerId },
        });
      }
      // Re-check the rolling thresholds on a new rejection or provider feedback,
      // not on a successful delivery after the operator reviewed and resumed.
      // A successful result cannot raise a rolling rejection rate. Retain all
      // historical attempts so the next adverse result still sees them.
      if (!p.paused && !failure?.spam && !quota && state === "REJECTED")
        await rateGuard(tx, accountId, !detail.startsWith(permanentRecipientPrefix));
      const delay = automatic
        ? Math.max(p.minSeconds, introductionDelay(await tx.bulkJob.count({where:{runId:job.runId,attemptedAt:{not:null}}})))
        : interval(p.minSeconds, p.maxSeconds);
      await tx.bulkPolicy.update({
        where: { id: 1 },
        data: { nextAt: new Date(+clock() + delay * 1000) },
      });
      return delay;
    },
    { timeout: 55000, maxWait: 10000 },
  );
}
