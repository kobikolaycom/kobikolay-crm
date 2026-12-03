"use client";

import { useState, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Image from "next/image";
import { errorMessage } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { MailX, CheckCircle2, ShieldAlert, Loader2, ShieldCheck } from "lucide-react";

const brands = [
  { name: "Acente Yazılım", src: "/unsubscribe-brands/acente-yazilim.png", width: 1549, height: 168 },
  { name: "Acente Muhasebe", src: "/unsubscribe-brands/acente-muhasebe.png", width: 900, height: 78 },
  { name: "Kobi Seyahat", src: "/unsubscribe-brands/kobi-seyahat.png", width: 900, height: 183 },
];

function BrandFooter() {
  return (
    <footer className="w-full max-w-2xl text-center">
      <div className="flex items-center justify-center gap-3 text-[11px] font-semibold uppercase tracking-[0.15em] text-slate-500">
        <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
        <span>Markalarımız</span>
        <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
      </div>
      <div className="mt-4 flex flex-wrap justify-center gap-2.5 sm:gap-3">
        {brands.map((brand) => (
          <div key={brand.name} className="flex min-w-0 basis-[calc(50%-6px)] items-center justify-center rounded-xl border border-slate-200/80 bg-white px-3 py-4 sm:basis-[calc((100%-24px)/3)] sm:px-4 sm:py-5">
            <Image src={brand.src} alt={brand.name} width={brand.width} height={brand.height} unoptimized className="h-8 w-full max-w-[168px] object-contain sm:h-10" />
          </div>
        ))}
      </div>
      <p className="mt-5 text-xs font-medium leading-relaxed text-slate-500">
        © {new Date().getFullYear()} Kobi Kolay Yazılım Limited Şirketi · Tüm hakları saklıdır.
      </p>
    </footer>
  );
}

function UnsubscribeContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  const jobId = searchParams.get("jobId");

  return <UnsubscribeForm key={token + ":" + jobId} token={token} jobId={jobId} />;
}

