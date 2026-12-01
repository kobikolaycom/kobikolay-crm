import { PageHeader } from "@/components/layout/PageHeader";
import { ShieldCheck, Server, Key, Paintbrush, ArrowRight } from "lucide-react";
import { agencyActor } from "@/lib/agency-access";
import { isLocalTestResetEnvironment } from "@/lib/agency-test-reset";
import { SystemMode } from "./SystemMode";
import { SystemSettingService } from "@/services/SystemSettingService";
import Link from "next/link";

import { getDailyReportSettingsForAdmin } from "./daily-report-actions";
import { DailyReportSettings } from "./DailyReportSettings";
import { getReportCategorySettings } from "./report-category-actions";
import { ReportCategorySettings } from "./ReportCategorySettings";

export default async function SettingsPage() {
  const [reportSettings, dailySettings, actor] = await Promise.all([getReportCategorySettings(), getDailyReportSettingsForAdmin(), agencyActor()]);
  const isAdmin = actor?.canDelete === true;
  const testMode = isAdmin && (await SystemSettingService.get("system", "testMode")) === "true";

  return (
    <div className="min-w-0 space-y-5 xl:space-y-8 p-4 md:p-6 xl:p-8">
      <PageHeader
        title="Sistem Ayarları"
        description="KobiKolay CRM platformunun genel ayarlarını ve API anahtarlarını yönetin."
      />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 xl:gap-6">
        <Link href="/settings/corporate" className="glass-card rounded-2xl p-6 border shadow-sm flex gap-4 hover:border-primary/50 hover:bg-primary/[0.02] transition-all cursor-pointer">
          <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center text-primary shrink-0">
            <Paintbrush />
          </div>
          <div className="flex-1">
            <h3 className="font-semibold mb-1">Kurumsal Kimlik</h3>
            <p className="text-sm text-muted-foreground mb-4">Şirket logosu ve kurumsal görsel kimlik ayarları.</p>
            <div className="flex items-center text-xs font-semibold text-primary">
              Yönet <ArrowRight className="ml-1 w-3 h-3" />
            </div>
          </div>
        </Link>

        <Link href="/settings/integrations" className="glass-card rounded-2xl p-6 border shadow-sm flex gap-4 hover:border-primary/50 hover:bg-primary/[0.02] transition-all cursor-pointer">
          <div className="w-12 h-12 rounded-xl bg-orange-500/10 flex items-center justify-center text-orange-600 shrink-0">
            <Key />
          </div>
          <div className="flex-1">
            <h3 className="font-semibold mb-1">API & Entegrasyonlar</h3>
            <p className="text-sm text-muted-foreground mb-4">SMTP e-posta sunucusu, Meta ve Instagram API ayarları.</p>
            <div className="flex items-center text-xs font-semibold text-primary">
              Yönet <ArrowRight className="ml-1 w-3 h-3" />
            </div>
          </div>
        </Link>

        <Link href="/settings/roles" className="glass-card rounded-2xl p-6 border shadow-sm flex gap-4 hover:border-primary/50 hover:bg-primary/[0.02] transition-all cursor-pointer">
          <div className="w-12 h-12 rounded-xl bg-green-500/10 flex items-center justify-center text-green-600 shrink-0">
            <ShieldCheck />
          </div>
          <div className="flex-1">
            <h3 className="font-semibold mb-1">Yetki Paketleri</h3>
            <p className="text-sm text-muted-foreground mb-4">Sistemdeki yetki seviyelerini ve rol matrisini yönetin.</p>
            <div className="flex items-center text-xs font-semibold text-primary">
              Yönet <ArrowRight className="ml-1 w-3 h-3" />
            </div>
          </div>
        </Link>

        <Link href="/settings/users" className="glass-card rounded-2xl p-6 border shadow-sm flex gap-4 hover:border-primary/50 hover:bg-primary/[0.02] transition-all cursor-pointer">
          <div className="w-12 h-12 rounded-xl bg-purple-500/10 flex items-center justify-center text-purple-600 shrink-0">
            <Server />
          </div>
          <div className="flex-1">
            <h3 className="font-semibold mb-1">Personel Yönetimi</h3>
            <p className="text-sm text-muted-foreground mb-4">Şirket çalışanlarını ekleyin, pasife çekin veya rollerini güncelleyin.</p>
            <div className="flex items-center text-xs font-semibold text-primary">
              Yönet <ArrowRight className="ml-1 w-3 h-3" />
            </div>
          </div>
        </Link>
      </div>

      {isAdmin && <SystemMode initial={testMode} allowMessageCleanup={isLocalTestResetEnvironment()} />}
      {dailySettings && <DailyReportSettings settings={dailySettings} />}
      {reportSettings && (
        <ReportCategorySettings
          key={reportSettings.selectedId}
          categories={reportSettings.categories}
          selectedId={reportSettings.selectedId}
        />
      )}
    </div>
  );
}
