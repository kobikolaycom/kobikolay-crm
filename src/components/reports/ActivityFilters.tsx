"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Filter, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ResponsiveSelect } from "@/components/ui/responsive-select";
import { activityPeriods, operationKinds, periodLabels, typeLabels, reportHref, emptyReportFilters, type HistoryParams } from "@/lib/report-params";

export function ActivityFilters({ categoryId, filters, representatives }: { categoryId: string; filters: HistoryParams; representatives: { id: string; name: string; firms: number }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(filters);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const href = (patch: Partial<HistoryParams>) => reportHref("/activities", categoryId, { ...filters, ...patch, page: 1 });
  const representativeChoices = [{value:"all",label:"Tüm Temsilciler"},{value:"unassigned",label:"Atanmamış"},
    ...representatives.map(rep=>({value:rep.id,label:rep.name})),
    ...(!["all","unassigned"].includes(filters.representativeId)&&!representatives.some(rep=>rep.id===filters.representativeId)?[{value:filters.representativeId,label:"Bu kategoride temsilci yok"}]:[])];
  const active = Number(filters.period !== "all") + Number(filters.type !== "all") + Number(filters.representativeId !== "all");
  function apply(next: Partial<HistoryParams>) {
    if(!navigator.onLine){setError("Bağlantı yok. Filtreleriniz korundu. Tekrar deneyin.");return;}
    setError("");
    setOpen(false);
    startTransition(()=>router.push(href(next)));
  }
  return <>
  <div className="xl:hidden space-y-2">
    <div className="flex flex-wrap gap-2 items-center">
      <Button variant="outline" className="flex-1 gap-2 bg-white" disabled={pending} onClick={()=>{setDraft(filters);setError("");setOpen(true);}}>
        <Filter className="size-4"/>Filtreler{active>0&&<span className="rounded-full bg-blue-50 text-blue-700 px-2">{active}</span>}
      </Button>
      <Button variant="ghost" className="gap-1" disabled={!active||pending} onClick={()=>apply(emptyReportFilters)}><X className="size-4"/>Temizle</Button>
    </div>
    {active>0&&<p className="text-sm text-slate-600 break-words">{[
      filters.period!=="all"?periodLabels[filters.period]:"",
      filters.type!=="all"?typeLabels[filters.type]:"",
      filters.representativeId!=="all"?representativeChoices.find(rep=>rep.value===filters.representativeId)?.label:"",
    ].filter(Boolean).join(" · ")}</p>}
    {!open&&error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogHeader><DialogTitle>İşlem filtreleri</DialogTitle><DialogDescription>Seçili kategori içindeki işlemler filtrelenir.</DialogDescription></DialogHeader>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="min-w-0 grid gap-1.5 text-sm"><span>Kayıt tarihi</span>
            <ResponsiveSelect label="Kayıt tarihi" value={draft.period} choices={activityPeriods.map(value=>({value,label:periodLabels[value]}))} onChange={value=>setDraft(previous=>({...previous,period:value as HistoryParams["period"]}))}/></div>
          <div className="min-w-0 grid gap-1.5 text-sm"><span>İşlem türü</span>
            <ResponsiveSelect label="İşlem türü" value={draft.type} choices={operationKinds.map(value=>({value,label:typeLabels[value]}))} onChange={value=>setDraft(previous=>({...previous,type:value as HistoryParams["type"]}))}/></div>
          <div className="min-w-0 grid gap-1.5 text-sm md:col-span-2"><span>Temsilci</span>
            <ResponsiveSelect label="Temsilci" value={draft.representativeId} choices={representativeChoices} onChange={representativeId=>setDraft(previous=>({...previous,representativeId}))}/></div>
        </div>
        {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
        <DialogFooter><Button variant="outline" onClick={()=>setDraft({...emptyReportFilters,page:1})}>Temizle</Button><Button disabled={pending} onClick={()=>apply(draft)}>Uygula</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
  <div className="hidden xl:block space-y-3">
    <div className="flex gap-2 flex-wrap items-center" aria-label="Kayıt tarihi filtresi">
      <span className="text-xs text-muted-foreground font-medium mr-1">Kayıt tarihi:</span>
      {activityPeriods.map(period => <Button asChild key={period} size="sm" variant={filters.period === period ? "default" : "outline"}><Link prefetch={false} href={href({ period })} aria-current={filters.period === period ? "true" : undefined}>{periodLabels[period]}</Link></Button>)}
    </div>
    <div className="flex gap-2 flex-wrap items-center" aria-label="İşlem türü filtresi">
      <span className="text-xs text-muted-foreground font-medium mr-1">İşlem:</span>
      {operationKinds.map(type => <Button asChild key={type} size="sm" variant={filters.type === type ? "default" : "outline"}><Link prefetch={false} href={href({ type })} aria-current={filters.type === type ? "true" : undefined}>{typeLabels[type]}</Link></Button>)}
    </div>
    <label className="flex flex-wrap gap-2 items-center text-sm text-muted-foreground">Temsilci
      <select aria-label="Temsilci" value={filters.representativeId} onChange={event => router.push(href({ representativeId: event.target.value }))} className="h-9 min-w-52 rounded-md bg-white border px-3 text-slate-800">
        <option value="all">Tüm Temsilciler</option><option value="unassigned">Atanmamış</option>
        {representatives.map(rep => <option key={rep.id} value={rep.id}>{rep.name}</option>)}
        {!['all','unassigned'].includes(filters.representativeId) && !representatives.some(rep => rep.id === filters.representativeId) && <option value={filters.representativeId}>Bu kategoride temsilci yok</option>}
      </select>
    </label>
    {active>0&&<Button variant="ghost" size="sm" onClick={()=>apply(emptyReportFilters)} disabled={pending}><X className="size-4 mr-1"/>Filtreleri temizle</Button>}
  </div>
  </>;
}
