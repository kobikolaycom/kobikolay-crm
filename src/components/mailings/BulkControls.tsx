"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Pause, Play, Loader2, Mail, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ResponsiveSelect } from "@/components/ui/responsive-select";
import { validMailingWindow, type MailingWindow } from "@/lib/bulk/window";
type Policy = MailingWindow & {
  dailyLimit: number;
  minSeconds: number;
  maxSeconds: number;
  paused: boolean;
  reason: string;
};
type Usage = { name: string; limit: number; used: number };
type Summary = {
  intro?: {first:string; last:string; count:number; limit:number; daily1020:boolean; heldUntil:number|null} | null;
  policy: Policy;
  released: boolean;
  releaseReason: string | null;
  admin: boolean;
  sent: number;
  used: number;
  queued: number;
  legacyPending: number;
  categories: Usage[];
  accounts: Usage[];
  errors: { id: string; email: string; state: string; detail: string }[];
  audits: { id: string; actor: string; action: string; createdAt: string }[];
};
const clockChoices = (count: number) => Array.from({length:count}, (_, n) => ({value:String(n),label:String(n).padStart(2,"0")}));
const hours = clockChoices(24);
const endHours = clockChoices(25);
const minutes = clockChoices(60);
function MailingClock({prefix,label,hour,minute,disabled}: {
  prefix:"start"|"end"; label:string; hour:number; minute:number; disabled:boolean;
}) {
  const [selectedHour,setHour] = useState(String(hour));
  const [selectedMinute,setMinute] = useState(String(minute));
  const midnight = prefix === "end" && selectedHour === "24";
  const selectClass = "w-full min-w-0 h-10 rounded-md border bg-white px-2 text-sm";
  return <fieldset className="min-w-0 text-sm space-y-1.5">
    <legend>{label} (TSİ)</legend>
    <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] xl:w-40 items-center gap-1">
      <ResponsiveSelect label={label + " · Saat"} name={prefix+"Hour"} value={selectedHour}
        choices={prefix==="end"?endHours:hours} className={selectClass} disabled={disabled} required
        onChange={value=>{setHour(value);if(value==="24")setMinute("0");}} />
      <span aria-hidden="true">:</span>
      <ResponsiveSelect label={label + " · Dakika"} name={prefix+"Minute"} value={midnight?"0":selectedMinute}
        choices={midnight?minutes.slice(0,1):minutes} className={selectClass} disabled={disabled} required onChange={setMinute}/>
    </div>
  </fieldset>;
}
export function BulkControls() {
  const [data, setData] = useState<Summary | null>(null),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [feedbackKind,setFeedbackKind] = useState("BOUNCED");
  const refresh = useCallback(async () => {
    const r = await fetch("/api/bulk", { cache: "no-store" });
    if (!r.ok) throw new Error("Durum yüklenemedi.");
    setData(await r.json());
  }, []);
  useEffect(() => {
    const load = () =>
      refresh().catch(() => setMessage("Gönderim durumu alınamadı."));
    void load();
    const timer = setInterval(load, 30000);
    return () => clearInterval(timer);
  }, [refresh]);
  async function act(body: object) {
    if(lock.current)return;
    if(!navigator.onLine){setMessage("Bağlantı yok. Ayarlarınız korundu. Tekrar deneyin.");return;}
    lock.current=true;
    setBusy(true);
    setMessage("");
    try {
      const r = await fetch("/api/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!r.ok)
        throw new Error((await r.json()).error || "İşlem tamamlanamadı.");
      await refresh();
      setMessage("İşlem kaydedildi.");
    } catch (e) {
      setMessage(e instanceof TypeError ? "Sunucudan yanıt alınamadı. Güncel durumu kontrol edip tekrar deneyin." : e instanceof Error ? e.message : "İşlem tamamlanamadı.");
    } finally {
      lock.current=false;
      setBusy(false);
    }
  }
  const labels = {
    dailyLimit: "Genel günlük limit",
    minSeconds: "En az aralık (sn)",
    maxSeconds: "En çok aralık (sn)",
  };
  const sendingAllowed=!!data?.released&&!data.policy.paused;
  const statusReason=!data?"Durum yükleniyor":!data.released?data.releaseReason:data.policy.paused?"Duraklatıldı · "+data.policy.reason:"Gönderim açık";
  const resumeDisabled=busy||!data?.released||!data.policy.paused;
  return (
    <>
    <section className="min-w-0 bg-white rounded-xl border p-4 xl:p-5 space-y-4" aria-label="Toplu gönderim denetimi">
      <h2 className="font-semibold flex items-center gap-2"><ShieldCheck className="size-5 text-blue-600"/>Toplu gönderim denetimi</h2>
      {data?.admin && data.intro && (
        <div className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm leading-6 text-slate-800">
          <strong>Acente Muhasebe · Otomatik tanıtım</strong>
          <p>Bugün {data.intro.count} gönderim denemesi{data.intro.limit ? " · Günlük sınır " + data.intro.limit : " · Gönderim saati dışında"}</p>
          {data.intro.daily1020
            ? <p>Her gün 10.20–17.00 · İstanbul saati · Günlük en fazla 250 deneme · Başlangıç {data.intro.first.split("-").reverse().join(".")}</p>
            : <p>Pzt 10.00 · Sal 10.10 · Çar 10.20 · Per 10.30 · Cum 11.00 (250 firma) · Cmt 17.00 (100 firma) · Pazar kapalı</p>}
          {data.intro.heldUntil && <p className="font-medium text-amber-800">Göndericinin günlük kotası doldu. {new Date(data.intro.heldUntil).toLocaleString("tr-TR",{timeZone:"Europe/Istanbul"})} sonrasında uygun ilk gönderim saatinde yeniden denenecek.</p>}
          <p>TÜRSAB numarası büyükten küçüğe · En az 1 dakika aralık · Her 50 gönderimde 10 dakika mola</p>
          <p>Son gün {data.intro.last.split("-").reverse().join(".")} · Genel duraklatma düğmesi otomatik gönderimi de durdurur.</p>
          <p>Gönderici kotası dolduğunda ilgili hesap 24 saat bekler. Kalıcı alıcı hataları ayrı izlenir. Spam/politika reddinde anında durur. Yeni retler için son 50 denemede belirsiz ret sınırı %5, toplam ret sınırı %10 (en az 10 deneme).</p>
        </div>
      )}
      <div role="status" className="space-y-2 min-h-16 xl:min-h-0">
        <span className={"inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium "+(data?sendingAllowed?"bg-emerald-50 text-emerald-700":"bg-red-50 text-red-700":"bg-slate-100 text-slate-500")}>
          <span className="size-2.5 rounded-full bg-current shrink-0" aria-hidden="true"/>{!data?"Yükleniyor":sendingAllowed?"Gönderim açık":"Gönderim kapalı"}
        </span>
        <p className="text-sm text-slate-600 break-words">{statusReason}</p>
      </div>
      <div className="hidden xl:flex flex-wrap gap-2">
      <Button
        variant="destructive"
        disabled={busy}
        onClick={() => void act({ action: "pause" })}
      >
        <Pause className="size-4 mr-2"/>Tüm toplu gönderimleri duraklat
      </Button>
      {data?.admin&&<Button disabled={resumeDisabled} onClick={()=>void act({action:"resume"})}>Devam et</Button>}
      </div>
      {data?.admin && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-2 xl:grid-cols-5 gap-2" aria-label="Gönderim sayaçları">
            {[["Bugün gönderilen",data.sent],["Deneme",data.used],["Genel kalan",Math.max(0,data.policy.dailyLimit-data.used)],["Kuyruk",data.queued],["Eski açık kampanya",data.legacyPending]].map(([label,value])=><div key={label} className="min-w-0 rounded-xl border bg-slate-50 px-3 py-3">
              <p className="text-xs font-medium text-slate-600 break-words">{label}</p><p className="text-xl font-semibold tabular-nums mt-1">{Number(value).toLocaleString("tr-TR")}</p>
            </div>)}
          </div>
          {[
            ["Kategori", data.categories],
            ["Hesap", data.accounts],
          ].map(([title, usage]) => (
            <div key={String(title)} className="space-y-2">
              <strong className="text-sm">{String(title)}</strong>
              <div className="grid gap-2 md:grid-cols-2">
              {(usage as Usage[]).map((r, i) => (
                <div key={i} className="min-w-0 flex flex-wrap items-center justify-between gap-2 border rounded-lg p-3 text-sm">
                  <span className="min-w-0 break-words font-medium">{r.name}</span><span className="rounded-full bg-slate-100 px-2 py-1 text-xs tabular-nums">Kullanılan {r.used}/{r.limit} · Kalan {Math.max(0,r.limit-r.used)}</span>
                </div>
              ))}
              </div>
            </div>
          ))}
          <form
            className="grid grid-cols-1 sm:grid-cols-2 xl:flex xl:flex-wrap gap-3 border-t pt-4"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const window = {startHour:Number(f.get("startHour")),startMinute:Number(f.get("startMinute")),
                endHour:Number(f.get("endHour")),endMinute:Number(f.get("endMinute"))};
              if (!validMailingWindow(window)) {
                setMessage("Bitiş saati başlangıçtan sonra olmalıdır. Gece yarısı için 24:00 seçin.");
                return;
              }
              void act({
                action: "policy",
                settings: {
                  ...Object.fromEntries(
                    Object.keys(labels).map((k) => [k, Number(f.get(k))]),
                  ),
                  ...window,
                  weekends: f.has("weekends"),
                },
              });
            }}
          >
            {Object.entries(labels).map(([key, label]) => (
              <label className="min-w-0 text-sm grid gap-1.5" key={key}>
                {label}
                <Input
                  required
                  className="w-full xl:w-24"
                  type="number"
                  min={key === "minSeconds" || key === "maxSeconds" ? 60 : undefined}
                  name={key}
                  defaultValue={data.policy[key as keyof typeof labels]}
                />
              </label>
            ))}
            <MailingClock key={"start:"+data.policy.startHour+":"+data.policy.startMinute} prefix="start" label="Başlangıç saati" hour={data.policy.startHour} minute={data.policy.startMinute} disabled={busy}/>
            <MailingClock key={"end:"+data.policy.endHour+":"+data.policy.endMinute} prefix="end" label="Bitiş saati" hour={data.policy.endHour} minute={data.policy.endMinute} disabled={busy}/>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="weekends"
                defaultChecked={data.policy.weekends}
              />{" "}
              Manuel kampanyalarda hafta sonu gönder
            </label>
            <Button disabled={busy} className="self-end">{busy?"İşleniyor…":"Ayarları kaydet"}</Button>
            <p className="basis-full col-span-full text-xs text-muted-foreground">Türkiye saati • 24 saat biçimi • Bitiş 24:00, gün sonunu ifade eder.</p>
          </form>
          <details className="rounded-xl border p-3">
            <summary className="font-medium cursor-pointer text-sm">Geri dönüş, ret veya şikâyet kaydet</summary>
            <form
              className="grid grid-cols-1 md:grid-cols-2 xl:flex xl:flex-wrap gap-3 pt-3"
              onSubmit={(e) => {
                e.preventDefault();
                void act({
                  action: "feedback",
                  ...Object.fromEntries(new FormData(e.currentTarget)),
                });
              }}
            >
              <Input
                required
                name="email"
                type="email"
                placeholder="Alıcı e-postası"
                aria-label="Alıcı e-postası"
                className="xl:w-56"
              />
              <Input name="jobId" aria-label="Gönderim kayıt numarası" placeholder="Gönderim kayıt numarası" className="xl:w-52"/>
              <ResponsiveSelect name="kind" label="Geri dönüş türü" value={feedbackKind} onChange={setFeedbackKind}
                className="h-10 rounded-lg border px-3 text-sm"
                choices={[{value:"BOUNCED",label:"Kalıcı geri dönüş"},{value:"COMPLAINT",label:"Şikâyet"},{value:"REJECTED",label:"Ret"}]}/>
              <Button disabled={busy}>Engel listesine al</Button>
            </form>
          </details>
          <a href="/api/bulk?export=1" className="flex items-center gap-2 underline break-words text-sm">
            <Mail className="size-4 shrink-0"/>
            Son 30 günün gönderim geçmişini indir (CSV)
          </a>
          <h3 className="font-semibold text-sm">Son hatalar</h3>
          {!data.errors.length
            ? "Kayıt yok"
            : data.errors.map((r) => (
                <p key={r.id} className="text-sm break-all">
                  {r.email} · {r.state} · {r.detail}
                </p>
              ))}
          <details className="rounded-xl border p-3">
            <summary className="font-medium cursor-pointer text-sm">Son denetim kayıtları</summary>
            {data.audits.map((r) => (
              <p key={r.id} className="text-sm break-words">
                {new Date(r.createdAt).toLocaleString("tr-TR", {
                  timeZone: "Europe/Istanbul",
                })}{" "}
                · {r.actor} · {r.action}
              </p>
            ))}
          </details>
        </>
      )}
      {message && <p role="status" className="text-sm break-words">{message}</p>}
    </section>
    <div className="crm-bulk-actions crm-page-actions xl:hidden grid gap-2">
      <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
        <span className={"size-2.5 shrink-0 rounded-full "+(sendingAllowed?"bg-emerald-600":data?"bg-red-600":"bg-slate-400")} aria-hidden="true"/>
        {message||(!data?"Gönderim durumu yükleniyor":sendingAllowed?"Gönderim açık":"Gönderim kapalı")}
      </div>
      <div className="flex gap-2">
        <Button variant="destructive" className="flex-1 min-w-0 gap-1.5 h-auto" aria-label="Tüm toplu gönderimleri duraklat" disabled={busy} onClick={()=>void act({action:"pause"})}>
          {busy?<Loader2 className="size-4 animate-spin"/>:<Pause className="size-4"/>}Durdur
        </Button>
        {data?.admin&&<Button className="flex-1 min-w-0 gap-1.5 h-auto" disabled={resumeDisabled} onClick={()=>void act({action:"resume"})}><Play className="size-4"/>Devam et</Button>}
      </div>
    </div>
    </>
  );
}
