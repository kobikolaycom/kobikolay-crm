import { UserService } from "@/services/UserService";
import { PageHeader } from "@/components/layout/PageHeader";
import { UsersClient } from "./UsersClient";
import prisma from "@/lib/prisma";
import { getReportAccess } from "@/lib/report-access";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  if (!(await getReportAccess())?.canManageUsers) redirect("/settings");
  const [users, roles] = await Promise.all([
    UserService.getAllUsers(),
    prisma.role.findMany({ orderBy: { name: "asc" } }),
  ]);

  // Serialize dates for client
  const serializedUsers = users.map((u) => ({
    ...u,
    createdAt: u.createdAt.toISOString(),
    updatedAt: u.updatedAt.toISOString(),
    role: u.role ? { ...u.role, createdAt: u.role.createdAt.toISOString(), updatedAt: u.role.updatedAt.toISOString() } : null,
  }));

  const serializedRoles = roles.map((r) => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));

  return (
    <div className="min-w-0 space-y-5 p-4 md:p-6 xl:p-0">
      <PageHeader
        title="Personel Yönetimi"
        description="Sistem kullanıcılarını görüntüleyin, ekleyin ve yönetin."
      />
      <UsersClient users={serializedUsers} roles={serializedRoles} />
    </div>
  );
}
