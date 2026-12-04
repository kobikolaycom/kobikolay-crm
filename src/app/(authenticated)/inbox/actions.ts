"use server";

import { requireMessagingEnabled } from "@/lib/messaging";
import { errorMessage } from "@/lib/utils";
import { auth } from "@/auth";
import { ConversationService } from "@/services/ConversationService";
import { businessCategoryOrder } from "@/services/BusinessCategoryService";
import { revalidatePath } from "next/cache";
import prisma from "@/lib/prisma";
import { requireAgencyActor, requireAgencyMembership } from "@/lib/agency-access";
import { visibleActivities } from "@/lib/task-scope";
import type { ChannelType, ConversationStatus } from "@prisma/client";

function inboxSession() {
  requireMessagingEnabled();
  return auth();
}

// ─── Inbox Actions ───

export async function getConversationsAction(filter?: {
  channelType?: ChannelType;
  status?: ConversationStatus;
  search?: string;
}) {
  const session = await inboxSession();
  if (!session?.user) throw new Error("Yetkisiz erişim");
  return ConversationService.getConversations(filter);
}

export async function getConversationByIdAction(id: string) {
  const session = await inboxSession();
  if (!session?.user) throw new Error("Yetkisiz erişim");
  return ConversationService.getConversationDetails(id);
}

export async function addMessageAction(
  conversationId: string,
  content: string,
  senderType: string = "agent",
  isInternalNote: boolean = false
) {
  try {
    const session = await inboxSession();
    if (!session?.user) {
      return { success: false, error: "Yetkisiz erişim" };
    }

    // Konuşma kanalını kontrol et - Instagram ise API üzerinden de gönder
    if (!isInternalNote && senderType === "agent") {
      const conversation = await prisma.conversation.findUnique({
        where: { id: conversationId },
        select: { channelType: true, contactPhone: true },
      });

      if (conversation?.channelType === "INSTAGRAM" && conversation.contactPhone) {
        try {
          const { InstagramService } = await import("@/services/InstagramService");
          await InstagramService.sendMessage(conversation.contactPhone, content);
        } catch (error) {
          console.error("[Inbox] Instagram send failed:", error);
          return { success: false, error: `Instagram mesaj gönderilemedi: ${errorMessage(error, "Gönderim başarısız")}` };
        }
      }
    }

    const message = await ConversationService.createMessage(conversationId, {
      content,
      isInternalNote,
      senderType,
      senderName: session.user.name || "Personel",
    });

    revalidatePath("/inbox");
    return { success: true, message };
  } catch (err) {
    console.error("[Inbox] addMessageAction general error:", err);
    return { success: false, error: errorMessage(err, "Bilinmeyen bir hata oluştu") };
  }
}

export async function resolveConversationAction(id: string) {
  const session = await inboxSession();
  if (!session?.user) throw new Error("Yetkisiz erişim");

  await ConversationService.resolve(id);
  revalidatePath("/inbox");
}

export async function reopenConversationAction(id: string) {
  const session = await inboxSession();
  if (!session?.user) throw new Error("Yetkisiz erişim");

  await ConversationService.reopen(id);
  revalidatePath("/inbox");
}

export async function searchAgenciesForLinkAction(term: string, categoryId: string) {
  const session = await inboxSession();
  if (!session?.user) throw new Error("Yetkisiz erişim");
  if (!categoryId?.trim() || categoryId === "all" || term.trim().length < 2) return [];

  return prisma.agency.findMany({
    where: {
      categoryId,
      status: { not: "DELETED" },
      OR: [
        { companyName: { contains: term, mode: "insensitive" } },
        { documentNo: { contains: term } },
      ],
    },
    select: { id: true, companyName: true, documentNo: true },
    take: 10,
  });
}

export async function linkAgencyAction(conversationId: string, agencyId: string, categoryId: string) {
  const session = await inboxSession();
  if (!session?.user) throw new Error("Yetkisiz erişim");

  if (!categoryId?.trim() || categoryId === "all") throw new Error("Bir kategori seçin.");
  await ConversationService.linkToAgency(conversationId, agencyId, categoryId);
  revalidatePath("/inbox");
}

export async function getActiveUsersAction() {
  const session = await inboxSession();
  if (!session?.user) throw new Error("Yetkisiz erişim");

  return prisma.user.findMany({
    where: { isActive: true },
    select: { id: true, name: true, role: { select: { name: true } } },
    orderBy: { name: "asc" },
  });
}

export async function assignConversationAction(conversationId: string, userId: string) {
  const session = await inboxSession();
  if (!session?.user) throw new Error("Yetkisiz erişim");

  await ConversationService.assignToUser(conversationId, userId);
  revalidatePath("/inbox");
}

