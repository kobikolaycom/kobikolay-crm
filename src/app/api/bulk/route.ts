import prisma from "@/lib/prisma";
import {
  inspectSelection,
  confirmRun,
  productionReleased,
  releaseBlockReason,
  BulkError,
  lockPolicy,
  senderCooldowns,
} from "@/services/BulkMailing";
import { changePause, recordFeedback } from "@/services/BulkWorker";
import { wakeWorker } from "@/lib/bulk/wake";
import { introductionPlan } from "@/services/AgencyIntroduction";
import { introductionWindow } from "@/lib/bulk/agency-hours";
import { scheduleIntroduction } from "@/services/agency-introduction-schedule";
import { accountLimit, dayStart, minimumIntervalSeconds, safeInterval } from "@/lib/bulk/policy";
import { validMailingWindow } from "@/lib/bulk/window";
import { checkDomain } from "@/lib/bulk/dns";
import { z } from "zod";
import { agencyActor,agencyCategory,AgencyAccessError } from "@/lib/agency-access";
import { resolveSelection } from "@/services/agency-selection";
import type { Prisma } from "@prisma/client";
import { requireCrmWrites } from "@/lib/crm-reset-maintenance";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
const policySchema = z
  .object({
    dailyLimit: z.number().int().min(1).max(100000),
    minSeconds: z.number().int().min(1).max(86400),
    maxSeconds: z.number().int().min(1).max(86400),
    startHour: z.number().int().min(0).max(23),
    startMinute: z.number().int().min(0).max(59),
    endHour: z.number().int().min(0).max(24),
    endMinute: z.number().int().min(0).max(59),
    weekends: z.boolean(),
  })
  .refine((v) => v.minSeconds <= v.maxSeconds)
  .refine(validMailingWindow);
