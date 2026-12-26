"use client";

import { useState } from "react";
import { useLockedTransition } from "@/components/ui/use-locked-transition";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { DailyReportSettings as Settings } from "@/services/daily-report-settings";
import { saveDailyReportSettingsAction, sendDailyReportTestAction } from "./daily-report-actions";

export function DailyReportSettings({ settings }: { settings: Settings }) {
  const [saved, setSaved] = useState(settings);
  const [email, setEmail] = useState(settings.email);
  const [time, setTime] = useState(settings.time);
  const [retryScheduling, setRetryScheduling] = useState(false);
  const [message, setMessage] = useState("");
  const {pending,run:startTransition}=useLockedTransition(()=>setMessage("Bağlantı yok. Ayarlarınız korundu. Tekrar deneyin."));
  const dirty = email.trim() !== saved.email || time !== saved.time;

  function save() {
    startTransition(async () => {
      setMessage("");
      try {
        const result = await saveDailyReportSettingsAction({ email, time });
        if (result.saved) {
          setSaved(result.saved);
          setEmail(result.saved.email);
          setTime(result.saved.time);
          setRetryScheduling(Boolean(result.error));
        }
        setMessage(result.error || "Yönetici raporu ayarları kaydedildi.");
      } catch {
        setMessage("Rapor ayarları kaydedilemedi. Tekrar deneyin.");
      }
    });
  }

  function sendTest() {
    startTransition(async () => {
      setMessage("");
      try {
        const result = await sendDailyReportTestAction();
        setMessage(result.success ? "Test raporu kayıtlı yönetici adresine gönderildi." : result.error || "Test raporu gönderilemedi.");
      } catch {
        setMessage("Test raporu gönderilemedi. SMTP bağlantısını kontrol edin.");
      }
    });
  }

  return (
    <section className="glass-card min-w-0 rounded-2xl p-4 xl:p-6 border shadow-sm space-y-4" aria-labelledby="daily-report-heading">
      <h2 id="daily-report-heading" className="font-semibold">Yönetici raporları</h2>
      <p className="text-sm text-muted-foreground">Günlük, haftalık ve aylık raporlar yalnızca aşağıdaki adrese, Sistem SMTP hesabından gönderilir. Günlük özet, Acente Muhasebe tanıtımlarını ve ekip içindeki görevleri içerir. Haftalık ve aylık raporlar tüm kategorileri ayrı ayrı gösterir.</p>
      <p className="text-sm text-muted-foreground">Günlük rapor 23.59’da o günün gönderim anına kadar olan hareketlerini, diğer saatlerde önceki takvim gününü özetler. Test raporu örnek verilerle hazırlanır.</p>
      <p className="text-sm text-muted-foreground">Haftalık: Pazar 00:00 · Aylık: ayın ilk günü 00:00 (Türkiye saati).</p>
      <form onSubmit={event => { event.preventDefault(); save(); }} className="space-y-4">
        <div className="flex flex-wrap gap-4">
          <div className="w-full sm:max-w-sm space-y-2">
            <Label htmlFor="daily-report-email">Yönetici e-posta adresi</Label>
            <Input id="daily-report-email" type="email" maxLength={254} required disabled={pending}
              value={email} onChange={event => setEmail(event.target.value)} />
          </div>
          <div className="min-w-0 w-full sm:w-auto space-y-2">
            <Label htmlFor="daily-report-time">Günlük rapor saati (Türkiye)</Label>
            <Input id="daily-report-time" type="time" required disabled={pending}
              value={time} onChange={event => setTime(event.target.value)} />
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button className="h-auto whitespace-normal text-left px-3 py-2" type="submit" disabled={pending || !email.trim() || !time}>
            {retryScheduling && !dirty ? "Planlamayı tekrar dene" : "Rapor ayarlarını kaydet"}
          </Button>
          <Button className="h-auto whitespace-normal text-left px-3 py-2" type="button" variant="outline" disabled={pending || dirty || !saved.email} onClick={sendTest}>Kayıtlı adrese test raporu gönder</Button>
        </div>
        {message && <p role="status" className="text-sm">{message}</p>}
      </form>
    </section>
  );
}
