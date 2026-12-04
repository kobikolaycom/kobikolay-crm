"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ResponsiveSelect } from "@/components/ui/responsive-select";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { fields, integrationPath, securityOptions, tabs, untested, validate, type Fields, type Integration, type TestState } from "@/lib/integrations/fields";
import { assignmentValue, categoryAssignmentValue, parseSmtpAssignment, SYSTEM_SMTP_ASSIGNMENT, SYSTEM_SMTP_ROLE, UNASSIGNED_SMTP } from "@/lib/integrations/smtp-assignment";

type Account = TestState & {
  id: string; name: string; fromEmail: string; updatedAt: string; active: boolean; hasPassword: boolean;
  fromName: string; host: string; port: number; username: string; security: string; replyTo: string | null;
  systemRole: string | null; categories: {id:string;name:string}[];
};
type CategoryAssignment = { id:string;name:string;smtpAccountId:string|null };
type Editor = { id?: string; version: string; values: Fields; secrets: string[]; test: TestState };
type Target = { tab: Integration } | { editor: Editor } | { href: string };
const newAccount = (categoryId = ""): Editor => ({ version: "", values: {assignment:categoryId,dailyLimit:"150", dkimSelector:"", port: "587", security: "STARTTLS", active: "true" }, secrets: [], test: untested });
function fromAccount(account: Account): Editor {
  const values: Fields = { active: String(account.active) };
  for (const { key } of fields.smtp) values[key] = String(account[key as keyof Account] ?? "");
  values.assignment=assignmentValue(account);
  return { id: account.id, version: account.updatedAt, values, secrets: account.hasPassword ? ["password"] : [], test: account };
}
function statusText(state: TestState) {
  if (state.testStatus === "connected") return "Bağlı";
  if (state.testStatus === "error" || state.testError) return "Bağlı değil · Hata";
  return "Bağlı değil";
}
function Status({ state }: { state: TestState }) {
  return <div className="min-w-0 flex flex-wrap items-center gap-2 text-sm"><strong className={"rounded-full px-2.5 py-1 text-xs "+(state.testStatus==="connected"?"bg-emerald-50 text-emerald-800":state.testError?"bg-red-50 text-red-800":"bg-slate-100 text-slate-700")}>{statusText(state)}</strong>
    <span className="text-muted-foreground text-xs">Son test: {state.testedAt ? new Date(state.testedAt).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" }) : "Henüz test edilmedi"}</span>
    {state.testError && <p className="w-full text-red-700 mt-1 break-words">{state.testError}</p>}
  </div>;
}
function url(tab: Integration) { return integrationPath + "/" + tabs.find(t => t.id === tab)!.slug; }

export function IntegrationTabs() {
  const pathname = usePathname();
  const router = useRouter();
  const routeTab = tabs.find(t => url(t.id) === pathname)?.id ?? "smtp";
  const [tab, setTab] = useState<Integration>(routeTab);
  const [lastRouteTab, setLastRouteTab] = useState(routeTab);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories,setCategories]=useState<CategoryAssignment[]>([]);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [baseline, setBaseline] = useState("");
  const [pending, setPending] = useState(false);
  const [loading,setLoading]=useState(true);
  const [errors, setErrors] = useState<Fields>({});
  const [notice, setNotice] = useState("");
  const [target, setTarget] = useState<Target | null>(null);
  const [deleting, setDeleting] = useState<Account | null>(null);
  const sequence = useRef(0);
  const lock=useRef(false);
  const formRef=useRef<HTMLFormElement>(null);
  const dirty = !!editor && JSON.stringify(editor.values) !== baseline;

  function openEditor(next: Editor | null) {
    setEditor(next); setBaseline(JSON.stringify(next?.values || {})); setErrors({});
  }
  const load = useCallback((section: Integration, id?: string, signal?: AbortSignal, preferredCategoryId?: string|null) => {
    const ticket = ++sequence.current;
    return fetch("/api/settings/integrations?tab=" + section, { cache: "no-store", signal }).then(async res => {
      const data = await res.json();
      if (signal?.aborted || ticket !== sequence.current) return;
      if (!res.ok) throw new Error(data.error);
      if (section === "smtp") {
        setAccounts(data.accounts);
        setCategories(data.categories || []);
        const account = data.accounts.find((a: Account) => a.id === id);
        const preferred=(data.categories as CategoryAssignment[]|undefined)?.find(c=>c.id===preferredCategoryId&&!c.smtpAccountId);
        openEditor(account ? fromAccount(account) : newAccount(preferred?.id));
      } else openEditor({ version: data.version, values: data.values, secrets: data.savedSecrets, test: data.test });
      return true;
    }).catch(() => {
      if (!signal?.aborted && ticket === sequence.current) setNotice("Entegrasyon ayarları yüklenemedi.");
      return false;
    }).finally(()=>{if(!signal?.aborted&&ticket===sequence.current)setLoading(false);});
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const preferred=tab==="smtp"?new URLSearchParams(window.location?.search||"").get("categoryId"):null;
    void load(tab, undefined, controller.signal, preferred);
    return () => controller.abort();
  }, [tab, load]);
  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [dirty]);
  useEffect(() => {
    if (!dirty && !pending) return;
    const onLink = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
      const next = new URL(link.href, window.location.href);
      if (next.origin !== window.location.origin || next.pathname === pathname || tabs.some(t => url(t.id) === next.pathname)) return;
      event.preventDefault();
      event.stopPropagation();
      if (!pending) setTarget({ href: next.pathname + next.search + next.hash });
    };
    document.addEventListener("click", onLink, true);
    return () => document.removeEventListener("click", onLink, true);
  }, [dirty, pending, pathname]);
  // Keep the current draft visible while confirming a browser-history change.
  if (routeTab !== lastRouteTab) {
    setLastRouteTab(routeTab);
    if (routeTab !== tab) {
      if (dirty || pending) {
        if (!pending) setTarget({ tab: routeTab });
      } else {
        setTab(routeTab);
        setLoading(true);setNotice(""); setAccounts([]); openEditor(null);
      }
    }
  }
  useEffect(() => {
    if (routeTab !== tab && (dirty || pending)) window.history.replaceState(null, "", url(tab));
  }, [routeTab, tab, dirty, pending]);
  function navigate(dest: Target) {
    setTarget(null); setNotice("");
    if ("editor" in dest) {
      openEditor(dest.editor);
      if(window.matchMedia("(max-width: 1279px)").matches)requestAnimationFrame(()=>formRef.current?.scrollIntoView({block:"start"}));
      return;
    }
    if ("href" in dest) { openEditor(null); router.push(dest.href); return; }
    openEditor(null);
    setLoading(true);
    setAccounts([]);
    window.history.pushState(null, "", url(dest.tab));
    setTab(dest.tab);
  }
  function ask(dest: Target) {
    if (pending) return;
    if (dirty) setTarget(dest); else navigate(dest);
  }
  function field(key: string, value: string) {
    if (!editor) return;
    setEditor({ ...editor, values: { ...editor.values, [key]: value }, test: untested });
    setErrors(e => ({ ...e, [key]: "" })); setNotice("");
  }
  const selectedCategories = parseSmtpAssignment(editor?.values.assignment||"",true)?.categoryIds||[];
  function addAssignment(value:string) {
    if (value===SYSTEM_SMTP_ASSIGNMENT || value===UNASSIGNED_SMTP || !value) {field("assignment",value);return;}
    field("assignment",categoryAssignmentValue([...selectedCategories,value]));
  }
  function removeCategory(id:string) {
    const remaining=selectedCategories.filter(selected=>selected!==id);
    field("assignment",remaining.length?categoryAssignmentValue(remaining):(editor?.id?UNASSIGNED_SMTP:""));
  }
  async function submit(action: "save" | "test") {
    if (!editor || pending || lock.current) return false;
    if(!navigator.onLine){setNotice("Bağlantı yok. Ayarlarınız korundu. Tekrar deneyin.");setTarget(null);return false;}
    const issues = validate(tab, editor.values, editor.secrets);
    setErrors(issues);
    if (Object.keys(issues).length) { setTarget(null); return false; }
    lock.current=true;setPending(true); setNotice("");
    try {
      const res = await fetch("/api/settings/integrations", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tab, action, id: editor.id, values: editor.values, active: editor.values.active !== "false", version: editor.version }),
      });
      const result = await res.json();
      if (!res.ok) {
        setErrors(result.errors || {}); setNotice(result.error || "İşaretli alanları kontrol edin."); setTarget(null); return false;
      }
      let refreshed = true;
      if (action === "save" && tab === "smtp") {
        // Clear the saved account's credentials and edit identity immediately.
        // A refresh selects a fresh draft, never the account just saved.
        openEditor(newAccount());
        setLoading(true);
        refreshed = await load(tab) === true;
      } else if (action === "save" || !dirty) { setLoading(true); refreshed = await load(tab, result.id || editor.id) === true; }
      else setEditor({ ...editor, version: result.version ?? editor.version, test: result.test });
      setNotice(action === "save"
        ? (refreshed ? "Kaydedildi." : "Kaydedildi. Liste yenilenemedi, sayfayı yenileyin.")
        : (refreshed ? "Bağlantı testi tamamlandı." : "Bağlantı testi tamamlandı. Liste yenilenemedi, sayfayı yenileyin."));
      if (action === "save") router.refresh();
      return true;
    } catch { setNotice("İstek tamamlanamadı. Girdiğiniz bilgiler korundu. Tekrar deneyin."); setTarget(null); return false; }
    finally { lock.current=false;setPending(false); }
  }
  async function remove() {
    if (!deleting||lock.current) return;
    if(!navigator.onLine){setNotice("Bağlantı yok. Hesap silinemedi. Tekrar deneyin.");setDeleting(null);return;}
    lock.current=true;setPending(true);
    try {
      const res = await fetch("/api/settings/integrations", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tab: "smtp", action: "delete", id: deleting.id }),
      });
      const data = await res.json();
      if (res.ok) { setLoading(true); await load("smtp"); router.refresh(); }
      setNotice(res.ok ? "Hesap silindi." : data.error);
    } catch { setNotice("Hesap silinemedi."); }
    finally { lock.current=false;setDeleting(null); setPending(false); }
  }
  return <div className="min-w-0 space-y-5">
    <nav aria-label="Entegrasyonlar" className="grid grid-cols-2 xl:flex gap-2 flex-wrap border-b pb-3">
      {tabs.map(t => <a key={t.id} href={url(t.id)} aria-current={t.id === tab ? "page" : undefined}
        className={"min-w-0 flex items-center justify-center text-center xl:text-left break-words px-3 py-2 rounded-lg text-sm xl:text-base "+(t.id === tab ? "bg-primary text-primary-foreground" : "border xl:border-0 bg-white xl:bg-transparent hover:bg-muted")}
        onClick={e => { if (!e.metaKey && !e.ctrlKey) { e.preventDefault(); if (t.id !== tab) ask({ tab: t.id }); } }}>{t.name}</a>)}
    </nav>
    <section className="min-w-0 space-y-4" aria-busy={loading}>
      {tab === "smtp" && <>
        <div className="flex flex-wrap gap-2 items-center justify-between"><h2 className="font-semibold">SMTP hesapları</h2>
          <Button disabled={pending||loading} onClick={() => ask({ editor: newAccount() })}>Hesap ekle</Button></div>
        {!loading&&!accounts.length && <p className="text-muted-foreground text-sm">Kayıtlı SMTP hesabı yok.</p>}
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-1">
        {accounts.map(a => <div key={a.id} className="min-w-0 bg-white border rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap gap-2 items-center"><strong className="break-words min-w-0">{a.name}</strong><span className={"text-xs rounded-full px-2 py-1 "+(a.active?"bg-emerald-50 text-emerald-800":"bg-slate-100 text-slate-600")}>{a.active ? "Aktif" : "Pasif"}</span></div>
          <p className="text-sm text-slate-600 break-all">{a.fromEmail}</p>
          <p className={"text-xs font-medium break-words "+(a.categories.length||a.systemRole?"text-slate-700":"text-amber-800")}>{a.systemRole===SYSTEM_SMTP_ROLE?"Sistem · Yönetici raporu ve bildirimler":a.categories.length?"Kategoriler: "+a.categories.map(c=>c.name).join(", "):"Atama yok · Gönderimde kullanılamaz"}</p>
          <Status state={a} />
          <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={pending} onClick={() => ask({ editor: fromAccount(a) })}>Düzenle / test et</Button>
            <Button variant="outline" className="text-red-700" disabled={pending || dirty} onClick={() => setDeleting(a)}>Sil</Button></div>
        </div>)}
        </div>
      </>}
      {loading&&!editor&&!accounts.length&&<div role="status" className="space-y-3 rounded-xl border bg-white p-4"><span className="text-sm text-slate-600">Entegrasyon bilgileri yükleniyor…</span><Skeleton className="h-12 w-full"/><Skeleton className="h-12 w-full"/></div>}
      {editor && <form ref={formRef} noValidate onSubmit={e => { e.preventDefault(); void submit("save"); }} className="crm-integration-form min-w-0 max-w-3xl space-y-5 bg-white border rounded-xl p-4 xl:p-5">
        <h2 className="font-semibold">{tab === "smtp" ? (editor.id ? "SMTP hesabını düzenle" : "Yeni SMTP hesabı") : tabs.find(t => t.id === tab)!.name}</h2>
        <Status state={editor.test} />
        <fieldset disabled={pending} className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
          {fields[tab].map(f => <div key={f.key} className="min-w-0 space-y-1.5">
            <Label htmlFor={"field-" + f.key}>{f.label}</Label>
            {f.type === "select" ? <ResponsiveSelect id={"field-" + f.key} label={f.label} disabled={pending} hasError={!!errors[f.key]} describedBy={"help-"+f.key} className="w-full h-10 border rounded-md p-2" value={f.key==="assignment"&&selectedCategories.length>1?"":editor.values[f.key] || ""} onChange={value=>f.key==="assignment"?addAssignment(value):field(f.key,value)}
              choices={f.key==="assignment"?[
                {value:"",label:selectedCategories.length?"Başka kategori ekle":"Kategori veya sistem hesabı seçin",disabled:true},
                {value:SYSTEM_SMTP_ASSIGNMENT,label:"Sistem · Yönetici raporu ve bildirimler",disabled:accounts.some(a=>a.id!==editor.id&&a.systemRole===SYSTEM_SMTP_ROLE)},
                ...categories.map(c=>({value:c.id,label:c.name+(c.smtpAccountId&&c.smtpAccountId!==editor.id?" (atanmış)":""),disabled:!!c.smtpAccountId&&c.smtpAccountId!==editor.id})),
                ...(editor.id?[{value:UNASSIGNED_SMTP,label:"Atamayı kaldır · Gönderime kapalı"}]:[]),
              ]:Object.entries(securityOptions).map(([value,label])=>({value,label}))}/> : <Input id={"field-" + f.key} type={f.type || "text"} value={editor.values[f.key] || ""} autoComplete={f.type === "password" ? "new-password" : "off"}
              placeholder={editor.secrets.includes(f.key) ? "••••••••" : undefined} onChange={e => field(f.key, e.target.value)}
              aria-invalid={!!errors[f.key]} aria-describedby={"help-" + f.key} />}
            {f.key==="assignment"&&selectedCategories.length>0&&<div className="flex flex-wrap gap-1.5">{selectedCategories.map(id=><span key={id} className="inline-flex min-w-0 items-center gap-1.5 rounded-lg border bg-slate-50 pl-2 text-xs font-medium"><span className="break-words">{categories.find(c=>c.id===id)?.name||id}</span><button type="button" className="min-h-10 min-w-10 rounded-lg text-slate-600 hover:bg-slate-200" aria-label={(categories.find(c=>c.id===id)?.name||id)+" atamasını kaldır"} disabled={pending} onClick={()=>removeCategory(id)}>×</button></span>)}</div>}
            <p className="text-xs text-muted-foreground" id={"help-" + f.key}>{f.help}</p>
            {errors[f.key] && <p role="alert" className="text-xs text-red-700">{errors[f.key]}</p>}
          </div>)}
          {tab === "smtp" && <div><Label htmlFor="smtp-active">Durum</Label>
            <ResponsiveSelect className="w-full h-10 rounded-md border p-2" id="smtp-active" label="Durum" disabled={pending} value={editor.values.active} onChange={value=>field("active",value)}
              choices={[{value:"true",label:"Aktif"},{value:"false",label:"Pasif"}]}/>
            <p className="text-xs text-muted-foreground">Yalnızca aktif ve ilgili alana atanmış hesaplar gönderimde kullanılır.</p></div>}
        </fieldset>
        {(tab === "meta" || tab === "whatsapp") && <div className="text-xs"><strong>Webhook adresi</strong>
          <p className="select-all break-all">{window.location.origin}/api/webhooks/{tab === "meta" ? "instagram" : "whatsapp"}</p></div>}
        {tab === "meta_capi" && editor.values.datasetId && <p className="text-xs select-all break-all">API uç noktası · https://graph.facebook.com/v25.0/{editor.values.datasetId}/events</p>}
        <div className="crm-dialog-actions flex gap-2 border-t pt-3">
          {notice&&<p role="status" className="w-full min-w-0 text-sm break-words">{notice}</p>}
          <Button type="button" variant="outline" disabled={pending} onClick={() => void submit("test")}>Bağlantıyı test et</Button>
          <Button type="submit" disabled={pending}>{pending?"İşleniyor…":"Kaydet"}</Button></div>
      </form>}
      {!editor&&notice && <div role="status" className="flex flex-wrap items-center gap-2 text-sm"><span>{notice}</span>{!loading&&<Button variant="outline" onClick={()=>{setLoading(true);void load(tab);}}>Tekrar yükle</Button>}</div>}
    </section>
    <Dialog open={!!target} onOpenChange={open => { if (!open && !pending) setTarget(null); }}><DialogContent>
      <DialogHeader><DialogTitle>Kaydedilmemiş değişiklikler var</DialogTitle></DialogHeader>
      <DialogFooter><Button variant="outline" disabled={pending} onClick={() => target && navigate(target)}>Vazgeç</Button>
        <Button disabled={pending} onClick={async () => { const next = target; if (next && await submit("save")) navigate(next); }}>Kaydet</Button></DialogFooter>
    </DialogContent></Dialog>
    <Dialog open={!!deleting} onOpenChange={open => { if (!open && !pending) setDeleting(null); }}><DialogContent>
      <DialogHeader><DialogTitle>{deleting?.name} hesabı silinsin mi?</DialogTitle></DialogHeader>
      <DialogFooter><Button variant="outline" onClick={() => setDeleting(null)}>Vazgeç</Button><Button disabled={pending} onClick={() => void remove()}>Hesabı sil</Button></DialogFooter>
    </DialogContent></Dialog>
  </div>;
}