function UnsubscribeForm({ token, jobId }: { token: string | null; jobId: string | null }) {
  const [loading, setLoading] = useState(Boolean(token));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(token ? null : "Geçersiz veya eksik bağlantı token'ı. Lütfen e-postanızdaki bağlantıyı kontrol edin.");
  const [agencyData, setAgencyData] = useState<{ companyName: string; isUnsubscribed: boolean } | null>(null);
  const [confirmUnsubscribe, setConfirmUnsubscribe] = useState(false);
  const [success, setSuccess] = useState(false);

  // Token'ı doğrula
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    const params = new URLSearchParams({token, ...(jobId ? {jobId} : {})});
    fetch(`/api/unsubscribe?${params}`, {signal: controller.signal, cache:"no-store"})
      .then((res) => {
        if (!res.ok) {
          throw new Error("İşletme bulunamadı veya bağlantı süresi dolmuş.");
        }
        return res.json();
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        setAgencyData(data);
        if (data.isUnsubscribed) {
          setSuccess(true);
        }
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(errorMessage(err, "İşletme bilgileri alınamadı."));
        setLoading(false);
      });
    return () => controller.abort();
  }, [token, jobId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!confirmUnsubscribe) {
      alert("Lütfen e-posta listesinden çıkmak istediğinizi onaylayın.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, ...(jobId ? {jobId} : {}), confirm: true }),
      });

      if (!res.ok) {
        throw new Error("Abonelikten çıkma işlemi başarısız oldu.");
      }

      setSuccess(true);
    } catch (err) {
      setError(errorMessage(err, "Bir sunucu hatası oluştu."));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div role="status" className="flex min-h-[320px] flex-col items-center justify-center p-8">
        <Loader2 className="mb-4 h-8 w-8 animate-spin text-[#2866A7]" aria-hidden="true" />
        <p className="text-sm font-medium text-slate-500">İşletme bilgileri doğrulanıyor...</p>
      </div>
    );
  }

  if (error && !success) {
    return (
      <div className="text-center p-6 sm:p-10">
        <div className="mx-auto mb-6 flex size-14 items-center justify-center rounded-2xl border border-red-100 bg-red-50 text-red-600">
          <ShieldAlert size={26} aria-hidden="true" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 mb-2">Bağlantı Hatası</h2>
        <p className="text-sm text-slate-500 leading-relaxed max-w-sm mx-auto mb-6">{error}</p>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed text-slate-600">
          Destek veya e-posta listesinden ayrılma talepleriniz için <a href="mailto:info@kobikolay.com" className="break-all font-semibold text-[#2866A7] underline underline-offset-4">info@kobikolay.com</a> adresinden bize ulaşabilirsiniz.
        </div>
      </div>
    );
  }

  if (success) {
    return (
      <div role="status" className="p-6 text-center sm:p-10">
        <div className="mx-auto mb-6 flex size-14 items-center justify-center rounded-2xl border border-emerald-100 bg-emerald-50 text-emerald-600">
          <CheckCircle2 size={28} aria-hidden="true" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 mb-2">Abonelikten Ayrıldınız</h2>
        <p className="text-sm text-slate-500 leading-relaxed max-w-md mx-auto mb-6">
          <strong className="break-words">{agencyData?.companyName || "İşletmeniz"}</strong> için e-posta listesinden ayrılma tercihiniz kaydedildi. Tanıtım ve kampanya e-postaları durduruldu.
        </p>
        <p className="border-t border-slate-200 pt-4 text-xs leading-relaxed text-slate-500">
          Tercihinize saygı duyuyoruz. Bu sayfayı kapatabilirsiniz.
        </p>
      </div>
    );
  }

  return (
    <div className="p-5 sm:p-8">
      <div className="mb-6 flex items-center gap-3.5">
        <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl border border-blue-100 bg-blue-50 text-[#2866A7]">
          <MailX size={23} aria-hidden="true" />
        </div>
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900">E-posta Listesinden Çık</h2>
          <p className="mt-1 text-sm text-slate-500">Abonelik tercihlerinizi güncelleyin.</p>
        </div>
      </div>

      <p className="mb-6 break-words text-sm leading-relaxed text-slate-600">
        Merhaba <strong className="font-semibold text-slate-900">{agencyData?.companyName}</strong>,<br />
        Kobi Kolay ve markalarımızdan tanıtım e-postası almak istemiyorsanız aşağıdaki seçimi onaylayabilirsiniz.
      </p>

      <form onSubmit={handleSubmit} className="space-y-5">
        <Label
          htmlFor="confirm"
          className={`flex items-start gap-3 p-4 rounded-xl border transition-all cursor-pointer select-none ${
            confirmUnsubscribe
              ? "bg-blue-50/50 border-blue-300 ring-2 ring-blue-50"
              : "bg-slate-50/50 hover:bg-slate-50 border-slate-200"
          }`}
        >
          <Checkbox 
            id="confirm" 
            checked={confirmUnsubscribe}
            onCheckedChange={(checked) => setConfirmUnsubscribe(checked === true)}
            className="mt-0.5 size-5 border-slate-400 data-[state=checked]:border-[#2866A7] data-[state=checked]:bg-[#2866A7]"
          />
          <span className="grid gap-1">
            <span className="text-sm font-semibold text-slate-900 cursor-pointer">
              E-posta listesinden çıkmak istiyorum.
            </span>
            <span className="text-sm text-slate-500 leading-relaxed">
              Bu tercihi onayladığınızda ilgili adresler için tanıtım ve kampanya e-postaları durdurulur.
            </span>
          </span>
        </Label>

        <div className="flex items-start gap-2.5 rounded-lg bg-slate-50 px-3 py-3 text-xs leading-relaxed text-slate-600">
          <ShieldCheck size={17} className="shrink-0 text-[#2866A7]" aria-hidden="true" />
          <span>Tercihiniz güvenli şekilde kaydedilir. Ayrılmak için giriş yapmanız gerekmez.</span>
        </div>

        <div className="flex flex-col gap-2.5 border-t border-slate-200 pt-5 sm:flex-row">
          <Button 
            type="submit" 
            disabled={submitting || !confirmUnsubscribe} 
            className="h-12 flex-1 gap-2 rounded-xl bg-[#2866A7] px-4 font-semibold text-white shadow-none hover:bg-[#20578F] active:scale-100"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            Aboneliği Sonlandır
          </Button>
          <Button 
            type="button" 
            variant="outline" 
            onClick={() => window.close()}
            className="h-12 rounded-xl border-slate-200 px-5 text-slate-600 shadow-none hover:bg-slate-50 active:scale-100"
          >
            Sayfayı Kapat
          </Button>
        </div>
      </form>
    </div>
  );
}

export default function UnsubscribePage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-7 bg-slate-50 px-4 py-8 sm:gap-8 sm:px-6 sm:py-12">
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_8px_36px_rgba(15,23,42,0.06)]">
        <header className="flex flex-col items-center gap-2 border-b border-slate-200 bg-white px-5 py-6 text-center sm:px-8 sm:py-7">
          <h1 className="m-0">
            <Image src="/unsubscribe-brands/kobi-kolay.png" alt="Kobi Kolay" width={299} height={65} unoptimized className="h-auto w-[196px] max-w-full" />
          </h1>
          <p className="text-xs font-medium text-slate-500">Kobi Kolay Yazılım Limited Şirketi</p>
          <p className="text-sm font-semibold text-[#2866A7]">kobikolay.com</p>
        </header>

        {/* Dynamic Content */}
        <Suspense fallback={
          <div role="status" className="flex min-h-[320px] flex-col items-center justify-center p-8">
            <Loader2 className="mb-4 h-8 w-8 animate-spin text-[#2866A7]" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-500">Sayfa yükleniyor...</p>
          </div>
        }>
          <UnsubscribeContent />
        </Suspense>
      </div>

      <BrandFooter />
    </main>
  );
}
