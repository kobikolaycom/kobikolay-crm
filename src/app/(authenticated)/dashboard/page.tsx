import { CalendarDays } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { CategoryMailingIndicator } from "@/components/reports/CategoryMailingIndicator";
import { categoryMailingStatus } from "@/services/category-mailing-status";
import { CategorySelector } from "@/components/reports/CategorySelector";
import { ReportExportButton } from "@/components/reports/ReportExportButton";
import { reportPageSelection } from "@/lib/report-access";
import { emptyReportFilters } from "@/lib/report-params";
import { calendarDayLabel } from "@/lib/calendar-params";
import { getOperationPage } from "@/services/category-report";
import { getDashboardOperations } from "@/services/dashboard-operations";
import { DashboardOverview } from "./DashboardOverview";

export const dynamic = "force-dynamic";

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const { access, categories, selected, notice } = await reportPageSelection(params.kategori, "dashboard", params.kategoriDurum === "erisim");
  const title = <PageHeader title="Dashboard" description="Günün özeti, öncelikli işler ve seçili kategorinin ilerlemesi." />;
  const picker = <CategorySelector categories={categories} selectedId={selected?.id} path="/dashboard" notice={notice} />;
  if (!selected || !access) return <div className="min-w-0 space-y-5 p-4 md:p-6 xl:p-8">{title}{picker}<div role="status" className="rounded-2xl border bg-white p-8 xl:p-12 text-center text-muted-foreground">Devam etmek için bir kategori seçin</div></div>;
  const now=new Date();
  const [{summary,staff,agenda,teamTasks},recent,mailing] = await Promise.all([
    getDashboardOperations(selected.id,undefined,now,access.taskOwnerId,access.userId),
    getOperationPage(selected.id,{...emptyReportFilters,page:1},undefined,10,now,access.taskOwnerId),
    categoryMailingStatus(selected.id,now),
  ]);
  return <div className="min-w-0 space-y-4 xl:space-y-5 p-3 md:p-6 xl:p-8" data-testid="dashboard-category" data-category-id={selected.id}>
    {title}{picker}
    <div className="min-w-0 space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1"><h2 className="text-lg font-bold text-slate-900 break-words">{selected.name}</h2><span className="inline-flex items-center gap-1.5 text-xs text-slate-500"><CalendarDays size={14}/>{calendarDayLabel(summary.day)} · Türkiye saati</span></div>
        {access?.canExport && <ReportExportButton key={`${selected.id}:${recent.total}`} categoryId={selected.id} kind="dashboard" filters={emptyReportFilters} expectedRows={recent.total} />}
      </div>
      <CategoryMailingIndicator key={selected.id} categoryId={selected.id} initial={mailing} />
    </div>
    <DashboardOverview categoryId={selected.id} summary={summary} staff={staff} agenda={agenda} teamTasks={teamTasks} totalOperations={recent.total} recentOperations={recent.rows}/>
  </div>;
}
