"use server";

import prisma from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { requireUserManager } from "@/lib/report-access";
import { PERMISSIONS_LIST } from "@/services/RoleService";

type RoleInput = { name: string; description: string; permissions: string[]; reportAllCategories: boolean; reportCategoryIds: string[] };
async function validatedRole(data: RoleInput) {
  if (!data.name?.trim() || !Array.isArray(data.permissions) || !data.permissions.length || data.permissions.some(p => !PERMISSIONS_LIST.some(known => known.key === p))) throw new Error("Geçerli rol adı ve yetkileri seçin.");
  if (typeof data.reportAllCategories !== "boolean" || !Array.isArray(data.reportCategoryIds) || data.reportCategoryIds.some(id => typeof id !== "string" || !id)) throw new Error("Kategori erişim kapsamı geçersiz.");
  const all = data.name.trim() === "Super Admin" || data.reportAllCategories;
  const ids = all ? [] : [...new Set(data.reportCategoryIds)];
  if (ids.length && await prisma.businessCategory.count({ where: { id: { in: ids } } }) !== ids.length) throw new Error("Seçilen kategorilerden biri artık mevcut değil.");
  return { name: data.name.trim(), description: data.description.trim(), permissions: [...new Set(data.permissions)], reportAllCategories: all, reportCategoryIds: ids };
}

export async function createRoleAction(data: RoleInput) {
  const actor = await requireUserManager();
  const values = await validatedRole(data);
  if (!actor.isAdmin && (values.name === "Super Admin" || values.permissions.includes("*"))) throw new Error("Tam yetkili rol oluşturma izniniz yok.");

  const existing = await prisma.role.findUnique({ where: { name: values.name } });
  if (existing) throw new Error("Bu rol adı zaten kullanılıyor");

  await prisma.role.create({
    data: values,
  });

  revalidatePath("/settings/roles");
  return { success: true };
}

export async function updateRoleAction(id: string, data: RoleInput) {
  const actor = await requireUserManager();
  const values = await validatedRole(data);
  const existing = await prisma.role.findUnique({ where: { id } });
  if (!existing) throw new Error("Rol bulunamadı.");
  if (!actor.isAdmin && (existing.name === "Super Admin" || existing.permissions.includes("*") || values.name === "Super Admin" || values.permissions.includes("*"))) throw new Error("Tam yetkili rol düzenleme izniniz yok.");
  if (existing.name === "Super Admin" && (values.name !== "Super Admin" || !values.permissions.includes("*"))) throw new Error("Super Admin rolünün adı ve tam yetkisi değiştirilemez.");
  if (existing.name !== "Super Admin" && values.name === "Super Admin") throw new Error("Super Admin rol adı korunmaktadır.");

  await prisma.role.update({
    where: { id },
    data: values,
  });

  revalidatePath("/settings/roles");
  revalidatePath("/dashboard");
  revalidatePath("/activities");
  return { success: true };
}

export async function deleteRoleAction(id: string) {
  const actor = await requireUserManager();

  const role = await prisma.role.findUnique({
    where: { id },
    include: { _count: { select: { users: true } } },
  });

  if (!role) throw new Error("Rol bulunamadı");
  if (role.name === "Super Admin") throw new Error("SuperAdmin rolü silinemez");
  if (!actor.isAdmin && role.permissions.includes("*")) throw new Error("Tam yetkili rol silme izniniz yok.");
  if (role._count.users > 0) {
    throw new Error(`Bu rolü kullanan ${role._count.users} kullanıcı var. Önce kullanıcıların rolünü değiştirin.`);
  }

  await prisma.role.delete({ where: { id } });

  revalidatePath("/settings/roles");
  return { success: true };
}