export async function sendDirectEmailAction(
  agencyId: string,
  subject: string,
  content: string
) {
  const session = await inboxSession();
  if (!session?.user) throw new Error("Yetkisiz erişim");

  // Placeholder - would integrate with actual email service
  await prisma.mailLog.create({
    data: {
      agencyId,
      subject,
      content,
      status: "SENT",
      sentAt: new Date(),
    },
  });

  revalidatePath("/inbox");
  return { success: true };
}

export async function getSectorsAction() {
  const session = await inboxSession();
  if (!session?.user) throw new Error("Yetkisiz erişim");
  const actor=await requireAgencyActor();
  return prisma.businessCategory.findMany({
    where:actor.allowedCategoryIds===undefined?{}:{id:{in:actor.allowedCategoryIds}},
    select: { id: true, name: true },
    orderBy: businessCategoryOrder,
  });
}

export async function getAgencyConversationNotesAction(agencyId: string) {
  const session = await inboxSession();
  if (!session?.user) throw new Error("Yetkisiz erişim");
  const actor = await requireAgencyActor();
  await requireAgencyMembership(actor, agencyId);

  // Get Manual Note Conversations
  const notes = await prisma.conversation.findMany({
    where: { agencyId, channelType: "MANUAL_NOTE" },
    include: {
      createdByUser: { select: { name: true } },
      messages: { orderBy: { createdAt: "asc" } },
    },
    orderBy: { updatedAt: "desc" },
  });

  // Get Activities (Call logs, assignments, etc)
  const activities = await prisma.activity.findMany({
    where: { agencyId, ...visibleActivities(actor.taskOwnerId) },
    include: {
      creator: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  const typeLabels: Record<string, string> = {
    CALL_LOG: "📞 Çağrı Notu",
    TASK_ASSIGNMENT: "🎯 Görev/Atama",
    SELF_REMINDER: "⏰ Hatırlatıcı",
  };

  const mappedActivities = activities.map((act) => {
    const title = typeLabels[act.type] || act.type;
    return {
      id: `act-${act.id}`,
      updatedAt: act.createdAt,
      createdByUser: act.creator,
      messages: [
        {
          id: `msg-${act.id}`,
          content: `[${title}]\n${act.content}`,
          createdAt: act.createdAt,
          senderType: "agent",
          senderName: act.creator?.name,
        },
      ],
    };
  });

  // Merge and sort
  const combined = [...notes, ...mappedActivities].sort((a, b) => {
    const dateA = new Date(a.updatedAt).getTime();
    const dateB = new Date(b.updatedAt).getTime();
    return dateB - dateA;
  });

  return combined;
}

// ─── Quick Replies Actions ───

export interface QuickReply {
  id: string;
  label: string;
  value: string;
}

export async function getQuickRepliesAction(): Promise<QuickReply[]> {
  const session = await inboxSession();
  if (!session?.user) throw new Error("Yetkisiz erişim");

  const setting = await prisma.systemSetting.findUnique({
    where: { category_key: { category: "quick_replies", key: "list" } }
  });

  if (!setting?.value) {
    const defaultReplies = [
      { id: "1", label: "Selamlaşma", value: "Merhaba! Nasıl yardımcı olabilirim?" },
      { id: "2", label: "Bilgi Alındı", value: "Teşekkürler, bilgilerinizi aldık." },
      { id: "3", label: "Teklif Bekle", value: "Teklifimizi en kısa sürede göndereceğiz." },
      { id: "4", label: "Dönüş Yapılacak", value: "Size geri dönüş yapacağız, teşekkürler." },
    ];
    // A read must not create configuration or test/CRM records in an empty system.
    return defaultReplies;
  }

  try {
    return JSON.parse(setting.value);
  } catch {
    return [];
  }
}

export async function saveQuickReplyAction(reply: { id?: string, label: string, value: string }) {
  const session = await inboxSession();
  if (!session?.user) throw new Error("Yetkisiz erişim");

  const replies = await getQuickRepliesAction();
  
  if (reply.id) {
    const idx = replies.findIndex(r => r.id === reply.id);
    if (idx >= 0) {
      replies[idx] = { id: reply.id, label: reply.label, value: reply.value };
    }
  } else {
    replies.push({ id: Math.random().toString(36).substring(2, 9), label: reply.label, value: reply.value });
  }

  await prisma.systemSetting.upsert({
    where: { category_key: { category: "quick_replies", key: "list" } },
    update: { value: JSON.stringify(replies) },
    create: { category: "quick_replies", key: "list", value: JSON.stringify(replies) }
  });

  return replies;
}

export async function deleteQuickReplyAction(id: string) {
  const session = await inboxSession();
  if (!session?.user) throw new Error("Yetkisiz erişim");

  const replies = await getQuickRepliesAction();
  const filtered = replies.filter(r => r.id !== id);

  await prisma.systemSetting.upsert({
    where: { category_key: { category: "quick_replies", key: "list" } },
    create: { category: "quick_replies", key: "list", value: JSON.stringify(filtered) },
    update: { value: JSON.stringify(filtered) }
  });

  return filtered;
}
