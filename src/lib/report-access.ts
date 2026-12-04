import { cache } from "react";
import type { Prisma } from "@prisma/client";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import prisma from "@/lib/prisma";
import { businessCategoryOrder } from "@/services/BusinessCategoryService";
import { categoryParameter, requireCategoryParameter, ReportInputError, type ReportPageKind } from "@/lib/report-params";
import { effectiveCategoryIds, activityOwnerScope } from "@/lib/agency-role";

export class ReportAccessError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export type ReportAccess = {
  userId: string; isAdmin: boolean; canView: boolean; canExport: boolean; canManageUsers: boolean;
  allCategories: boolean; categoryIds: string[];
  taskOwnerId?: string;
};

// Read current membership from the database, not the JWT's login-time permissions.
export async function reportAccessForUser(userId?: string): Promise<ReportAccess | null> {
  if (!userId) return null;
  const identity = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, isActive: true, categoryAllCategories:true, categoryIds:true,
    role: { select: { name: true, permissions: true, reportAllCategories: true, reportCategoryIds: true } } } });
  if (!identity?.isActive) return null;
  const role = identity.role;
  const admin = role.name === "Super Admin" || role.permissions.includes("*");
  const canView = admin || role.permissions.includes("agents:view") || role.permissions.includes("agents:edit");
  const categoryIds = effectiveCategoryIds(role, identity);
  return {
    userId: identity.id, isAdmin: admin, canView,
    canExport: canView && (admin || role.permissions.includes("agents:export")),
    canManageUsers: categoryIds === undefined && (admin || role.permissions.includes("users:manage")),
    allCategories: categoryIds === undefined,
    categoryIds: categoryIds ?? [],
    taskOwnerId: activityOwnerScope(role, identity.id, identity),
  };
}

export const getReportAccess = cache(async () => {
  const session = await auth();
  return reportAccessForUser(session?.user?.id);
});

function allowedWhere(access: ReportAccess): Prisma.BusinessCategoryWhereInput {
  return access.allCategories ? {} : { id: { in: access.categoryIds } };
}

const categoryOptions = cache(async () => {
  const access = await getReportAccess();
  if (!access?.canView) return [];
  const categories = await prisma.businessCategory.findMany({ where: allowedWhere(access), orderBy: businessCategoryOrder,
    select: { id: true, name: true, _count: { select: { agencies: { where: { status: { not: "DELETED" } } } } } } });
  return categories.map(category => ({ id: category.id, name: category.name, firms: category._count.agencies }));
});
export const getReportCategories = categoryOptions;

export async function authorizeReportCategory(access: ReportAccess | null, rawId: unknown, exportRequired = false) {
  const categoryId = requireCategoryParameter(rawId);
  if (!access) throw new ReportAccessError(401, "Oturum gerekli.");
  if (!access.canView || (exportRequired && !access.canExport)) throw new ReportAccessError(403, "Bu raporu görüntüleme veya indirme yetkiniz yok.");
  const category = await prisma.businessCategory.findFirst({ where: { AND: [{ id: categoryId }, allowedWhere(access)] }, select: { id: true, name: true } });
  if (!category) throw new ReportAccessError(403, "Kategori bulunamadı veya bu kategoriye erişim yetkiniz yok.");
  return { access, category };
}

export async function requireReportCategory(rawId: unknown, exportRequired = false) {
  // Validate presence before making any data query, including on API calls.
  requireCategoryParameter(rawId);
  return authorizeReportCategory(await getReportAccess(), rawId, exportRequired);
}

export async function reportPageSelection(rawId: unknown, kind: ReportPageKind, showNotice: boolean) {
  const [access, categories] = await Promise.all([getReportAccess(), getReportCategories()]);
  const id = categoryParameter(rawId);
  const selected = categories.find(category => category.id === id);
  if (rawId !== undefined && !selected) redirect(`/${kind}?kategoriDurum=erisim`);
  return { access, categories, selected, notice: showNotice ? "Seçili kategori silinmiş veya kategoriye erişim yetkiniz kaldırılmış. Lütfen yeniden seçim yapın." : undefined };
}

export async function requireUserManager() {
  const access = await getReportAccess();
  if (!access?.canManageUsers) throw new ReportAccessError(403, "Personel ve rol yönetimi yetkiniz yok.");
  return access;
}

export function reportApiError(error: unknown) {
  const status = error instanceof ReportInputError ? 400 : error instanceof ReportAccessError ? error.status : 500;
  const message = error instanceof ReportInputError || error instanceof ReportAccessError ? error.message : "Rapor hazırlanamadı. Lütfen tekrar deneyin.";
  return Response.json({ error: message }, { status, headers: { "Cache-Control": "private, no-store" } });
}
export const reportJson = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
