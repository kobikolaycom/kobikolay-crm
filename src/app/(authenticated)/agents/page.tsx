import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import prisma from "@/lib/prisma";
import { canResetAgencyTestData } from "@/lib/agency-test-reset";
import { getAgencyDateError, parseAgencyListParams } from "@/lib/agency-list-params";
import { AgencyService } from "@/services/AgencyService";
import { BusinessCategoryService } from "@/services/BusinessCategoryService";
import { EmailTemplateService } from "@/services/EmailTemplateService";
import { PageHeader } from "@/components/layout/PageHeader";
import { AgentsTableClient } from "./AgentsTableClient";

export const dynamic = "force-dynamic";

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AgentsPage({ searchParams }: PageProps) {
  const [rawParams, categories, session] = await Promise.all([searchParams, BusinessCategoryService.list(), auth()]);
  if (!categories.length) {
    const uncategorized = await prisma.agency.count({ where: { categoryId: null, status: { not: "DELETED" } } });
    return (
      <div className="space-y-4 p-6 lg:p-8">
        <PageHeader title="İşletmeler" description="Henüz işletme kategorisi oluşturulmadı." />
        <Link href="/categories" className="underline">Kategorilere git</Link>
        <p>Kategorisiz kayıt sayısı: {uncategorized}</p>
      </div>
    );
  }

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(rawParams)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first) params.set(key, first);
  }
  const category = categories.find(c => c.id === params.get("categoryId"));
  if (!category) redirect(`/agents?categoryId=${encodeURIComponent(categories[0].id)}`);

  const filters = parseAgencyListParams(params, category.id);
  const dateError = getAgencyDateError(filters.dateFrom, filters.dateTo);
  if (dateError) {
    params.delete("dateFrom");
    params.delete("dateTo");
    params.delete("page");
    return (
      <div className="space-y-4 p-6 lg:p-8">
        <PageHeader title="İşletmeler" description={category.name} />
        <p role="alert">{dateError}</p>
        <Link href={`/agents?${params}`} className="underline">Tarih aralığını temizle</Link>
      </div>
    );
  }

  const pageSize = 50;
  const [list, options, templates, canReset] = await Promise.all([
    AgencyService.list({ ...filters, take: pageSize }),
    AgencyService.getListFilterOptions(category.id, filters.btkZone, filters.province),
    EmailTemplateService.list(),
    canResetAgencyTestData(session?.user),
  ]);
  const quality = options.quality;
  const applicableTemplates = templates.filter((t: { categoryId: string | null }) => !t.categoryId || t.categoryId === category.id);
  return (
    <div className="space-y-6 p-6 lg:p-8">
      <PageHeader title="İşletmeler" description={category.name} />
      <AgentsTableClient
        key={category.id}
        agencies={JSON.parse(JSON.stringify(list.data))}
        categories={JSON.parse(JSON.stringify(categories))}
        users={options.representatives}
        btkZones={options.btkZones}
        provinces={options.provinces}
        districts={options.districts}
        mailInteractions={options.mailInteractions}
        callStatuses={options.callStatuses}
        canResetTestData={canReset}
        total={list.total}
        currentPage={list.currentPage}
        pageSize={pageSize}
        initialCampaignFilter={filters.campaignFilter}
        initialDateFrom={filters.dateFrom}
        initialDateTo={filters.dateTo}
        initialMailInteraction={filters.mailInteraction}
        initialRepresentativeId={filters.representativeId}
        initialCallStatusFilter={filters.callStatusFilter}
        initialBtkZone={filters.btkZone}
        initialProvince={filters.province}
        initialDistrict={filters.district}
        initialSortBy={filters.sortBy}
        initialSortOrder={filters.sortOrder}
        initialCategoryId={category.id}
        templates={JSON.parse(JSON.stringify(applicableTemplates))}
      />
      <details className="text-sm text-muted-foreground">
        <summary className="cursor-pointer">Veri kontrolü</summary>
        <p className="mt-2">Kategorisiz kayıt sayısı: {quality.uncategorized}</p>
        <p>{category.name} kategorisinde şehir bilgisi eksik: {quality.missingProvince}, yetkili kişi eksik: {quality.missingAuthorizedPerson}, arama kaydı yok: {quality.missingCall}, son aramanın sonucu eksik: {quality.missingCallStatus}.</p>
      </details>
    </div>
  );
}
