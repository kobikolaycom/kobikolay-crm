import { PageHeader } from "@/components/layout/PageHeader";
import { CorporateClient } from "./CorporateClient";
import prisma from "@/lib/prisma";
import { businessCategoryOrder } from "@/services/BusinessCategoryService";
import { getLogoAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function CorporatePage() {
  const [logoUrl, categories] = await Promise.all([getLogoAction(), prisma.businessCategory.findMany({select: {id: true, name: true, logoUrl: true}, orderBy: businessCategoryOrder})]);

  return (
    <div className="space-y-6 animate-in fade-in duration-500 p-6 lg:p-8">
      <PageHeader
        title="Kurumsal Kimlik"
        description="Şirket logonuzu ve işletme kategorilerinin logolarını yönetin."
      />
      <CorporateClient logoUrl={logoUrl} />
      {categories.map(category => <CorporateClient key={category.id} category={category} logoUrl={category.logoUrl} />)}
    </div>
  );
}
