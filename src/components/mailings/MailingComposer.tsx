"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { smtpPath } from "@/lib/integrations/fields";
import type { MailingProgress } from "@/services/MailingService";
import type { AgencySelection } from "@/lib/agency-list-params";

type Context = {
  category: { name: string }; accounts: { id: string; name: string; fromEmail: string }[];
  templates: { id: string; name: string; content: string; isDefault: boolean }[]; run: MailingProgress | null;
};
type Preview = { enabled:boolean; limitReached:boolean; today:number; backlog:number; schedule:{date:string;count:number}[]; warnings:{name:string;reason:string}[]; signature: string; categoryName: string; templateName: string; senderLabel: string; recipientCount:number; warningCount:number; recipients: {id: string; companyName: string; email: string}[] };
async function request<T>(body: object, url="/api/bulk"): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Mailing işlemi tamamlanamadı.");
  return data;
}
export function MailingComposer({ categoryId, ids, workspaceSelection, runId, onClose,onQueued }: { categoryId: string; ids: string[]; workspaceSelection?:AgencySelection; runId?: string; onClose: () => void; onQueued?:()=>void }) {
  const router = useRouter();
  const [context, setContext] = useState<Context | null>(null);
  const [templateId, setTemplate] = useState("");
  const [accountIds, setAccounts] = useState<string[]>([]);
  const [queued,setQueued]=useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [run, setRun] = useState<MailingProgress | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(true);
  const requestId = useRef("");
  const selection = { categoryId, ids, workspaceSelection, templateId, accountIds };
  const selectedTemplate = context?.templates.find(t => t.id === templateId);
  useEffect(() => {
    mounted.current = true;
    let current = true;
    async function refreshRun(id?: string) {
    const params = new URLSearchParams({ categoryId });
    if (id) params.set("runId", id);
    const response = await fetch("/api/mailings?" + params, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    return data as Context;
    }
    refreshRun(runId).then(data => {
      if (!current) return;
      setContext(data); setRun(data.run);
      setTemplate(data.templates.length === 1 ? data.templates[0].id : "");
      setAccounts(data.accounts.length === 1 ? [data.accounts[0].id] : []);
    }).catch(() => { if (current) setError("Mailing bilgileri yüklenemedi."); });
    return () => { current = false; mounted.current = false; };
  }, [categoryId, runId]);

  async function work(task: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try { await task(); } catch (e) {
      if (mounted.current) setError(e instanceof Error ? e.message : "İşlem tamamlanamadı.");
    } finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="max-h-[85vh] overflow-auto sm:max-w-xl">
      <DialogHeader><DialogTitle>{run ? "Mailing durumu" : "Tanıtım e-postası gönder"}</DialogTitle></DialogHeader>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {!context && !error && <p>Yükleniyor…</p>}
      {queued && <p role="status">Onaylanan alıcılar sunucu kuyruğuna alındı. Bu pencereyi kapatabilirsiniz.</p>}
      {context && !queued && !run && <div className="space-y-4">
        <p><strong>İşletme kategorisi</strong> · {context.category.name}</p>
        <div><Label htmlFor="mail-template">Şablon</Label>
          <select className="block w-full rounded-md border p-2" id="mail-template" value={templateId} disabled={busy || context.templates.length < 2} onChange={e => { setTemplate(e.target.value); setPreview(null); }}>
            {context.templates.length !== 1 && <option value="">{context.templates.length ? "Şablon seçin" : "Şablon bulunamadı"}</option>}
            {context.templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          {!context.templates.length && <p>Bu kategoriye atanmış şablon yok. <Link href={`/mail-sablonlari?categoryId=${encodeURIComponent(categoryId)}`} className="underline">Şablon oluştur veya ata</Link>.</p>}
          {selectedTemplate && <p className="mt-1 text-xs text-muted-foreground whitespace-pre-line max-h-24 overflow-y-auto">{selectedTemplate.content}</p>}
        </div>
        <div><Label htmlFor="mail-sender">Gönderici hesabı</Label>
          <fieldset id="mail-sender" disabled={busy}>{context.accounts.map(a=><label key={a.id} className="block">
            <input type="checkbox" checked={accountIds.includes(a.id)} onChange={e=>{setAccounts(e.target.checked?[...accountIds,a.id]:accountIds.filter(id=>id!==a.id));setPreview(null);}}/> {a.name} · {a.fromEmail}
          </label>)}</fieldset>
          {!context.accounts.length && <p role="status">Mailing başlatmak için en az bir aktif mail hesabı ekleyin. <Link href={smtpPath} className="underline">E-posta (SMTP) ayarları</Link></p>}
        </div>
        <Button variant="outline" disabled={busy || !templateId || !accountIds.length} onClick={() => void work(async () => {
          const data = await request<Preview>({ ...selection, action: "preview" });
          setPreview(data); requestId.current = crypto.randomUUID();
        })}>Alıcıları önizle</Button>
        {preview && <div className="space-y-2 border rounded-lg p-3">
          <strong>Alıcı önizlemesi · {preview.recipientCount} alıcı</strong>
          {preview.recipientCount>preview.recipients.length&&<p className="text-xs text-muted-foreground">İlk {preview.recipients.length} alıcı gösteriliyor.</p>}
          <ul className="max-h-36 overflow-y-auto text-sm">{preview.recipients.map(r => <li key={r.id}>{r.companyName} · {r.email}</li>)}</ul>
          <p className="text-sm"><strong>Gönderim özeti</strong><br/>{preview.categoryName} · {preview.templateName}<br/>{preview.senderLabel} · {preview.recipientCount} alıcı</p>
        </div>}
        {preview && <div><p>Bugün planlanan: {preview.today}. Sırada bekleyen önceki alıcı: {preview.backlog}.</p>
          {preview.limitReached && preview.recipientCount>0 && <p>Bugünkü limit doldu, kalan {preview.recipientCount} mail {preview.schedule[0]?.date} tarihinde başlayan uygun gönderim günlerine devredilir.</p>}
          <p>Tahmini dağılım: {preview.schedule.map(s=>s.date+" · "+s.count).join(", ")}</p>
          {preview.warningCount>0&&<p className="font-medium">{preview.warningCount} alıcı atlanacak{preview.warningCount>preview.warnings.length?` (ilk ${preview.warnings.length} gerekçe)`:""}.</p>}
          <ul className="max-h-32 overflow-auto text-sm">{preview.warnings.map((w,i)=><li key={i}>{w.name} — {w.reason}</li>)}</ul></div>}
        <Button disabled={busy || !preview?.enabled || !preview.recipientCount} onClick={()=>void work(async()=>{
          await request({...selection,action:"confirm",id:requestId.current,signature:preview!.signature});
          setQueued(true);if(onQueued)onQueued();else router.refresh();
        })}>{preview && !preview.enabled?"Toplu gönderim duraklatıldı":"Onayla ve gönderimi başlat"}</Button>
      </div>}
      {run && <div className="space-y-3">
        <p>{run.categoryName} · {run.name}<br/>{run.sender}</p>
        <p role="status">{run.status === "COMPLETED" ? "Tamamlandı" : run.status === "CANCELLED" ? "Durduruldu" : run.error ? "Duraklatıldı" : "Gönderim sürüyor"} · {run.sent} gönderildi / {run.total} alıcı</p>
        {run.error && <><p role="alert" className="text-red-700">{run.error}</p><p className="text-sm">Aynı hesapla yeniden deneyebilir veya bu alıcıyı atlayabilirsiniz. Teslim durumu belirsizse yeniden denemek ikinci bir e-posta gönderebilir.</p></>}
        {!busy && run.status === "SENDING" && <div className="flex flex-wrap gap-2">
          {!run.busy && <Button variant="outline" onClick={() => void work(async()=>setRun(await request({action:"cancel",id:run.id},"/api/mailings")))}>Kalan gönderimi durdur</Button>}
        </div>}
        <Link href="/offers" className="text-sm underline">Mailing geçmişi</Link>
      </div>}
    </DialogContent>
  </Dialog>;
}
