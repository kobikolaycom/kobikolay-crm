import { PageHeader } from "@/components/layout/PageHeader";
import { BusinessCategoryService } from "@/services/BusinessCategoryService";
import { CategoriesClient } from "./CategoriesClient";
import { agencyActor, categoryManagementPermissions } from "@/lib/agency-access";

export const dynamic = "force-dynamic";

export default async function CategoriesPage() {
  const actor = await agencyActor();
  if (!actor?.canView) return <p role="alert" className="p-6">Kategorileri görüntüleme yetkiniz yok.</p>;
  const categories = await BusinessCategoryService.list(actor.allowedCategoryIds);

  return (
    <div className="space-y-6 animate-in fade-in duration-500 p-6 lg:p-8">
      <PageHeader 
        title="Kategoriler" 
        description="Sistemdeki işletme kategorilerini (Acenteler, Oteller vb.) yönetin." 
      />
      <CategoriesClient initialCategories={categories} permissions={categoryManagementPermissions(actor)} />
    </div>
  );
}
