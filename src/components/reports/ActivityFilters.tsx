"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { activityPeriods, operationKinds, periodLabels, typeLabels, reportHref, type HistoryParams } from "@/lib/report-params";

export function ActivityFilters({ categoryId, filters, representatives }: { categoryId: string; filters: HistoryParams; representatives: { id: string; name: string; firms: number }[] }) {
  const router = useRouter();
  const href = (patch: Partial<HistoryParams>) => reportHref("/activities", categoryId, { ...filters, ...patch, page: 1 });
  return <div className="space-y-3">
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
  </div>;
}
