import prisma from "@/lib/prisma";
import { PageHeader } from "@/components/layout/PageHeader";
import { RolesClient } from "./RolesClient";
import { PERMISSIONS_LIST } from "@/services/RoleService";
import { getReportAccess } from "@/lib/report-access";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function RolesPage() {
  if (!(await getReportAccess())?.canManageUsers) redirect("/settings");
  const [roles, categories] = await Promise.all([prisma.role.findMany({
    include: { _count: { select: { users: true } } },
    orderBy: { name: "asc" },
  }), prisma.businessCategory.findMany({ select: { id: true, name: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] })]);

  const serializedRoles = roles.map((r) => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));

  return (
    <div className="min-w-0 space-y-5 p-4 md:p-6 xl:p-0">
      <PageHeader
        title="Rol Yönetimi"
        description="Sistemdeki rolleri ve izinleri yönetin."
      />
      <RolesClient roles={serializedRoles} permissions={PERMISSIONS_LIST} categories={categories} />
    </div>
  );
}
