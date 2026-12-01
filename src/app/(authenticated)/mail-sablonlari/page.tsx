import { EmailTemplateService } from "@/services/EmailTemplateService";
import { BusinessCategoryService } from "@/services/BusinessCategoryService";
import { PageHeader } from "@/components/layout/PageHeader";
import { MailTemplatesClient } from "./MailTemplatesClient";
import { MailingTemplateAssignment } from "@/components/mailings/MailingTemplateAssignment";
import { agencyActor } from "@/lib/agency-access";
import type { EmailTemplate } from "@prisma/client";

export const dynamic = "force-dynamic";

export default async function MailSablonlariPage({
  searchParams,
}: { searchParams: Promise<{ categoryId?: string;mailingSetup?:string }> }) {
  const [templates, categories, params] = await Promise.all([
    EmailTemplateService.list(),
    BusinessCategoryService.list(),
    searchParams,
  ]);
  const setup=params.mailingSetup==="create"||params.mailingSetup==="assign"?params.mailingSetup:null;
  const actor=setup?await agencyActor():null;
  const visibleCategories=setup&&actor?.allowedCategoryIds!==undefined?categories.filter(c=>actor.allowedCategoryIds!.includes(c.id)):categories;
  const initialCategory=visibleCategories.find(c=>c.id===params.categoryId);
  if(setup&&(!actor?.canView||!actor.canMail||!initialCategory))
    return <p role="alert" className="p-6 text-sm text-slate-700">Bu kategori için e-posta şablonu yönetme yetkiniz yok veya kategori bulunamadı.</p>;
  const visibleTemplates:EmailTemplate[]=setup?templates.filter((t:EmailTemplate)=>!t.categoryId||visibleCategories.some(c=>c.id===t.categoryId)):templates;
  const initialCategoryId = initialCategory?.id || "";

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <PageHeader
        title="Mail Şablonları"
        description="Teklif ve tanıtım e-postalarınızın ön yazılarını yönetin."
      />
      <MailTemplatesClient
        key={setup?setup+":"+initialCategoryId:"default"}
        templates={JSON.parse(JSON.stringify(visibleTemplates))}
        categories={visibleCategories.map(({ id, name }) => ({ id, name }))}
        initialCategoryId={initialCategoryId}
        initialCreate={setup==="create"}
      />
      {setup==="assign"&&initialCategory&&<MailingTemplateAssignment key={initialCategoryId}
        categoryId={initialCategoryId} categoryName={initialCategory.name}
        candidates={visibleTemplates.filter(t=>t.categoryId!==initialCategoryId).map(t=>({
          id:t.id,name:t.name,sourceCategory:visibleCategories.find(c=>c.id===t.categoryId)?.name||null,
        }))}/>}
    </div>
  );
}
