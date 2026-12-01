"use server";

import { revalidatePath } from "next/cache";
import prisma from "@/lib/prisma";
import { getReportAccess } from "@/lib/report-access";
import { businessCategoryOrder } from "@/services/BusinessCategoryService";
import { REPORT_BUSINESS_CATEGORY_SETTING, SystemSettingService } from "@/services/SystemSettingService";

export async function getReportCategorySettings() {
  const access = await getReportAccess();
  if (!access?.isAdmin) return null;
  const { category, key } = REPORT_BUSINESS_CATEGORY_SETTING;
  const [categories, savedId] = await Promise.all([
    prisma.businessCategory.findMany({
      where: access.allCategories ? {} : { id: { in: access.categoryIds } },
      orderBy: businessCategoryOrder, select: { id: true, name: true },
    }),
    SystemSettingService.get(category, key),
  ]);
  if (savedId && !access.allCategories && !access.categoryIds.includes(savedId)) return null;
  const selectedId = categories.find(item => item.id === savedId)?.id ?? "";
  return { categories, selectedId };
}

export async function saveReportCategoryAction(categoryId: string): Promise<{ error?: string; success?: boolean }> {
  const access = await getReportAccess();
  const denied = { error: "Rapor ayarını değiştirme yetkiniz yok." };
  if (!access?.isAdmin) return denied;
  if (typeof categoryId !== "string") return { error: "Geçersiz işletme kategorisi." };
  if (categoryId && !access.allCategories && !access.categoryIds.includes(categoryId)) return denied;
  const setting = REPORT_BUSINESS_CATEGORY_SETTING;
  const where = { category_key: setting };
  const result = await prisma.$transaction(async tx => {
    const current = await tx.systemSetting.findUnique({ where, select: { value: true } });
    if (current?.value && !access.allCategories && !access.categoryIds.includes(current.value)) return denied;
    if (categoryId && !await tx.businessCategory.findUnique({ where: { id: categoryId }, select: { id: true } })) {
      return { error: "Seçilen işletme kategorisi artık mevcut değil." };
    }
    await tx.systemSetting.upsert({ where, create: { ...setting, value: categoryId }, update: { value: categoryId } });
    return { success: true };
  }, { isolationLevel: "Serializable" });
  if ("success" in result) revalidatePath("/settings");
  return result;
}
