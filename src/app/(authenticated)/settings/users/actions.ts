"use server";

import prisma from "@/lib/prisma";
import { staffPasswordSchema, passwordLengthMessage } from "@/lib/validations";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { requireUserManager, type ReportAccess } from "@/lib/report-access";
import { z } from "zod";

const categoryScopeSchema = z.object({ categoryAllCategories:z.boolean(), categoryIds:z.array(z.string().min(1).max(200)).max(1000) });
type UserCategoryInput = z.infer<typeof categoryScopeSchema>;

async function assertAssignableRole(actor: ReportAccess, roleId: string) {
  const role = await prisma.role.findUnique({ where: { id: roleId }, select: { name: true, permissions: true, reportAllCategories:true, reportCategoryIds:true } });
  if (!role) throw new Error("Rol bulunamadı.");
  if (!actor.isAdmin && (role.name === "Super Admin" || role.permissions.includes("*"))) throw new Error("Tam yetkili rol atama izniniz yok.");
  return role;
}

async function validateCategoryScope(role: Awaited<ReturnType<typeof assertAssignableRole>>, data: UserCategoryInput) {
  const parsed=categoryScopeSchema.safeParse(data);
  if (!parsed.success) throw new Error("Geçerli bir kategori erişim seçimi yapın.");
  if (role.name === "Super Admin" || parsed.data.categoryAllCategories) return { categoryAllCategories:true, categoryIds:[] };
  const ids=[...new Set(parsed.data.categoryIds)];
  if (!role.reportAllCategories && ids.some(id=>!role.reportCategoryIds.includes(id))) throw new Error("Bu kategori seçili rolün erişimi dışında.");
  if (ids.length && await prisma.businessCategory.count({where:{id:{in:ids}}})!==ids.length) throw new Error("Seçilen kategorilerden biri artık mevcut değil.");
  return { categoryAllCategories:false, categoryIds:ids };
}
async function assertManagedUser(actor: ReportAccess, userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, roleId: true } });
  if (!user) throw new Error("Kullanıcı bulunamadı.");
  await assertAssignableRole(actor, user.roleId);
}

export async function createUserAction(data: UserCategoryInput & {
  name: string;
  email: string;
  password: string;
  roleId: string;
}) {
  const actor = await requireUserManager();
  const role=await assertAssignableRole(actor, data.roleId);
  const scope=await validateCategoryScope(role,data);

  if (!staffPasswordSchema.safeParse(data.password).success) throw new Error(passwordLengthMessage);

  // Check if email already exists
  const existing = await prisma.user.findUnique({
    where: { email: data.email },
  });
  if (existing) throw new Error("Bu e-posta adresi zaten kayıtlı");

  const hashedPassword = await bcrypt.hash(data.password, 12);

  await prisma.user.create({
    data: {
      name: data.name,
      email: data.email,
      password: hashedPassword,
      roleId: data.roleId,
      ...scope,
      isActive: true,
    },
  });

  revalidatePath("/settings/users");
  return { success: true };
}

export async function updateUserAction(userId: string, data: UserCategoryInput & { name: string; email: string; roleId: string }) {
  const actor = await requireUserManager();
  await assertManagedUser(actor, userId);
  const role=await assertAssignableRole(actor, data.roleId);
  const scope=await validateCategoryScope(role,data);

  const existing = await prisma.user.findUnique({ where: { email: data.email } });
  if (existing && existing.id !== userId) {
    throw new Error("Bu e-posta adresi başka bir kullanıcı tarafından kullanılıyor");
  }

  await prisma.user.update({
    where: { id: userId },
    data: {
      name: data.name,
      email: data.email,
      roleId: data.roleId,
      ...scope,
    },
  });

  revalidatePath("/settings/users");
  return { success: true };
}

export async function toggleUserStatusAction(userId: string) {
  const actor = await requireUserManager();
  await assertManagedUser(actor, userId);

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new Error("Kullanıcı bulunamadı");

  // Don't allow deactivating yourself
  if (user.id === actor.userId) {
    throw new Error("Kendi hesabınızı pasife alamazsınız");
  }

  await prisma.user.update({
    where: { id: userId },
    data: { isActive: !user.isActive },
  });

  revalidatePath("/settings/users");
  return { success: true };
}

export async function deleteUserAction(userId: string) {
  const actor = await requireUserManager();
  await assertManagedUser(actor, userId);

  if (userId === actor.userId) {
    throw new Error("Kendi hesabınızı silemezsiniz");
  }

  // Check for related records
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      _count: {
        select: {
          assignedActivities: true,
          createdActivities: true,
          assignedConversations: true,
          createdConversations: true,
          sentMailLogs: true,
        },
      },
    },
  });

  if (!user) throw new Error("Kullanıcı bulunamadı");

  const total =
    user._count.assignedActivities +
    user._count.createdActivities +
    user._count.assignedConversations +
    user._count.createdConversations +
    user._count.sentMailLogs;

  if (total > 0) {
    const details: string[] = [];
    if (user._count.assignedActivities > 0) details.push(`${user._count.assignedActivities} atanmış görev`);
    if (user._count.createdActivities > 0) details.push(`${user._count.createdActivities} oluşturulan aktivite`);
    if (user._count.assignedConversations > 0) details.push(`${user._count.assignedConversations} atanmış sohbet`);
    if (user._count.createdConversations > 0) details.push(`${user._count.createdConversations} oluşturulan sohbet`);
    if (user._count.sentMailLogs > 0) details.push(`${user._count.sentMailLogs} gönderilmiş e-posta`);

    throw new Error(
      `Bu personel silinemez. Sistemde şu kayıtları bulunuyor: ${details.join(", ")}. Silmek yerine hesabı pasife çekmenizi öneriyoruz.`
    );
  }

  await prisma.user.delete({ where: { id: userId } });

  revalidatePath("/settings/users");
  return { success: true };
}

export async function getRolesAction() {
  await requireUserManager();
  return prisma.role.findMany({ orderBy: { name: "asc" } });
}

export async function updateUserPasswordAction(userId: string, newPassword: string) {
  const actor = await requireUserManager();
  await assertManagedUser(actor, userId);

  if (!staffPasswordSchema.safeParse(newPassword).success) throw new Error(passwordLengthMessage);
  const hashedPassword = await bcrypt.hash(newPassword, 12);
  await prisma.user.update({
    where: { id: userId },
    data: { password: hashedPassword },
  });

  revalidatePath("/settings/users");
  return { success: true };
}
