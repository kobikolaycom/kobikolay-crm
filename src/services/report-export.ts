import { excelDownloadStream } from "@/lib/excel-transfer";
import prisma from "@/lib/prisma";
import { Prisma, ReportExportKind } from "@prisma/client";
import { authorizeReportCategory, reportAccessForUser, ReportAccessError, type ReportAccess } from "@/lib/report-access";
import { emptyReportFilters, parseHistoryParams, ReportInputError, type ReportFilters, type ReportKind } from "@/lib/report-params";
import { createReportWorkbook } from "./report-workbook";

const ttl = 60 * 60 * 1000; // Ephemeral private download; the CRM source records are never changed.
const maxRun = 5 * 60 * 1000;
const publicFields = { id: true, categoryId: true, kind: true, status: true, expectedRows: true, rowCount: true, error: true, expiresAt: true } as const;

function assertExportScope(access: ReportAccess, filters: Prisma.JsonValue) {
  const stored = filters && typeof filters === "object" && !Array.isArray(filters) ? filters.taskOwnerId : undefined;
  if(stored !== (access.taskOwnerId ?? null)) throw new ReportAccessError(403,"Rapor yetkiniz değişmiş. Excel dosyasını yeniden hazırlayın.");
}

export async function removeExpiredReportExports() {
  return prisma.reportExport.deleteMany({ where: { expiresAt: { lt: new Date() } } });
}

export async function queueReportExport(access: ReportAccess, categoryId: string, kind: ReportKind, filters: ReportFilters, expectedRows: number) {
  const now = new Date();
  const persistedKind = kind === "dashboard" ? ReportExportKind.DASHBOARD : ReportExportKind.ACTIVITIES;
  const scopedFilters = {...filters,taskOwnerId:access.taskOwnerId??null};
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${'report-export:' + access.userId}))`;
    // Only expired generated reports are removed; no business or communication records are touched.
    await tx.reportExport.deleteMany({ where: { ownerId: access.userId, expiresAt: { lt: now } } });
    await tx.reportExport.updateMany({ where: { ownerId: access.userId, status: "RUNNING", startedAt: { lt: new Date(now.getTime() - maxRun) } }, data: { status: "FAILED", error: "Hazırlama süresi doldu. Tekrar deneyin." } });
    const existing = await tx.reportExport.findFirst({ where: { ownerId: access.userId, categoryId, kind: persistedKind, expectedRows,
      status: { in: ["QUEUED", "RUNNING", "READY"] }, filters: { equals: scopedFilters }, expiresAt: { gt: now }, createdAt: { gte: new Date(now.getTime() - 30_000) } }, select: publicFields });
    if (existing) return existing;
    if (await tx.reportExport.count({ where: { ownerId: access.userId, status: { in: ["QUEUED", "RUNNING"] }, expiresAt: { gt: now } } }) >= 2) {
      throw new ReportAccessError(429, "Hazırlanmakta olan iki Excel dosyanız var. Tamamlandıktan sonra tekrar deneyin.");
    }
    return tx.reportExport.create({ data: { ownerId: access.userId, categoryId, kind: persistedKind, expectedRows,
      filters: scopedFilters, expiresAt: new Date(now.getTime() + ttl) }, select: publicFields });
  });
}

export async function generateReportExport(id: string, ownerId: string, categoryId: string) {
  const start = new Date();
  const claim = await prisma.reportExport.updateMany({ where: { id, ownerId, categoryId, status: "QUEUED", expiresAt: { gt: start } }, data: { status: "RUNNING", startedAt: start } });
  if (!claim.count) return;
  try {
    const { category, access } = await authorizeReportCategory(await reportAccessForUser(ownerId), categoryId, true);
    const job = await prisma.reportExport.findFirstOrThrow({ where: { id, ownerId, categoryId, status: "RUNNING" }, select: { kind: true, filters: true, createdAt: true, expectedRows: true } });
    assertExportScope(access,job.filters);
    const kind: ReportKind = job.kind === "DASHBOARD" ? "dashboard" : "activities";
    const parsed = parseHistoryParams(job.filters as Record<string, unknown>, true);
    const filters: ReportFilters = kind === "dashboard" ? emptyReportFilters : { period: parsed.period, type: parsed.type, representativeId: parsed.representativeId };
    const result = await prisma.$transaction(tx => createReportWorkbook(tx, category, kind, filters, job.expectedRows, job.createdAt, access.taskOwnerId,access.userId),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 180_000 });
    // If permissions were changed while generating the document, never publish it.
    const current = await authorizeReportCategory(await reportAccessForUser(ownerId), categoryId, true);
    assertExportScope(current.access,job.filters);
    await prisma.reportExport.updateMany({ where: { id, ownerId, categoryId, status: "RUNNING", expiresAt: { gt: new Date() } },
      data: { status: "READY", file: result.bytes, rowCount: result.rowCount } });
  } catch (error) {
    const message = error instanceof ReportInputError || error instanceof ReportAccessError ? error.message : "Excel hazırlanamadı. Lütfen yeniden deneyin.";
    await prisma.reportExport.updateMany({ where: { id, ownerId, categoryId, status: "RUNNING" }, data: { status: "FAILED", error: message, file: null } });
  }
}

export async function reportExportStatus(access: ReportAccess, categoryId: string, id: string) {
  const row = await prisma.reportExport.findFirst({ where: { id, ownerId: access.userId, categoryId, expiresAt: { gt: new Date() } }, select: { ...publicFields, startedAt: true, filters:true } });
  if (!row) throw new ReportAccessError(404, "Excel hazırlama kaydı bulunamadı ya da süresi doldu.");
  const { filters, ...job }=row;
  assertExportScope(access,filters);
  if (job.status === "RUNNING" && job.startedAt && Date.now() - job.startedAt.getTime() > maxRun) {
    const error = "Hazırlama süresi doldu. Tekrar deneyin.";
    await prisma.reportExport.updateMany({ where: { id, ownerId: access.userId, categoryId, status: "RUNNING" }, data: { status: "FAILED", error } });
    return { ...job, status: "FAILED" as const, error };
  }
  return job;
}

export async function downloadReportExport(access: ReportAccess, categoryId: string, id: string) {
  const job = await prisma.reportExport.findFirst({ where: { id, ownerId: access.userId, categoryId, status: "READY", expiresAt: { gt: new Date() } }, select: { file: true, kind: true, rowCount: true, filters:true } });
  if (!job?.file) throw new ReportAccessError(404, "Hazır Excel dosyası bulunamadı ya da süresi doldu.");
  assertExportScope(access,job.filters);
  const filename = job.kind === "DASHBOARD" ? "dashboard-kategori.xlsx" : "islem-gecmisi-kategori.xlsx";
  return new Response(excelDownloadStream(job.file), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "X-Report-Row-Count": String(job.rowCount ?? 0) } });
}
