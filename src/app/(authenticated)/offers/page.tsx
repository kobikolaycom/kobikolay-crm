import {BulkControls} from "@/components/mailings/BulkControls";
import Link from "next/link";
import { reportAccessForUser } from "@/lib/report-access";
import { auth } from "@/auth";
import prisma from "@/lib/prisma";
import { DeliveryHistory } from "@/components/mailings/DeliveryHistory";
import { bulkHistory, mailingRunFields, runSummary } from "@/services/MailingService";
import { OfferHubService } from "@/services/OfferHubService";
import { PageHeader } from "@/components/layout/PageHeader";
import CommunicationHub from "./CommunicationHub";

export const dynamic = "force-dynamic";

export default async function OffersPage({ searchParams }: { searchParams: Promise<{ mailPage?: string }> }) {
  const { mailPage } = await searchParams;
  const user = (await auth())?.user;
  const access = await reportAccessForUser(user?.id);
  const [entries, recent, open, bulk] = await Promise.all([
    OfferHubService.getHubEntries({}),
    prisma.campaign.findMany({ where: { ownerId: { not: null }, status: { not: "SENDING" } }, orderBy: { createdAt: "desc" }, take: 100, select: mailingRunFields }),
    prisma.campaign.findMany({ where: { ownerId: { not: null }, status: "SENDING" }, orderBy: { createdAt: "desc" }, select: { ...mailingRunFields, ownerId: true } }),
    bulkHistory(access?.allCategories ? undefined : access?.categoryIds || []),
  ]);

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <PageHeader
        title="Teklif & Tanıtım Merkezi"
        description="Tüm gönderilmiş teklifleri ve tanıtım e-postalarını tek panelden izleyin."
      />
      <section className="bg-white rounded-xl border p-5 space-y-3"><h2 className="font-semibold">Mailing geçmişi</h2>
        {bulk.map(run => <div key={run.id} className="border-t pt-2 text-sm">
          <strong>{run.templateName}</strong> · {run.categoryName} · {run.senders}<br />
          {run.createdAt.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })} · {run.total} alıcı · {run.sent} gönderildi · {run.pending} bekliyor · {run.problems} hata, ret veya atlama
        </div>)}
        {[...open, ...recent].map(row => {
          const r = runSummary(row);
          return <div key={r.id} className="border-t pt-2 text-sm"><strong>{r.name}</strong> · {r.categoryName} · {r.sender} · {r.sent}/{r.total}
            <span className="ml-2">{r.error ? "Duraklatıldı" : r.status === "SENDING" ? "Sürüyor" : r.status === "COMPLETED" ? "Tamamlandı" : "Durduruldu"}</span>
            {"ownerId" in row && row.ownerId === user?.id && <Link className="ml-3 underline" href={"/agents?" + new URLSearchParams({ categoryId: row.categoryId!, mailing: row.id })}>Gönderimi yönet</Link>}
          </div>;
        })}
        {!bulk.length && !open.length && !recent.length && <p>Henüz mailing başlatılmadı.</p>}
      </section>
      <BulkControls />
      <DeliveryHistory page={mailPage} />
      <CommunicationHub initialEntries={JSON.parse(JSON.stringify(entries))} />
    </div>
  );
}
