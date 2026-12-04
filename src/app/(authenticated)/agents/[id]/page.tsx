import { messagingEnabled } from "@/lib/messaging";
import { AgencyService } from "@/services/AgencyService";
import { notFound } from "next/navigation";
import { AgencyDetailClient } from "./AgencyDetailClient";
import prisma from "@/lib/prisma";
import { agencyActor, requireAgencyMembership, AgencyAccessError } from "@/lib/agency-access";
import { realDocument } from "@/services/BusinessIdentityService";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function AgencyDetailPage({ params }: PageProps) {
  const { id } = await params;
  const actor=await agencyActor();
  if (!actor?.canView) notFound();
  try {
    await requireAgencyMembership(actor, id);
  } catch (error) {
    if (error instanceof AgencyAccessError) notFound();
    throw error;
  }
  const agency = await AgencyService.getById(id, actor.taskOwnerId);

  if (!agency) notFound();

  // Instagram belongs to the shared business, not its legacy category projection.
  const sharedInstagram = agency.businessId && agency.category?.formType === "SHORT"
    ? await prisma.business.findUnique({ where: { id: agency.businessId }, select: { instagramUrl: true } })
    : null;

  // Get ALL conversations for this agency (omnichannel history)
  const conversations = await prisma.conversation.findMany({
    where: { agencyId: id, ...(!messagingEnabled && { channelType: "MANUAL_NOTE" }) },
    include: {
      createdByUser: { select: { id: true, name: true } },
      assignedUser: { select: { id: true, name: true } },
      messages: { orderBy: { createdAt: "asc" } },
    },
    orderBy: { updatedAt: "desc" },
  });

  // Filter notes for backward compat (used in activities timeline)
  const notes = conversations.filter((c) => c.channelType === "MANUAL_NOTE");

  // Fetch active system settings for integrations
  const settings = messagingEnabled ? await prisma.systemSetting.findMany({
    where: {
      category: { in: ["whatsapp", "meta"] }
    }
  }) : [];

  const isWhatsAppActive = settings.some(s => s.category === "whatsapp" && s.key === "token" && s.value.trim() !== "");
  const isMetaActive = settings.some(s => s.category === "meta" && s.key === "pageToken" && s.value.trim() !== "") && 
                       settings.some(s => s.category === "meta" && s.key === "igAccountId" && s.value.trim() !== "");

  return (
    <AgencyDetailClient
      agency={agency}
      viewerId={actor.id}
      cardBusiness={{
        companyName: agency.companyName, documentNo: realDocument(agency.documentNo),
        authorizedPerson: agency.authorizedPerson, sector: agency.sector,
        btkZone: agency.btkZone, website: agency.website, instagramUrl: sharedInstagram?.instagramUrl,
        contacts: agency.contacts.map(({ phone, email, address, province, district }) => ({ phone, email, address, province, district })),
      }}
      notes={notes}
      conversations={messagingEnabled ? conversations : []}
      activeIntegrations={{
        whatsapp: isWhatsAppActive,
        instagram: isMetaActive,
        messenger: isMetaActive,
      }}
    />
  );
}
