import { messagingEnabled } from "@/lib/messaging";
import Link from "next/link";
import { Building2, MessageSquare, Send, Calendar, Phone, ClipboardList, ArrowUpRight, Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/layout/PageHeader";
import { CategoryMailingIndicator } from "@/components/reports/CategoryMailingIndicator";
import { categoryMailingStatus } from "@/services/category-mailing-status";
import { CategorySelector } from "@/components/reports/CategorySelector";
import { ReportExportButton } from "@/components/reports/ReportExportButton";
import { OperationTable } from "@/components/reports/OperationTable";
import { reportPageSelection } from "@/lib/report-access";
import { emptyReportFilters, reportHref, typeLabels, type OperationType } from "@/lib/report-params";
import { getDashboardReport } from "@/services/category-report";
import { turkeyDate } from "@/lib/agency-labels";

export const dynamic = "force-dynamic";
const trDate = (value: string) => new Date(value).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" });

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const { access, categories, selected, notice } = await reportPageSelection(params.kategori, "dashboard", params.kategoriDurum === "erisim");
  const title = <PageHeader title="Dashboard" description="Seçili işletme kategorisinin özeti ve son işlemleri." />;
  const picker = <CategorySelector categories={categories} selectedId={selected?.id} path="/dashboard" notice={notice} />;
  if (!selected) return <div className="min-w-0 space-y-5 p-4 md:p-6 xl:p-8">{title}{picker}<div role="status" className="rounded-2xl border bg-white p-8 xl:p-12 text-center text-muted-foreground">Devam etmek için bir kategori seçin</div></div>;
  const [report, mailing] = await Promise.all([getDashboardReport(selected.id), categoryMailingStatus(selected.id)]);
  const { stats, totalOperations, recentOperations, conversations, tasks } = report;
  const statCards = [
    { key: "totalAgencies", label: "Toplam İşletme", value: stats.totalAgencies, icon: Building2, href: `/agents?categoryId=${encodeURIComponent(selected.id)}`, color: "text-primary bg-primary/10" },
    ...(stats.activeConversations !== undefined ? [{ key: "activeConversations", label: "Aktif Sohbetler", value: stats.activeConversations, icon: MessageSquare, color: "text-green-600 bg-green-50" }] : []),
    { key: "pendingTasks", label: "Bekleyen Görev", value: stats.pendingTasks, icon: Calendar, color: "text-amber-600 bg-amber-50" },
    { key: "sentPromotions", label: "Gönderilen Tanıtım", value: stats.sentPromotions, icon: Send, href: reportHref("/activities", selected.id, { type: "EMAIL" }), color: "text-purple-600 bg-purple-50" },
    { key: "totalCalls", label: "Yapılan Arama", value: stats.totalCalls, icon: Phone, href: reportHref("/activities", selected.id, { type: "CALL_LOG" }), color: "text-blue-600 bg-blue-50" },
  ];
  return <div className="min-w-0 space-y-5 xl:space-y-6 p-4 md:p-6 xl:p-8" data-testid="dashboard-category" data-category-id={selected.id}>
    {title}{picker}
    <div className="flex min-w-0 flex-wrap gap-3 items-center justify-between"><div className="min-w-0 space-y-1"><h2 className="text-lg font-semibold break-words">{selected.name}</h2>
      <CategoryMailingIndicator key={selected.id} categoryId={selected.id} initial={mailing} /></div>
      {access?.canExport && <ReportExportButton key={`${selected.id}:${totalOperations}`} categoryId={selected.id} kind="dashboard" filters={emptyReportFilters} expectedRows={totalOperations} />}</div>
    <div className={`grid grid-cols-1 md:grid-cols-2 gap-3 xl:gap-4 ${messagingEnabled ? "xl:grid-cols-5" : "xl:grid-cols-4"}`} data-testid="dashboard-stats">
      {statCards.map(card => {
        const content = <><div className="min-w-0"><span className="text-sm xl:text-xs text-muted-foreground font-semibold xl:uppercase break-words">{card.label}</span><p data-testid={`stat-${card.key}`} data-value={card.value} className="text-2xl xl:text-3xl font-extrabold mt-1 xl:mt-2 tabular-nums break-words">{card.value.toLocaleString("tr-TR")}</p></div><div className={`w-11 h-11 shrink-0 rounded-xl flex items-center justify-center ${card.color}`}><card.icon size={21} /></div></>;
        const cls = "glass-card min-w-0 min-h-[78px] rounded-2xl p-4 xl:p-5 border shadow-sm flex gap-2 items-center justify-between";
        return card.href ? <Link prefetch={false} key={card.key} href={card.href} className={`${cls} hover:border-primary/40`}>{content}</Link> : <div key={card.key} className={cls}>{content}</div>;
      })}
    </div>
    <div className={messagingEnabled ? "grid min-w-0 grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 xl:gap-6" : "grid min-w-0 gap-4 xl:gap-6"}>
      {conversations && <section className="lg:col-span-2 glass-card rounded-2xl border bg-white overflow-hidden">
        <h3 className="font-semibold flex items-center gap-2 p-5 border-b"><MessageSquare size={18} /> Son Sohbetler</h3>
        <div className="divide-y max-h-[380px] overflow-y-auto">
          {!conversations.length && <p className="p-10 text-center text-muted-foreground">Bu kategoride henüz sohbet bulunmuyor.</p>}
          {conversations.map(conversation => <Link prefetch={false} href={`/agents/${encodeURIComponent(conversation.agencyId)}`} key={conversation.id} className="flex gap-4 justify-between px-5 py-3 hover:bg-slate-50" data-testid="report-conversation">
            <div className="min-w-0"><p className="font-medium truncate">{conversation.contactName || conversation.companyName}</p><p className="text-xs text-muted-foreground truncate">{conversation.companyName} · {conversation.lastMessage || "Mesaj yok"}</p></div>
            <div className="flex flex-col items-end gap-1"><Badge variant="outline">{conversation.status === "OPEN" ? "Aktif" : "Kapandı"}</Badge><span className="text-xs text-muted-foreground whitespace-nowrap">{trDate(conversation.updatedAt)}</span></div>
          </Link>)}
        </div>
      </section>}
      <section className="glass-card min-w-0 rounded-2xl border bg-white overflow-hidden">
        <h3 className="font-semibold flex items-center gap-2 p-5 border-b"><Calendar size={18} /> Bekleyen Görevler ({stats.pendingTasks.toLocaleString("tr-TR")})</h3>
        <div className="divide-y xl:max-h-[380px] xl:overflow-y-auto">
          {!tasks.length && <p className="p-10 text-center text-muted-foreground">Bu kategoride bekleyen görev yok.</p>}
          {tasks.map(task => <Link prefetch={false} href={`/agents/${encodeURIComponent(task.agencyId)}`} key={task.id} className="block p-4 hover:bg-slate-50" data-testid="report-task">
            <p className="text-xs font-semibold text-primary break-words">{typeLabels[task.type as OperationType] || task.type} · {task.companyName}</p><p className="text-sm font-medium mt-1 break-words">{task.content}</p><p className="text-xs text-muted-foreground flex gap-1 items-center mt-1"><Clock size={12} className="shrink-0" /> {task.dueDate ? turkeyDate(task.dueDate) : "Tarih yok"} {task.assignedName ? ` · ${task.assignedName}` : ""}</p>
          </Link>)}
        </div>
      </section>
    </div>
    <section className="space-y-3">
      <div className="flex flex-wrap justify-between items-center gap-2"><div><h3 className="font-semibold flex items-center gap-2"><ClipboardList size={18} /> Son İşlemler</h3><p className="text-sm text-muted-foreground" data-testid="report-total" data-total={totalOperations}>{totalOperations.toLocaleString("tr-TR")} işlem · Son {recentOperations.length} kayıt</p></div>
        <Link prefetch={false} href={reportHref("/activities", selected.id)} className="text-sm flex items-center gap-1 text-primary hover:underline">Tüm işlemleri gör <ArrowUpRight size={14} /></Link>
      </div>
      <OperationTable rows={recentOperations} />
    </section>
  </div>;
}
