"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Loader2, FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ReportFilters, ReportKind } from "@/lib/report-params";

type Job = { id: string; categoryId: string; status: "QUEUED" | "RUNNING" | "READY" | "FAILED"; rowCount?: number; error?: string | null };
export function ReportExportButton({ categoryId, kind, filters, expectedRows }: { categoryId: string; kind: ReportKind; filters: ReportFilters; expectedRows: number }) {
  const [job, setJob] = useState<Job | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pollAttempt,setPollAttempt]=useState(0);
  const lock=useRef(false);
  const query = new URLSearchParams({ category_id: categoryId });
  const active = job?.status === "QUEUED" || job?.status === "RUNNING";
  const activeJobId = active ? job.id : null;
  useEffect(() => {
    if (!activeJobId) return;
    const controller = new AbortController();
    const id = activeJobId;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const response = await fetch(`/api/reports/export/${encodeURIComponent(id)}?${new URLSearchParams({ category_id: categoryId })}`, { signal: controller.signal, cache: "no-store" });
        const next = await response.json();
        if (!response.ok) throw new Error(next.error || "Excel durumu alınamadı.");
        if (next.categoryId !== categoryId) throw new Error("Kategori değişti; yeniden deneyin.");
        if (controller.signal.aborted) return;
        setJob(next);
        setError(null);
        if (next.status === "QUEUED" || next.status === "RUNNING") timer = setTimeout(poll, 1000);
      } catch (e) {
        if (!controller.signal.aborted) { setError(!navigator.onLine?"Bağlantı yok. Excel hazırlanma kaydınız korundu. Tekrar kontrol edin.":e instanceof TypeError?"Sunucuya ulaşılamadı. Excel durumunu tekrar kontrol edin.":e instanceof Error?e.message:"Excel durumu alınamadı."); }
      }
    }
    timer = setTimeout(poll, 600);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [activeJobId, categoryId, pollAttempt]);

  async function prepare() {
    if(lock.current||active)return;
    if(!navigator.onLine){setError("Bağlantı yok. Seçimleriniz korundu. Tekrar deneyin.");return;}
    lock.current=true;
    setCreating(true); setError(null); setJob(null);
    try {
      const result = await fetch(`/api/reports/export?${query}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, filters, expectedRows }) });
      const data = await result.json();
      if (!result.ok) throw new Error(data.error || "Excel hazırlanamadı.");
      if (data.categoryId !== categoryId) throw new Error("Kategori değişti; yeniden deneyin.");
      setJob(data);
    } catch (e) { setError(e instanceof TypeError?"Sunucuya ulaşılamadı. Tekrar deneyin.":e instanceof Error ? e.message : "Excel hazırlanamadı."); }
    finally { lock.current=false;setCreating(false); }
  }

  return <div className="min-w-0 max-w-full space-y-1">
    <div className="flex gap-2 flex-wrap items-center">
      {job?.status === "READY" && job.rowCount === expectedRows ? <Button asChild variant="outline" className="gap-2 bg-white h-auto whitespace-normal py-2"><a href={`/api/reports/export/${encodeURIComponent(job.id)}?${query}&download=1`}><Download className="shrink-0" size={15} /> Excel indir (.xlsx) · {job.rowCount.toLocaleString("tr-TR")} kayıt</a></Button> :
        <Button variant="outline" className="gap-2 bg-white" disabled={creating || active} onClick={prepare}>
          {creating || active ? <><Loader2 size={15} className="animate-spin" /> Excel hazırlanıyor…</> : <><FileSpreadsheet size={15} /> Excel hazırla</>}
        </Button>}
      {job?.status === "READY" && <Button variant="ghost" onClick={prepare} size="sm">Yeniden hazırla</Button>}
      {active&&error&&<Button variant="outline" size="sm" onClick={()=>{setError(null);setPollAttempt(attempt=>attempt+1);}}>Durumu tekrar kontrol et</Button>}
    </div>
    {(error || job?.status === "FAILED") && <p role="alert" className="text-xs text-red-700">{error || job?.error || "Excel hazırlanamadı."}</p>}
    {job?.status === "READY" && job.rowCount !== expectedRows && <p role="alert" className="text-xs text-red-700">Kayıt sayısı değişti. Ekranı yenileyip yeniden hazırlayın.</p>}
  </div>;
}
