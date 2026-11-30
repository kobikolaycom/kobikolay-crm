"use server";

import { BusinessCategoryService } from "@/services/BusinessCategoryService";
import { revalidatePath } from "next/cache";
import { isBusinessFormType } from "@/lib/business-forms";
import { auth } from "@/auth";
import { randomUUID } from "node:crypto";

export async function createCategoryAction(name: string, formType: string, description?: string) {
  if (!(await auth())?.user) throw new Error("Yetkisiz erişim");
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
  if (!(await auth())?.user) throw new Error("Yetkisiz erişim");
  if (!name || name.trim().length === 0) {
    throw new Error("Kategori adı boş olamaz.");
  }
  await BusinessCategoryService.update(id, { name: name.trim(), description: description?.trim() });
  revalidatePath("/categories");
  revalidatePath("/agents");
}

export async function deleteCategoryAction(id: string) {
  await BusinessCategoryService.delete(id);
  revalidatePath("/categories");
  revalidatePath("/agents");
}


import prisma from "@/lib/prisma";
export async function migrateAgenciesAction(targetCategoryId: string) {
  if (!targetCategoryId) throw new Error("Kategori seçilmedi");
  const result = await prisma.agency.updateMany({
    where: { categoryId: null },
    data: { categoryId: targetCategoryId }
  });
  revalidatePath("/categories");
  revalidatePath("/agents");
  return result.count;
}
