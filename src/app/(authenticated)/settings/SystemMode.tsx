"use client";
import { messagingEnabled } from "@/lib/messaging";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Server, RefreshCw, AlertCircle } from "lucide-react";

export function SystemMode({ initial, allowMessageCleanup }: { initial: boolean; allowMessageCleanup: boolean }) {
  const [testMode, setTestMode] = useState(initial);
  const [isTestModePending, setIsTestModePending] = useState(false);
  const modeLock=useRef(false);
  const handleToggleTestMode = async (checked: boolean) => {
    if(modeLock.current)return;
    if(!navigator.onLine){toast.error("Bağlantı yok. Tekrar deneyin.");return;}
    modeLock.current=true;
    setIsTestModePending(true);
    try {
      const response = await fetch("/api/settings/integrations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tab: "system", enabled: checked }) });
      if (!response.ok) throw new Error();
      setTestMode(checked);
      toast.success(checked ? "Test modu aktif edildi. İşletmeler artık bağlı kayıtlarıyla birlikte silinebilir." : "Test modu kapatıldı. Canlı veri koruması aktif.");
    } catch {
      toast.error("İşlem gerçekleştirilemedi");
    } finally {
      modeLock.current=false;
      setIsTestModePending(false);
    }
  };

  const [isPurgingMessages, setIsPurgingMessages] = useState(false);

  const handlePurgeMessages = async () => {
    const confirmDelete = window.confirm(
      "⚠️ DİKKAT: Sistemdeki tüm WhatsApp, Instagram, Messenger sohbetleri ve mesaj geçmişi kalıcı olarak silinecektir! Bu işlem geri alınamaz.\n\nDevam etmek istediğinizden emin misiniz?"
    );
    if (!confirmDelete) return;

    setIsPurgingMessages(true);
    try {
      const res = await fetch("/api/purge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target: "conversations" }),
      });

      const data = await res.json();
      if (res.ok) {
        toast.success(data.results?.[0] || "Tüm mesajlaşma verileri başarıyla temizlendi!");
      } else {
        toast.error(data.error || "Temizleme işlemi gerçekleştirilemedi");
      }
    } catch {
      toast.error("Bir hata oluştu");
    } finally {
      setIsPurgingMessages(false);
    }
  };



  return (<>
      {/* Test Mode Toggle - Only for Super Admin */}
      {(
        <div className="min-w-0 bg-gradient-to-r from-violet-50 to-indigo-50 dark:from-slate-900 dark:to-slate-800 rounded-2xl border border-indigo-100 dark:border-slate-700 shadow-sm overflow-hidden p-4 xl:p-6">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="flex min-w-0 items-start gap-3">
              <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 shadow-sm transition-all duration-300 ${testMode ? 'bg-amber-500 text-white animate-pulse' : 'bg-indigo-600 text-white'}`}>
                {testMode ? <RefreshCw size={24} /> : <Server size={24} />}
              </div>
              <div className="min-w-0">
                <h3 className="font-bold text-slate-800 dark:text-slate-100 flex flex-wrap items-center gap-2 text-base xl:text-lg">
                  Sistem Çalışma Modu (İşletme Silme Kilidi)
                  {testMode ? (
                    <Badge className="bg-amber-500 hover:bg-amber-600 border-none text-white text-[10px] font-bold px-2 py-0.5 rounded-full">TEST / SEED MODU</Badge>
                  ) : (
                    <Badge className="bg-indigo-600 hover:bg-indigo-700 border-none text-white text-[10px] font-bold px-2 py-0.5 rounded-full">CANLI KORUMA MODU</Badge>
                  )}
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 mt-1 max-w-2xl leading-relaxed">
                  {testMode
                    ? "⚠️ DİKKAT: Test modu aktif! Adminler işletmeleri silerken bağlı tüm geçmiş yazışmaları, teklifleri ve aktiviteleri veritabanından kalıcı olarak temizler (Cascade Delete)."
                    : "🔒 GÜVENLİ: Canlı mod aktif. İşletmeler yanlışlıkla silinemez; bağlı herhangi bir geçmiş yazışma veya işlem varsa silme işlemi engellenir."
                  }
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0 self-end md:self-center">
              <span className={`text-xs font-bold uppercase tracking-wider transition-colors duration-300 ${testMode ? 'text-amber-600' : 'text-slate-500'}`}>
                {testMode ? 'Test Modu Açık' : 'Güvenli Kilit Aktif'}
              </span>
              <button
                disabled={isTestModePending}
                onClick={() => handleToggleTestMode(!testMode)}
                role="switch" aria-checked={testMode} aria-label="Test modu"
                className={`relative inline-flex items-center h-7 w-14 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-300 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-opacity-75 ${
                  testMode ? 'bg-amber-500 animate-pulse' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span className="sr-only">Test modu</span>
                <span
                  aria-hidden="true"
                  className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-lg ring-0 transition-transform duration-300 ease-in-out ${
                    testMode ? 'translate-x-7' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>
          {messagingEnabled && allowMessageCleanup && testMode && (
            <div className="mt-5 pt-4 border-t border-amber-200/50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 animate-in slide-in-from-top-2 duration-300">
              <div>
                <h4 className="font-bold text-slate-800 dark:text-slate-200 text-sm">💬 Mesajlaşma & Sohbet Temizliği</h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Sistemde birikmiş tüm omnichannel canlı sohbetleri ve mesajlaşma geçmişini tek tıkla veritabanından kalıcı olarak silebilirsiniz.</p>
              </div>
              <Button
                disabled={isPurgingMessages}
                onClick={handlePurgeMessages}
                variant="outline"
                className="rounded-xl text-rose-600 border-rose-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-300 w-full sm:w-auto shrink-0 font-bold transition-all flex items-center justify-center gap-2"
              >
                {isPurgingMessages ? <RefreshCw className="animate-spin" size={16} /> : <AlertCircle size={16} />}
                Tüm Mesajlaşmaları Temizle
              </Button>
            </div>
          )}
        </div>
      )}

  </>);
}