export async function GET(req: Request) {
  const u = await agencyActor();
  if (!u) return new Response(null, { status: 401 });
  const p = await prisma.bulkPolicy.findUniqueOrThrow({ where: { id: 1 } });
  if (!u.canManageBulkSettings)
    return Response.json({
      policy: { paused: p.paused, reason: p.reason },
      released: productionReleased(),
      releaseReason: releaseBlockReason(),
      admin: false,
    }, { headers: { "Cache-Control": "private, no-store" } });
  const now = new Date(),
    attemptedAt = { gte: dayStart(now) };
  const params = new URL(req.url).searchParams;
  if (params.get("export") === "1") {
    const since = { gte: new Date(Date.now() - 30 * 86400000) };
    const rows = await prisma.bulkJob.findMany({
      where: {
        OR: [{ run: { createdAt: since } }, { attemptedAt: since }, { finishedAt: since }],
      },
      include: { run: true },
      orderBy: { id: "asc" },
    });
    const csv = (v: unknown) => {
      let s = String(v ?? "");
      if (/^[=+@\-\t\r]/.test(s)) s = "'" + s;
      return '"' + s.replaceAll('"', '""') + '"';
    };
    const lines = [
      [
        "Kayıt",
        "Başlatan",
        "Onay zamanı",
        "Kategori",
        "Şablon",
        "Seçilen hesaplar",
        "Kullanılan hesap",
        "Alıcı",
        "Deneme zamanı",
        "Sonuç zamanı",
        "Durum",
        "Açıklama",
      ],
      ...rows.map((r) => [
        r.id,
        r.run.ownerId,
        r.run.createdAt.toISOString(),
        r.run.categoryName,
        r.run.templateName,
        r.run.accountIds.join(", "),
        r.sender,
        r.email,
        r.attemptedAt?.toISOString(),
        r.finishedAt?.toISOString(),
        r.state,
        r.detail,
      ]),
    ];
    return new Response(
      "\uFEFF" + lines.map((l) => l.map(csv).join(";")).join("\r\n"),
      {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="mail-denetimi.csv"',
          "Cache-Control": "no-store",
        },
      },
    );
  }
  const [
    sent,
    queued,
    used,
    accounts,
    categories,
    accountCounts,
    categoryCounts,
    errors,
    audits,
    legacyPending,
  ] = await Promise.all([
    prisma.bulkJob.count({ where: { attemptedAt, state: "SENT" } }),
    prisma.bulkJob.count({ where: { state: "QUEUED" } }),
    prisma.bulkJob.count({ where: { attemptedAt } }),
    prisma.smtpAccount.findMany({
      select: {
        id: true,
        name: true,
        dailyLimit: true,
        warmStarted: true,
        lastBulkAt: true,
      },
    }),
    prisma.businessCategory.findMany({ select: { id: true, name: true } }),
    prisma.bulkJob.groupBy({
      by: ["accountId"],
      where: { attemptedAt },
      _count: true,
    }),
    prisma.bulkJob.groupBy({
      by: ["categoryId"],
      where: { attemptedAt },
      _count: true,
    }),
    prisma.bulkJob.findMany({
      where: {
        state: { in: ["ERROR", "BOUNCED", "COMPLAINT", "REJECTED", "SKIPPED"] },
      },
      select: { id: true, email: true, detail: true, state: true },
      orderBy: { finishedAt: "desc" },
      take: 10,
    }),
    prisma.bulkAudit.findMany({ orderBy: { createdAt: "desc" }, take: 20 }),
    prisma.campaign.count({ where: { status: "SENDING" } }),
  ]);
  const plan=await introductionPlan(prisma);
  const slot=plan && introductionWindow(now,plan.first,plan.last,plan.daily1020);
  const intro=plan && {
    first:plan.first, last:plan.last, daily1020:plan.daily1020 ?? false,
    heldUntil:(await senderCooldowns(prisma,now,plan.accountId)).get(plan.accountId) ?? null,
    count:await prisma.bulkJob.count({where:{runId:"intro-am-"+new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Istanbul"}).format(now),attemptedAt}}),
    limit:slot?.limit ?? 0,
  };
  return Response.json(
    {
      admin: true, intro,
      released: productionReleased(),
      releaseReason: releaseBlockReason(),
      policy: { ...p, ...safeInterval(p.minSeconds, p.maxSeconds) },
      sent,
      queued,
      used,
      legacyPending,
      errors,
      audits,
      accounts: accounts.map((a) => ({
        name: a.name,
        used: accountCounts.find((g) => g.accountId === a.id)?._count || 0,
        limit: accountLimit(a, now, plan?.accountId===a.id),
      })),
      categories: categories.map((c) => ({
        name: c.name,
        used: categoryCounts.find((g) => g.categoryId === c.id)?._count || 0,
        limit: plan?.categoryId===c.id ? 250 : 150,
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
export async function POST(req: Request) {
  const u = await agencyActor();
  if (!u) return new Response(null, { status: 401 });
  try {
    const data = await req.json();
    if (data.action === "pause") {
      await changePause(u.id, true);
      return Response.json({ ok: true });
    }
    if (!u.canView || !u.canMail)
      return Response.json(
        { error: "Gönderim yetkisi gerekli." },
        { status: 403 },
      );
    if (["preview", "confirm"].includes(data.action)) {
      await agencyCategory(u, data.categoryId);
      const resolveIds = data.workspaceSelection ? async (tx: Prisma.TransactionClient) =>
        (await resolveSelection(u,data.categoryId,data.workspaceSelection,tx)).ids : undefined;
      if (data.action === "preview") {
        const approved=resolveIds ? {...data,ids:await resolveIds(prisma)} : data;
        if (Array.isArray(approved.ids) && approved.ids.length === 0)
          throw new BulkError("Seçiminizde işletme kalmadı. İşletme listesini güncelleyin.");
        const p = await inspectSelection(
          prisma,
          approved,
          u.id,
        );
        return Response.json({
          categoryName:p.categoryName,templateName:p.templateName,senderLabel:p.senderLabel,signature:p.signature,
          schedule:p.schedule,today:p.today,backlog:p.backlog,limitReached:p.limitReached,
          recipientCount:p.recipients.length,warningCount:p.warnings.length,
          selectedCount:p.selectedCount,validEmailCount:p.validEmailCount,
          recipients:p.recipients.slice(0,100),warnings:p.warnings.slice(0,100),
          enabled:
            productionReleased() &&
            !(await prisma.bulkPolicy.findUniqueOrThrow({ where: { id: 1 } }))
              .paused,
        });
      }
      await requireCrmWrites();
      const id = await confirmRun(data, u.id, data.id, data.signature,resolveIds);
      await wakeWorker();
      return Response.json({ id });
    }
    if (!u.canManageBulkSettings) return new Response(null, { status: 403 });
    if (data.action === "resume") {
      const blocked = releaseBlockReason();
      if (blocked) throw new BulkError(blocked);
      const accounts = await prisma.smtpAccount.findMany({
        where: { active: true,systemRole:null,categories:{some:{}} },
        select: { fromEmail: true, dkimSelector: true, security: true },
      });
      if (
        !(
          await Promise.all(
            accounts.filter(a=>process.env.VERCEL_ENV!=="production" || ["TLS","STARTTLS"].includes(a.security))
              .map((a) => checkDomain(a.fromEmail, a.dkimSelector)),
          )
        ).some(Boolean)
      )
        throw new BulkError(
          "Devam etmek için şifreli ve alan adı doğrulanmış etkin bir SMTP hesabı gerekli.",
        );
      await changePause(u.id, false);
      await scheduleIntroduction();
      await wakeWorker();
    } else if (data.action === "policy") {
      if (!data.settings || !validMailingWindow(data.settings))
        throw new BulkError("Bitiş saati başlangıçtan sonra olmalıdır. Türkiye saatiyle 00:00–24:00 aralığını kullanın.");
      const settings = policySchema.parse(data.settings);
      if (settings.minSeconds < minimumIntervalSeconds)
        throw new BulkError(`Gönderimler arasında en az ${minimumIntervalSeconds} saniye olmalı.`);
      await prisma.$transaction(async (tx) => {
        await lockPolicy(tx);
        const before = await tx.bulkPolicy.findUniqueOrThrow({
          where: { id: 1 },
        });
        await tx.bulkPolicy.update({ where: { id: 1 }, data: settings });
        await tx.bulkAudit.create({
          data: {
            actor: u.id,
            action: "POLICY",
            detail: { before: policySchema.parse(before), after: settings },
          },
        });
      });
    } else if (data.action === "feedback")
      await recordFeedback(
        u.id,
        data.email,
        data.kind,
        data.jobId || undefined,
      );
    else return new Response(null, { status: 400 });
    return Response.json({ ok: true });
  } catch (e) {
    if (e instanceof AgencyAccessError) return Response.json({error:e.message},{status:e.status});
    return Response.json(
      {
        error:
          e instanceof BulkError
            ? e.message
            : "İşlem tamamlanamadı. Değerleri ve güncel kuyruk durumunu kontrol edin.",
      },
      { status: 409 },
    );
  }
}
