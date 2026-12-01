import prisma from "@/lib/prisma";
import { PageHeader } from "@/components/layout/PageHeader";
import { BusinessCategoryService } from "@/services/BusinessCategoryService";
import { CategoriesClient } from "./CategoriesClient";
import { agencyActor, categoryManagementPermissions } from "@/lib/agency-access";

export const dynamic = "force-dynamic";

export default async function CategoriesPage() {
  const actor = await agencyActor();
  if (!actor?.canView) return <p role="alert" className="p-6">Kategorileri görüntüleme yetkiniz yok.</p>;
  const permissions = categoryManagementPermissions(actor);
  const [categories, unassignedCount] = await Promise.all([
    BusinessCategoryService.list(actor.allowedCategoryIds),
    permissions.migrate ? prisma.agency.count({ where: { categoryId: null, status: { not: "DELETED" } } }) : null,
  ]);

  return (
    <div className="space-y-6 animate-in fade-in duration-500 p-6 lg:p-8">
      <PageHeader 
        title="Kategoriler" 
        description="Sistemdeki işletme kategorilerini (Acenteler, Oteller vb.) yönetin." 
      />
      <CategoriesClient initialCategories={categories} permissions={permissions} unassignedCount={unassignedCount} />
    </div>
  );
}
