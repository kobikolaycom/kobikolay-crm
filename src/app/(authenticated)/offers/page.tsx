import {BulkControls} from "@/components/mailings/BulkControls";
import Link from "next/link";
import { agencyActor } from "@/lib/agency-access";
import prisma from "@/lib/prisma";
import { DeliveryHistory } from "@/components/mailings/DeliveryHistory";
import { bulkHistory, mailingRunFields, runSummary } from "@/services/MailingService";
import { OfferHubService } from "@/services/OfferHubService";
import { PageHeader } from "@/components/layout/PageHeader";
import CommunicationHub from "./CommunicationHub";

export const dynamic = "force-dynamic";

export default async function OffersPage({ searchParams }: { searchParams: Promise<{ mailPage?: string }> }) {
  const { mailPage } = await searchParams;
  const actor = await agencyActor();
  if (!actor) return <p role="alert" className="p-6">Oturum açmanız gerekiyor.</p>;
  const canReadMail = actor.canMail && actor.canView;
  const ids = actor.allowedCategoryIds;
  const campaignScope = ids === undefined ? {} : { categoryId: { in: ids } };
  const types = [
    ...(actor.canViewOffers ? ["OFFER" as const] : []),
    ...(canReadMail ? ["PROMOTION" as const] : []),
  ];
  const [entries, recent, open, bulk] = await Promise.all([
    types.length ? OfferHubService.getHubEntries({ allowedTypes: types, categoryIds: ids }) : [],
    canReadMail ? prisma.campaign.findMany({ where: { ...campaignScope, ownerId: { not: null }, status: { not: "SENDING" } }, orderBy: { createdAt: "desc" }, take: 100, select: mailingRunFields }) : [],
    canReadMail ? prisma.campaign.findMany({ where: { ...campaignScope, ownerId: { not: null }, status: "SENDING" }, orderBy: { createdAt: "desc" }, select: { ...mailingRunFields, ownerId: true } }) : [],
    canReadMail ? bulkHistory(ids) : [],
  ]);

  return (
    <div className="crm-offers-page flex min-w-0 flex-col gap-5 xl:gap-6 p-4 md:p-6 xl:p-8">
      <PageHeader
        title="Teklif & Tanıtım Merkezi"
        description="Tüm gönderilmiş teklifleri ve tanıtım e-postalarını tek panelden izleyin."
      />
      {canReadMail && <section className="min-w-0 bg-white rounded-xl border p-4 xl:p-5 space-y-3"><h2 className="font-semibold">Mailing geçmişi</h2>
        {bulk.map(run => <div key={run.id} className="border-t pt-2 text-sm break-words">
          <strong>{run.templateName}</strong> · {run.categoryName} · {run.senders}<br />
          {run.createdAt.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })} · {run.total} alıcı · {run.sent} gönderildi · {run.pending} bekliyor · {run.problems} hata, ret veya atlama
        </div>)}
        {[...open, ...recent].map(row => {
          const r = runSummary(row);
          return <div key={r.id} className="border-t pt-2 text-sm"><strong>{r.name}</strong> · {r.categoryName} · {r.sender} · {r.sent}/{r.total}
            <span className="ml-2">{r.error ? "Duraklatıldı" : r.status === "SENDING" ? "Sürüyor" : r.status === "COMPLETED" ? "Tamamlandı" : "Durduruldu"}</span>
            {"ownerId" in row && row.ownerId === actor.id && row.categoryId && <Link className="ml-3 underline" href={"/agents?" + new URLSearchParams({ categoryId: row.categoryId!, mailing: row.id })}>Gönderimi yönet</Link>}
          </div>;
        })}
        {!bulk.length && !open.length && !recent.length && <p>Henüz mailing başlatılmadı.</p>}
      </section>}
      <BulkControls />
      {canReadMail && <DeliveryHistory page={mailPage} categoryIds={ids} />}
      {types.length > 0 && <CommunicationHub initialEntries={JSON.parse(JSON.stringify(entries))} />}
    </div>
  );
}
