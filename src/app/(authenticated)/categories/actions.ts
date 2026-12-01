"use server";

import { BusinessCategoryService } from "@/services/BusinessCategoryService";
import { revalidatePath } from "next/cache";
import { isBusinessFormType } from "@/lib/business-forms";
import { AgencyAccessError, agencyCategory, categoryManagementPermissions, requireAgencyActor } from "@/lib/agency-access";
import { requireCrmWrites } from "@/lib/crm-reset-maintenance";
import prisma from "@/lib/prisma";
import { randomUUID } from "node:crypto";

async function authorize(operation: keyof ReturnType<typeof categoryManagementPermissions>, categoryId?: string) {
  const actor = await requireAgencyActor();
  if (!categoryManagementPermissions(actor)[operation]) {
    throw new AgencyAccessError(403, "Bu kategori işlemi için yetkiniz yok.");
  }
  if (operation !== "create") await agencyCategory(actor, categoryId);
  await requireCrmWrites();
}

export async function createCategoryAction(name: string, formType: string, description?: string) {
  await authorize("create");
  if (!name || name.trim().length === 0) {
    throw new Error("Kategori adı boş olamaz.");
  }
  if (!isBusinessFormType(formType)) throw new Error("Form tipi seçin.");
  const slug = name.trim().toLocaleLowerCase("tr-TR").normalize("NFKD")
    .replace(/\p{M}/gu, "").replace(/ı/g, "i").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "kategori";
  await BusinessCategoryService.create({
    name: name.trim(), slug: slug + "-" + randomUUID().slice(0, 8), formType, description: description?.trim(),
  });
  revalidatePath("/categories");
  revalidatePath("/agents");
}

export async function updateCategoryAction(id: string, name: string, description?: string) {
  await authorize("edit", id);
  if (!name || name.trim().length === 0) {
    throw new Error("Kategori adı boş olamaz.");
  }
  await BusinessCategoryService.update(id, { name: name.trim(), description: description?.trim() });
  revalidatePath("/categories");
  revalidatePath("/agents");
}

export async function deleteCategoryAction(id: string) {
  await authorize("remove", id);
  await BusinessCategoryService.delete(id);
  revalidatePath("/categories");
  revalidatePath("/agents");
}


export async function migrateAgenciesAction(targetCategoryId: string) {
  await authorize("migrate", targetCategoryId);
  const result = await prisma.agency.updateMany({
    where: { categoryId: null },
    data: { categoryId: targetCategoryId }
  });
  revalidatePath("/categories");
  revalidatePath("/agents");
  return result.count;
}
