import Link from "next/link";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/layout/PageHeader";
import { CategoryMailingIndicator } from "@/components/reports/CategoryMailingIndicator";
import { categoryMailingStatus } from "@/services/category-mailing-status";
import { CategorySelector } from "@/components/reports/CategorySelector";
import { ActivityFilters } from "@/components/reports/ActivityFilters";
import { OperationTable } from "@/components/reports/OperationTable";
import { ReportExportButton } from "@/components/reports/ReportExportButton";
import { reportPageSelection } from "@/lib/report-access";
import { parseHistoryParams, reportHref, REPORT_PAGE_SIZE } from "@/lib/report-params";
import { getOperationPage, getRepresentativeOptions } from "@/services/category-report";

export const dynamic = "force-dynamic";

export default async function ActivitiesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const { access, categories, selected, notice } = await reportPageSelection(params.kategori, "activities", params.kategoriDurum === "erisim");
  const title = <PageHeader title="İşlem Geçmişi" description="Seçili kategorideki çağrılar, notlar, görevler, hatırlatıcılar ve e-postalar." />;
  const picker = <CategorySelector categories={categories} selectedId={selected?.id} path="/activities" notice={notice} />;
  if (!selected || !access) return <div className="min-w-0 space-y-5 p-4 md:p-6 xl:p-8">{title}{picker}<div role="status" className="rounded-2xl border bg-white p-8 xl:p-12 text-center text-muted-foreground">Devam etmek için bir kategori seçin</div></div>;

  const filters = parseHistoryParams(params);
  const [history, representatives, mailing] = await Promise.all([
    getOperationPage(selected.id, filters, undefined, undefined, undefined, access.taskOwnerId), getRepresentativeOptions(selected.id), categoryMailingStatus(selected.id),
  ]);
  const isFiltered = filters.period !== "all" || filters.type !== "all" || filters.representativeId !== "all";
  const exportFilters = { period: filters.period, type: filters.type, representativeId: filters.representativeId };
  const href = (page: number) => reportHref("/activities", selected.id, { ...filters, page });
  const from = history.total ? (history.page - 1) * REPORT_PAGE_SIZE + 1 : 0;
  const through = history.total ? Math.min(history.total, from + history.rows.length - 1) : 0;
  return <div className="min-w-0 space-y-5 p-4 md:p-6 xl:p-8" data-testid="activities-category" data-category-id={selected.id}>
    {title}{picker}
    <div className="min-w-0 space-y-1"><h2 className="font-semibold text-lg break-words">{selected.name}</h2>
      <CategoryMailingIndicator key={selected.id} categoryId={selected.id} initial={mailing} /></div>
    <ActivityFilters categoryId={selected.id} filters={filters} representatives={representatives} />
    <div className="flex flex-wrap justify-between items-center gap-2">
      <p data-testid="report-total" data-total={history.total} className="text-sm font-medium">{history.total.toLocaleString("tr-TR")} işlem{history.total > 0 && <span className="text-muted-foreground"> · {from}–{through} gösteriliyor</span>}</p>
      {access?.canExport && <ReportExportButton key={`${selected.id}:${JSON.stringify(exportFilters)}:${history.total}`} categoryId={selected.id} kind="activities" filters={exportFilters} expectedRows={history.total} />}
    </div>
    <OperationTable rows={history.rows} emptyText={isFiltered ? "Bu filtrede kayıt bulunamadı" : "Bu kategori için henüz işlem kaydı yok"} />
    {history.totalPages > 1 && <nav className="crm-page-actions flex justify-between xl:justify-end flex-wrap items-center gap-2 xl:gap-3 text-sm" aria-label="İşlem geçmişi sayfaları">
      {history.page > 1 && <Button asChild variant="outline" size="sm"><Link prefetch={false} href={href(history.page - 1)}>Önceki</Link></Button>}
      <span data-testid="report-page" data-page={history.page}>Sayfa {history.page} / {history.totalPages}</span>
      {history.page < history.totalPages && <Button asChild variant="outline" size="sm"><Link prefetch={false} href={href(history.page + 1)}>Sonraki</Link></Button>}
    </nav>}
  </div>;
}
