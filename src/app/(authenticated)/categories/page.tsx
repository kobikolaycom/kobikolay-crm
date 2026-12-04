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
  const [categories, unassignedCount, senderAccounts] = await Promise.all([
    BusinessCategoryService.list(actor.allowedCategoryIds),
    permissions.migrate ? prisma.agency.count({ where: { categoryId: null, status: { not: "DELETED" } } }) : null,
    actor.canManageBulkSettings ? prisma.smtpAccount.findMany({where:{systemRole:null},select:{id:true,name:true,fromEmail:true,active:true},orderBy:[{name:"asc"},{id:"asc"}]}) : [],
  ]);

  return (
    <div className="min-w-0 space-y-4 p-4 md:p-6 xl:space-y-6 xl:p-8">
      <PageHeader 
        title="Kategoriler" 
        description="Sistemdeki işletme kategorilerini (Acenteler, Oteller vb.) yönetin." 
      />
      <CategoriesClient initialCategories={categories.map(category=>({...category,notificationEmail:actor.canManageBulkSettings?category.notificationEmail:null}))} permissions={permissions} unassignedCount={unassignedCount} canManageSender={actor.canManageBulkSettings} senderAccounts={senderAccounts} />
    </div>
  );
}
