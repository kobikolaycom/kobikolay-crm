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
  const actor = await agencyActor();
  if (!actor?.canView || !actor.canMail) return <p role="alert" className="p-6">Mail şablonlarını yönetme yetkiniz yok.</p>;
  const [visibleTemplates, visibleCategories, params] = await Promise.all([
    EmailTemplateService.list(actor.allowedCategoryIds),
    BusinessCategoryService.list(actor.allowedCategoryIds),
    searchParams,
  ]);
  const setup=params.mailingSetup==="create"||params.mailingSetup==="assign"?params.mailingSetup:null;
  const initialCategory=visibleCategories.find(c=>c.id===params.categoryId);
  if(setup && !initialCategory)
    return <p role="alert" className="p-6 text-sm text-slate-700">Bu kategori için e-posta şablonu yönetme yetkiniz yok veya kategori bulunamadı.</p>;
  const initialCategoryId = initialCategory?.id || "";

  return (
    <div className="flex min-w-0 min-h-full flex-col gap-5 xl:gap-6 p-4 md:p-6 xl:p-8">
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
        candidates={visibleTemplates.filter((t:EmailTemplate)=>t.categoryId!==initialCategoryId).map((t:EmailTemplate)=>({
          id:t.id,name:t.name,sourceCategory:visibleCategories.find(c=>c.id===t.categoryId)?.name||null,
        }))}/>}
    </div>
  );
}
