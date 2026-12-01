import { NextRequest, NextResponse } from "next/server";
import { verifyWebhookSignature, verifyChallenge } from "@/lib/webhook-verify";
import prisma from "@/lib/prisma";
import { ConversationService } from "@/services/ConversationService";
import { crmResetPaused, crmResetResponse } from "@/lib/crm-reset-maintenance";

export async function GET(req: NextRequest) {
  const searchParams = req.nextUrl.searchParams;
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  if (mode === "subscribe" && token && challenge && await verifyChallenge("whatsapp", token)) {
    return new NextResponse(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const signature = req.headers.get("x-hub-signature-256");

    if (!(await verifyWebhookSignature(rawBody, signature))) {
      console.warn("[WhatsApp Webhook] Invalid signature - rejecting request");
      return NextResponse.json({ error: "Invalid signature" }, { status: 403 });
    }

    if (await crmResetPaused()) return crmResetResponse();
    const body = JSON.parse(rawBody);
    console.log("[WhatsApp Webhook] Incoming event:", body.object, "entries:", body.entry?.length || 0);

    if (body.object === "whatsapp_business_account") {
      const entries = body.entry || [];
      for (const entry of entries) {
        const changes = entry.changes || [];
        for (const change of changes) {
          const value = change.value;
          if (!value || !value.messages) continue;

          const contacts: { wa_id?: string; profile?: { name?: string } }[] =
            Array.isArray(value.contacts) ? value.contacts : [];
          const messages = value.messages || [];

          for (const message of messages) {
            const senderPhone = message.from;
            const messageText = message.text?.body || (message.type ? `[${message.type.toUpperCase()}] Medya/Diğer` : "Mesaj");
            const contactName = contacts.find(c => c?.wa_id === senderPhone)?.profile?.name || "WhatsApp Kullanıcı";

            if (!senderPhone) continue;

            // Find or create conversation
            let conversation = await prisma.conversation.findFirst({
              where: {
                channelType: "WHATSAPP",
                contactPhone: senderPhone,
                status: "OPEN",
              },
            });

            if (!conversation) {
              conversation = await prisma.conversation.create({
                data: {
                  channelType: "WHATSAPP",
                  contactName,
                  contactPhone: senderPhone,
                  status: "OPEN",
                },
              });
            } else if (contactName !== "WhatsApp Kullanıcı" && conversation.contactName === "WhatsApp Kullanıcı") {
              await prisma.conversation.update({
                where: { id: conversation.id },
                data: { contactName },
              });
            }

            // Save message
            await ConversationService.createMessage(conversation.id, {
              content: messageText,
              senderType: "customer",
              senderName: contactName,
              isInternalNote: false,
            });

            console.log(`[WhatsApp Webhook] Mesaj kaydedildi: ${contactName} (${senderPhone})`);
          }
        }
      }
    }

    return NextResponse.json({ status: "ok" }, { status: 200 });
  } catch (error) {
    console.error("[WhatsApp Webhook] Error:", error);
    return NextResponse.json({ status: "ok" }, { status: 200 });
  }
}
