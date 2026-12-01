"use server";

import { errorMessage } from "@/lib/utils";
import prisma from "@/lib/prisma";
import { getReportAccess } from "@/lib/report-access";
import { crmBlobToken } from "@/lib/crm-blob";
import { put, del } from "@vercel/blob";
import { revalidatePath } from "next/cache";
import { crmResetPaused, crmResetMessage } from "@/lib/crm-reset-maintenance";

async function mayManageLogo(categoryId?: string) {
  const access = await getReportAccess();
  if (!access?.isAdmin) return false;
  if (categoryId === undefined) return access.allCategories;
  return typeof categoryId === "string" && categoryId.trim().length > 0 &&
    (access.allCategories || access.categoryIds.includes(categoryId));
}

export async function getLogoAction(): Promise<string | null> {
  if (!await mayManageLogo()) return null;
  try {
    const setting = await prisma.systemSetting.findUnique({
      where: { category_key: { category: "corporate", key: "logo_url" } },
    });
    return setting?.value || null;
  } catch {
    return null;
  }
}

export async function uploadLogoAction(formData: FormData, categoryId?: string): Promise<{ success: boolean; url?: string; error?: string }> {
  if (!await mayManageLogo(categoryId)) return { success: false, error: "Bu logoyu yönetme yetkiniz yok." };
  if (await crmResetPaused()) return { success: false, error: crmResetMessage };

  const file = formData.get("logo") as File;
  if (!file || file.size === 0) {
    return { success: false, error: "Lütfen bir dosya seçin" };
  }

  // Validate file type
  const allowed = ["image/png", "image/jpeg", "image/svg+xml", "image/webp"];
  if (!allowed.includes(file.type)) {
    return { success: false, error: "Sadece PNG, JPG, SVG veya WebP dosyaları yüklenebilir" };
  }

  // Max 2MB
  if (file.size > 2 * 1024 * 1024) {
    return { success: false, error: "Dosya boyutu en fazla 2MB olabilir" };
  }

  try {
    const previous = categoryId
      ? (await prisma.businessCategory.findUniqueOrThrow({ where: { id: categoryId }, select: { logoUrl: true } })).logoUrl
      : await getLogoAction();

    // Upload new logo
    const blob = await put(`crm-yeni/corporate/logo-${Date.now()}.${file.type.split("/")[1]}`, file, {
      access: "public", addRandomSuffix: true, token: crmBlobToken(),
    });

    if (categoryId) {
      await prisma.businessCategory.update({ where: { id: categoryId }, data: { logoUrl: blob.url } });
    } else await prisma.systemSetting.upsert({
      where: { category_key: { category: "corporate", key: "logo_url" } },
      create: { category: "corporate", key: "logo_url", value: blob.url },
      update: { value: blob.url },
    });

    revalidatePath("/", "layout");
    revalidatePath("/settings/corporate");
    revalidatePath("/dashboard");
    if (previous) await del(previous, { token: crmBlobToken() }).catch(() => {});
    return { success: true, url: blob.url };
  } catch (error) {
    console.error("Logo yükleme hatası:", error);
    return { success: false, error: errorMessage(error, "Logo yüklenirken bir hata oluştu") };
  }
}

export async function deleteLogoAction(categoryId?: string): Promise<{ success: boolean; error?: string }> {
  if (!await mayManageLogo(categoryId)) return { success: false, error: "Bu logoyu yönetme yetkiniz yok." };
  if (await crmResetPaused()) return { success: false, error: crmResetMessage };

  try {
    const previous = categoryId
      ? (await prisma.businessCategory.findUniqueOrThrow({ where: {id: categoryId}, select: {logoUrl: true} })).logoUrl
      : await getLogoAction();
    if (categoryId) {
      await prisma.businessCategory.update({where: {id: categoryId}, data: {logoUrl: null}});
    } else {
      await prisma.systemSetting.deleteMany({where: {category: "corporate", key: "logo_url"}});
    }
    if (previous) await del(previous, {token: crmBlobToken()}).catch(() => {});

    revalidatePath("/", "layout");
    revalidatePath("/settings/corporate");
    revalidatePath("/dashboard");
    return { success: true };
  } catch (error) {
    return { success: false, error: errorMessage(error, "Logo silinirken bir hata oluştu") };
  }
}
