import { PageHeader } from "@/components/layout/PageHeader";
import { CorporateClient } from "./CorporateClient";
import prisma from "@/lib/prisma";
import { businessCategoryOrder } from "@/services/BusinessCategoryService";
import { getReportAccess } from "@/lib/report-access";
import { getLogoAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function CorporatePage() {
  const access = await getReportAccess();
  if (!access?.isAdmin) return <p role="alert" className="p-6">Kurumsal kimliği yönetme yetkiniz yok.</p>;
  const [logoUrl, categories] = await Promise.all([
    access.allCategories ? getLogoAction() : null,
    prisma.businessCategory.findMany({
      where: access.allCategories ? {} : { id: { in: access.categoryIds } },
      select: { id: true, name: true, logoUrl: true }, orderBy: businessCategoryOrder,
    }),
  ]);

  return (
    <div className="min-w-0 space-y-5 p-4 md:p-6 xl:p-8">
      <PageHeader
        title="Kurumsal Kimlik"
        description="Şirket logonuzu ve işletme kategorilerinin logolarını yönetin."
      />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-1">
        {access.allCategories && <CorporateClient logoUrl={logoUrl} />}
        {categories.map(category => <CorporateClient key={category.id} category={category} logoUrl={category.logoUrl} />)}
      </div>
    </div>
  );
}
