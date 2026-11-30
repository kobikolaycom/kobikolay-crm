"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import prisma from "@/lib/prisma";
import { businessCategoryOrder } from "@/services/BusinessCategoryService";
import { REPORT_BUSINESS_CATEGORY_SETTING, SystemSettingService } from "@/services/SystemSettingService";

async function canEditReportSettings() {
  const session = await auth();
  const user = session?.user;
  return Boolean(user && user.isActive !== false && (user.role === "Super Admin" || user.permissions?.includes("*")));
}

export async function getReportCategorySettings() {
  if (!(await canEditReportSettings())) return null;
  const { category, key } = REPORT_BUSINESS_CATEGORY_SETTING;
  const [categories, savedId] = await Promise.all([
    prisma.businessCategory.findMany({ orderBy: businessCategoryOrder, select: { id: true, name: true } }),
    SystemSettingService.get(category, key),
  ]);
  const selectedId = categories.find(item => item.id === savedId)?.id ?? "";
  return { categories, selectedId };
}

export async function saveReportCategoryAction(categoryId: string) {
  if (!(await canEditReportSettings())) return { error: "Rapor ayarını değiştirme yetkiniz yok." };
  if (typeof categoryId !== "string") return { error: "Geçersiz işletme kategorisi." };
  if (categoryId) {
    const category = await prisma.businessCategory.findUnique({ where: { id: categoryId }, select: { id: true } });
    if (!category) return { error: "Seçilen işletme kategorisi artık mevcut değil." };
  }

  const { category, key } = REPORT_BUSINESS_CATEGORY_SETTING;
  await SystemSettingService.saveCategory(category, [{ key, value: categoryId }]);
  revalidatePath("/settings");
  return { success: true };
}
