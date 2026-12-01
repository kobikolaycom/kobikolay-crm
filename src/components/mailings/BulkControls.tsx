"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
type Policy = {
  dailyLimit: number;
  minSeconds: number;
  maxSeconds: number;
  startHour: number;
  endHour: number;
  weekends: boolean;
  paused: boolean;
  reason: string;
};
type Usage = { name: string; limit: number; used: number };
type Summary = {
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
export function BulkControls() {
  const [data, setData] = useState<Summary | null>(null),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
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
    setBusy(true);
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
      setMessage(e instanceof Error ? e.message : "İşlem tamamlanamadı.");
    } finally {
      setBusy(false);
    }
  }
  const labels = {
    dailyLimit: "Genel günlük limit",
    minSeconds: "En az aralık (sn)",
    maxSeconds: "En çok aralık (sn)",
    startHour: "Başlangıç saati",
    endHour: "Bitiş saati",
  };
  return (
    <section className="bg-white rounded-xl border p-5 space-y-3">
      <h2 className="font-semibold">Toplu gönderim denetimi</h2>
      <p role="status">
        {!data
          ? "Durum yükleniyor"
          : !data.released
            ? data.releaseReason
            : data.policy.paused
              ? "Duraklatıldı · " + data.policy.reason
              : "Gönderim açık"}
      </p>
      <Button
        variant="destructive"
        disabled={busy}
        onClick={() => void act({ action: "pause" })}
      >
        Tüm toplu gönderimleri duraklat
      </Button>
      {data?.admin && (
        <>
          <Button
            disabled={busy || !data.released || !data.policy.paused}
            onClick={() => void act({ action: "resume" })}
          >
            Devam et
          </Button>
          <p>
            Bugün gönderilen {data.sent} · Deneme {data.used} · Genel kalan{" "}
            {Math.max(0, data.policy.dailyLimit - data.used)} · Kuyruk{" "}
            {data.queued} · Eski sistemde açık kampanya {data.legacyPending}
          </p>
          {[
            ["Kategori", data.categories],
            ["Hesap", data.accounts],
          ].map(([title, usage]) => (
            <div key={String(title)}>
              <strong>{String(title)}</strong>
              {(usage as Usage[]).map((r, i) => (
                <p key={i}>
                  {r.name} · Kullanılan {r.used} / {r.limit} · Kalan{" "}
                  {Math.max(0, r.limit - r.used)}
                </p>
              ))}
            </div>
          ))}
          <form
            className="flex flex-wrap gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void act({
                action: "policy",
                settings: {
                  ...Object.fromEntries(
                    Object.keys(labels).map((k) => [k, Number(f.get(k))]),
                  ),
                  weekends: f.has("weekends"),
                },
              });
            }}
          >
            {Object.entries(labels).map(([key, label]) => (
              <label key={key}>
                {label}
                <input
                  required
                  className="block border p-1 w-24"
                  type="number"
                  min={key === "minSeconds" || key === "maxSeconds" ? 60 : undefined}
                  name={key}
                  defaultValue={data.policy[key as keyof typeof labels]}
                />
              </label>
            ))}
            <label>
              <input
                type="checkbox"
                name="weekends"
                defaultChecked={data.policy.weekends}
              />{" "}
              Hafta sonu gönder
            </label>
            <Button disabled={busy}>Ayarları kaydet</Button>
          </form>
          <details>
            <summary>Geri dönüş, ret veya şikâyet kaydet</summary>
            <form
              className="space-x-2"
              onSubmit={(e) => {
                e.preventDefault();
                void act({
                  action: "feedback",
                  ...Object.fromEntries(new FormData(e.currentTarget)),
                });
              }}
            >
              <input
                required
                name="email"
                type="email"
                placeholder="Alıcı e-postası"
              />
              <input name="jobId" placeholder="Gönderim kayıt numarası" />
              <select name="kind">
                <option value="BOUNCED">Kalıcı geri dönüş</option>
                <option value="COMPLAINT">Şikâyet</option>
                <option value="REJECTED">Ret</option>
              </select>
              <Button disabled={busy}>Engel listesine al</Button>
            </form>
          </details>
          <a href="/api/bulk?export=1" className="underline">
            Son 30 günün gönderim geçmişini indir (CSV)
          </a>
          <h3>Son hatalar</h3>
          {!data.errors.length
            ? "Kayıt yok"
            : data.errors.map((r) => (
                <p key={r.id}>
                  {r.email} · {r.state} · {r.detail}
                </p>
              ))}
          <details>
            <summary>Son denetim kayıtları</summary>
            {data.audits.map((r) => (
              <p key={r.id}>
                {new Date(r.createdAt).toLocaleString("tr-TR", {
                  timeZone: "Europe/Istanbul",
                })}{" "}
                · {r.actor} · {r.action}
              </p>
            ))}
          </details>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
