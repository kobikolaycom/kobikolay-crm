import { EmailTemplateService } from "@/services/EmailTemplateService";
import { BusinessCategoryService } from "@/services/BusinessCategoryService";
import { PageHeader } from "@/components/layout/PageHeader";
import { MailTemplatesClient } from "./MailTemplatesClient";

export const dynamic = "force-dynamic";

export default async function MailSablonlariPage({
  searchParams,
}: { searchParams: Promise<{ categoryId?: string }> }) {
  const [templates, categories, params] = await Promise.all([
    EmailTemplateService.list(),
    BusinessCategoryService.list(),
    searchParams,
  ]);
  const initialCategoryId = categories.find(c => c.id === params.categoryId)?.id || "";

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <PageHeader
        title="Mail Şablonları"
        description="Teklif ve tanıtım e-postalarınızın ön yazılarını yönetin."
      />
      <MailTemplatesClient
        templates={JSON.parse(JSON.stringify(templates))}
        categories={categories.map(({ id, name }) => ({ id, name }))}
        initialCategoryId={initialCategoryId}
      />
    </div>
  );
}
