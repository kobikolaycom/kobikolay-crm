"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { fields, integrationPath, securityOptions, tabs, untested, validate, type Fields, type Integration, type TestState } from "@/lib/integrations/fields";

type Account = TestState & {
  id: string; name: string; fromEmail: string; updatedAt: string; active: boolean; hasPassword: boolean;
  fromName: string; host: string; port: number; username: string; security: string; replyTo: string | null;
};
type Editor = { id?: string; version: string; values: Fields; secrets: string[]; test: TestState };
type Target = { tab: Integration } | { editor: Editor } | { href: string };
const newAccount = (): Editor => ({ version: "", values: {dailyLimit:"150", dkimSelector:"", port: "587", security: "STARTTLS", active: "true" }, secrets: [], test: untested });
function fromAccount(account: Account): Editor {
  const values: Fields = { active: String(account.active) };
  for (const { key } of fields.smtp) values[key] = String(account[key as keyof Account] ?? "");
  return { id: account.id, version: account.updatedAt, values, secrets: account.hasPassword ? ["password"] : [], test: account };
}
function statusText(state: TestState) {
  if (state.testStatus === "connected") return "Bağlı";
  if (state.testStatus === "error" || state.testError) return "Bağlı değil · Hata";
  return "Bağlı değil";
}
function Status({ state }: { state: TestState }) {
  return <div className="text-sm"><strong>{statusText(state)}</strong>
    <span className="ml-3 text-muted-foreground">Son test: {state.testedAt ? new Date(state.testedAt).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" }) : "Henüz test edilmedi"}</span>
    {state.testError && <p className="text-red-700 mt-1">{state.testError}</p>}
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
  const [editor, setEditor] = useState<Editor | null>(null);
  const [baseline, setBaseline] = useState("");
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<Fields>({});
  const [notice, setNotice] = useState("");
  const [target, setTarget] = useState<Target | null>(null);
  const [deleting, setDeleting] = useState<Account | null>(null);
  const sequence = useRef(0);
  const dirty = !!editor && JSON.stringify(editor.values) !== baseline;

  function openEditor(next: Editor | null) {
    setEditor(next); setBaseline(JSON.stringify(next?.values || {})); setErrors({});
  }
  const load = useCallback((section: Integration, id?: string, signal?: AbortSignal) => {
    const ticket = ++sequence.current;
    return fetch("/api/settings/integrations?tab=" + section, { cache: "no-store", signal }).then(async res => {
      const data = await res.json();
      if (signal?.aborted || ticket !== sequence.current) return;
      if (!res.ok) throw new Error(data.error);
      if (section === "smtp") {
        setAccounts(data.accounts);
        const account = data.accounts.find((a: Account) => a.id === id);
        openEditor(account ? fromAccount(account) : data.accounts.length ? null : newAccount());
      } else openEditor({ version: data.version, values: data.values, secrets: data.savedSecrets, test: data.test });
    }).catch(() => {
      if (!signal?.aborted && ticket === sequence.current) setNotice("Entegrasyon ayarları yüklenemedi.");
    });
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void load(tab, undefined, controller.signal);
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
        setNotice(""); setAccounts([]); openEditor(null);
      }
    }
  }
  useEffect(() => {
    if (routeTab !== tab && (dirty || pending)) window.history.replaceState(null, "", url(tab));
  }, [routeTab, tab, dirty, pending]);
  function navigate(dest: Target) {
    setTarget(null); setNotice("");
    if ("editor" in dest) { openEditor(dest.editor); return; }
    if ("href" in dest) { openEditor(null); router.push(dest.href); return; }
    openEditor(null);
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
  async function submit(action: "save" | "test") {
    if (!editor || pending) return false;
    const issues = validate(tab, editor.values, editor.secrets);
    setErrors(issues);
    if (Object.keys(issues).length) { setTarget(null); return false; }
    setPending(true); setNotice("");
    try {
      const res = await fetch("/api/settings/integrations", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tab, action, id: editor.id, values: editor.values, active: editor.values.active !== "false", version: editor.version }),
      });
      const result = await res.json();
      if (!res.ok) {
        setErrors(result.errors || {}); setNotice(result.error || "İşaretli alanları kontrol edin."); setTarget(null); return false;
      }
      if (action === "save" || !dirty) await load(tab, result.id || editor.id);
      else setEditor({ ...editor, version: result.version ?? editor.version, test: result.test });
      setNotice(action === "save" ? "Kaydedildi." : "Bağlantı testi tamamlandı.");
      if (action === "save") router.refresh();
      return true;
    } catch { setNotice("İstek tamamlanamadı."); setTarget(null); return false; }
    finally { setPending(false); }
  }
  async function remove() {
    if (!deleting) return;
    setPending(true);
    try {
      const res = await fetch("/api/settings/integrations", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tab: "smtp", action: "delete", id: deleting.id }),
      });
      const data = await res.json();
      if (res.ok) { await load("smtp"); router.refresh(); }
      setNotice(res.ok ? "Hesap silindi." : data.error);
    } catch { setNotice("Hesap silinemedi."); }
    finally { setDeleting(null); setPending(false); }
  }
  return <div className="space-y-5">
    <nav aria-label="Entegrasyonlar" className="flex gap-2 flex-wrap border-b pb-3">
      {tabs.map(t => <a key={t.id} href={url(t.id)} aria-current={t.id === tab ? "page" : undefined}
        className={t.id === tab ? "px-3 py-2 rounded-lg bg-primary text-primary-foreground" : "px-3 py-2 rounded-lg hover:bg-muted"}
        onClick={e => { if (!e.metaKey && !e.ctrlKey) { e.preventDefault(); if (t.id !== tab) ask({ tab: t.id }); } }}>{t.name}</a>)}
    </nav>
    <section className="space-y-4">
      {tab === "smtp" && <>
        <div className="flex items-center justify-between"><h2 className="font-semibold">SMTP hesapları</h2>
          <Button disabled={pending} onClick={() => ask({ editor: newAccount() })}>Hesap ekle</Button></div>
        {!accounts.length && <p className="text-muted-foreground text-sm">Kayıtlı SMTP hesabı yok.</p>}
        {accounts.map(a => <div key={a.id} className="border rounded-xl p-4 space-y-2">
          <strong>{a.name}</strong> · {a.fromEmail} · {a.active ? "Aktif" : "Pasif"}
          <Status state={a} />
          <div className="flex gap-2"><Button variant="outline" disabled={pending} onClick={() => ask({ editor: fromAccount(a) })}>Düzenle / test et</Button>
            <Button variant="outline" disabled={pending || dirty} onClick={() => setDeleting(a)}>Sil</Button></div>
        </div>)}
      </>}
      {editor && <form noValidate onSubmit={e => { e.preventDefault(); void submit("save"); }} className="max-w-3xl space-y-5 bg-white border rounded-xl p-5">
        <h2 className="font-semibold">{tab === "smtp" ? (editor.id ? "SMTP hesabını düzenle" : "Yeni SMTP hesabı") : tabs.find(t => t.id === tab)!.name}</h2>
        <Status state={editor.test} />
        <fieldset disabled={pending} className="grid gap-4 sm:grid-cols-2">
          {fields[tab].map(f => <div key={f.key} className="space-y-1">
            <Label htmlFor={"field-" + f.key}>{f.label}</Label>
            {f.type === "select" ? <select id={"field-" + f.key} className="w-full border rounded-md p-2" value={editor.values[f.key] || ""} onChange={e => field(f.key, e.target.value)}>
              {Object.entries(securityOptions).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
            </select> : <Input id={"field-" + f.key} type={f.type || "text"} value={editor.values[f.key] || ""} autoComplete={f.type === "password" ? "new-password" : "off"}
              placeholder={editor.secrets.includes(f.key) ? "••••••••" : undefined} onChange={e => field(f.key, e.target.value)}
              aria-invalid={!!errors[f.key]} aria-describedby={"help-" + f.key} />}
            <p className="text-xs text-muted-foreground" id={"help-" + f.key}>{f.help}</p>
            {errors[f.key] && <p role="alert" className="text-xs text-red-700">{errors[f.key]}</p>}
          </div>)}
          {tab === "smtp" && <div><Label htmlFor="smtp-active">Durum</Label>
            <select className="block w-full rounded-md border p-2" id="smtp-active" value={editor.values.active} onChange={e => field("active", e.target.value)}>
              <option value="true">Aktif</option><option value="false">Pasif</option></select>
            <p className="text-xs text-muted-foreground">Mailing’de yalnızca aktif hesaplar seçilebilir.</p></div>}
        </fieldset>
        {(tab === "meta" || tab === "whatsapp") && <div className="text-xs"><strong>Webhook adresi</strong>
          <p className="select-all">{window.location.origin}/api/webhooks/{tab === "meta" ? "instagram" : "whatsapp"}</p></div>}
        {tab === "meta_capi" && editor.values.datasetId && <p className="text-xs select-all">API uç noktası · https://graph.facebook.com/v25.0/{editor.values.datasetId}/events</p>}
        <div className="flex gap-2"><Button type="button" variant="outline" disabled={pending} onClick={() => void submit("test")}>Bağlantıyı test et</Button>
          <Button type="submit" disabled={pending}>Kaydet</Button></div>
      </form>}
      {notice && <p role="status">{notice}</p>}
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
