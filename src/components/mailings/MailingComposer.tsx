"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { smtpPath } from "@/lib/integrations/fields";
import type { MailingProgress } from "@/services/MailingService";

type Context = {
  category: { name: string }; accounts: { id: string; name: string; fromEmail: string }[];
  templates: { id: string; name: string; content: string; isDefault: boolean }[]; run: MailingProgress | null;
};
type Preview = { signature: string; categoryName: string; templateName: string; senderLabel: string; recipients: {id: string; companyName: string; email: string}[] };
async function request<T>(body: object): Promise<T> {
  const res = await fetch("/api/mailings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Mailing işlemi tamamlanamadı.");
  return data;
}
export function MailingComposer({ categoryId, ids, runId, onClose }: { categoryId: string; ids: string[]; runId?: string; onClose: () => void }) {
  const router = useRouter();
  const [context, setContext] = useState<Context | null>(null);
  const [templateId, setTemplate] = useState("");
  const [senderId, setSender] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [run, setRun] = useState<MailingProgress | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(true);
  const requestId = useRef("");
  const selection = { categoryId, ids, templateId, senderId };
  const selectedTemplate = context?.templates.find(t => t.id === templateId);
  async function refreshRun(id?: string) {
    const params = new URLSearchParams({ categoryId });
    if (id) params.set("runId", id);
    const response = await fetch("/api/mailings?" + params, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    return data as Context;
  }
  useEffect(() => {
    mounted.current = true;
    let current = true;
    refreshRun(runId).then(data => {
      if (!current) return;
      setContext(data); setRun(data.run);
      setTemplate(data.templates.length === 1 ? data.templates[0].id : "");
      setSender(data.accounts.length === 1 ? data.accounts[0].id : "");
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
  async function deliver(started: MailingProgress) {
    let state = started;
    setRun(state);
    while (mounted.current && state.status === "SENDING" && !state.error && !state.busy) {
      state = await request<MailingProgress>({ action: "step", id: state.id });
      if (!mounted.current) break;
      setRun(state);
      if (state.status === "SENDING" && !state.error && !state.busy) {
        await new Promise(resolve => setTimeout(resolve, state.cursor > 0 && state.cursor % 25 === 0 ? 5000 : 1000));
      }
    }
    router.refresh();
  }
  function decide(action: "retry" | "skip" | "cancel") {
    if (run) void work(async () => deliver(await request({ action, id: run.id })));
  }
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="max-h-[85vh] overflow-auto sm:max-w-xl">
      <DialogHeader><DialogTitle>{run ? "Mailing durumu" : "Tanıtım e-postası gönder"}</DialogTitle></DialogHeader>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {!context && !error && <p>Yükleniyor…</p>}
      {context && !run && <div className="space-y-4">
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
          <select className="block w-full rounded-md border p-2" id="mail-sender" value={senderId} disabled={busy || !context.accounts.length} onChange={e => { setSender(e.target.value); setPreview(null); }}>
            <option value="">Gönderici seçin</option>{context.accounts.map(a => <option key={a.id} value={a.id}>{a.name} · {a.fromEmail}</option>)}
          </select>
          {!context.accounts.length && <p role="status">Mailing başlatmak için en az bir aktif mail hesabı ekleyin. <Link href={smtpPath} className="underline">E-posta (SMTP) ayarları</Link></p>}
        </div>
        <Button variant="outline" disabled={busy || !templateId || !senderId} onClick={() => void work(async () => {
          const data = await request<Preview>({ ...selection, action: "preview" });
          setPreview(data); requestId.current = crypto.randomUUID();
        })}>Alıcıları önizle</Button>
        {preview && <div className="space-y-2 border rounded-lg p-3">
          <strong>Alıcı önizlemesi · {preview.recipients.length} alıcı</strong>
          <ul className="max-h-36 overflow-y-auto text-sm">{preview.recipients.map(r => <li key={r.id}>{r.companyName} · {r.email}</li>)}</ul>
          <p className="text-sm"><strong>Gönderim özeti</strong><br/>{preview.categoryName} · {preview.templateName}<br/>{preview.senderLabel} · {preview.recipients.length} alıcı</p>
        </div>}
        <Button disabled={busy || !senderId || !preview?.recipients.length} onClick={() => void work(async () => {
          await deliver(await request({ ...selection, action: "start", requestId: requestId.current, signature: preview!.signature }));
        })}>Onayla ve gönderimi başlat</Button>
      </div>}
      {run && <div className="space-y-3">
        <p>{run.categoryName} · {run.name}<br/>{run.sender}</p>
        <p role="status">{run.status === "COMPLETED" ? "Tamamlandı" : run.status === "CANCELLED" ? "Durduruldu" : run.error ? "Duraklatıldı" : "Gönderim sürüyor"} · {run.sent} gönderildi / {run.total} alıcı</p>
        {run.error && <><p role="alert" className="text-red-700">{run.error}</p><p className="text-sm">Aynı hesapla yeniden deneyebilir veya bu alıcıyı atlayabilirsiniz. Teslim durumu belirsizse yeniden denemek ikinci bir e-posta gönderebilir.</p></>}
        {!busy && run.status === "SENDING" && <div className="flex flex-wrap gap-2">
          {run.error ? <><Button onClick={() => decide("retry")}>Aynı hesapla tekrar dene</Button><Button variant="outline" onClick={() => decide("skip")}>Alıcıyı atla ve devam et</Button></>
            : run.busy ? <Button onClick={() => void work(async () => setRun((await refreshRun(run.id)).run))}>Durumu yenile</Button>
            : <Button onClick={() => void work(() => deliver(run))}>Kalan alıcılara devam et</Button>}
          {!run.busy && <Button variant="outline" onClick={() => decide("cancel")}>Kalan gönderimi durdur</Button>}
        </div>}
        <Link href="/offers" className="text-sm underline">Mailing geçmişi</Link>
      </div>}
    </DialogContent>
  </Dialog>;
}
