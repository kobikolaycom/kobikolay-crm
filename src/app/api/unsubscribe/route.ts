import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const token = searchParams.get("token");

    if (!token) {
      return NextResponse.json({ error: "Geçersiz token" }, { status: 400 });
    }

    const agency = await prisma.agency.findUnique({
      where: { unsubscribeToken: token },
      select: { id: true, companyName: true, isUnsubscribed: true },
    });

    if (!agency) {
      return NextResponse.json({ error: "Acente bulunamadı" }, { status: 404 });
    }

    return NextResponse.json({
      companyName: agency.companyName,
      isUnsubscribed: agency.isUnsubscribed,
    });
  } catch {
    console.error("[Unsubscribe GET] Abonelik durumu okunamadı.");
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
}

async function recordOptOutNote(agency: { id: string; authorizedPerson: string | null }) {
  const message = {
    content: "🚨 **Abonelikten Ayrıldı:** Alıcı e-posta listemizden ayrılmayı tercih etti. Artık bu acenteye otomatik veya birebir tanıtım e-postaları gönderilemeyecektir.",
    isInternalNote: true,
    senderType: "system",
    senderName: "Sistem",
  };
  const conversation = await prisma.conversation.findFirst({
    where: { agencyId: agency.id, channelType: "MANUAL_NOTE" },
    select: { id: true },
  });
  if (conversation) {
    await prisma.conversationMessage.create({ data: { conversationId: conversation.id, ...message } });
  } else {
    await prisma.conversation.create({
      data: {
        agencyId: agency.id,
        channelType: "MANUAL_NOTE",
        contactName: agency.authorizedPerson || "Yetkili",
        messages: { create: message },
      },
    });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    if (typeof body?.token !== "string" || !body.token) {
      return NextResponse.json({ error: "Geçersiz token" }, { status: 400 });
    }

    if (body.confirm !== true) {
      return NextResponse.json({ error: "Lütfen abonelikten çıkmak istediğinizi onaylayın" }, { status: 400 });
    }

    const agency = await prisma.agency.findUnique({
      where: { unsubscribeToken: body.token },
      select: { id: true, authorizedPerson: true },
    });
    if (!agency) {
      return NextResponse.json({ error: "Acente bulunamadı" }, { status: 404 });
    }

    const newlyUnsubscribed = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM bulk_policy WHERE id=1 FOR UPDATE`;
      const changed = await tx.agency.updateMany({
        where: { id: agency.id, isUnsubscribed: false },
        data: { isUnsubscribed: true },
      });
      const contacts = await tx.contact.findMany({
        where: { agencyId: agency.id, email: { not: null } },
        select: { email: true },
      });
      const suppressions = contacts.flatMap(({ email }) => {
        const address = email?.trim().toLowerCase();
        return address ? [{ email: address, reason: "UNSUBSCRIBED" }] : [];
      });
      await tx.bulkSuppression.createMany({ data: suppressions, skipDuplicates: true });
      return changed.count > 0;
    });

    if (newlyUnsubscribed) {
      try {
        await recordOptOutNote(agency);
      } catch {
        console.error("[Unsubscribe POST] Abonelikten çıkış kaydedildi, firma notu eklenemedi.");
      }
    }
    return NextResponse.json({ success: true });
  } catch {
    console.error("[Unsubscribe POST] Abonelikten çıkış kaydedilemedi.");
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
}
