import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";

const optOutHeaders = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const token = searchParams.get("token");
    const jobId = searchParams.get("jobId");

    if (!token || token.length > 200 || (jobId && jobId.length > 200)) {
      return NextResponse.json({ error: "Geçersiz token" }, { status: 400 });
    }

    const agency = await prisma.agency.findUnique({
      where: { unsubscribeToken: token },
      select: { id: true, companyName: true, isUnsubscribed: true },
    });

    if (!agency) {
      return NextResponse.json({ error: "Acente bulunamadı" }, { status: 404 });
    }

    let isUnsubscribed = agency.isUnsubscribed;
    if (jobId) {
      const job = await prisma.bulkJob.findFirst({ where: { id: jobId, agencyId: agency.id, attemptedAt: { not: null } }, select: { email: true } });
      if (!job) return NextResponse.json({ error: "Bağlantı bulunamadı" }, { status: 404, headers: optOutHeaders });
      isUnsubscribed = isUnsubscribed && !!(await prisma.bulkSuppression.findUnique({ where: { email: job.email.trim().toLowerCase() }, select: { email: true } }));
    }
    return NextResponse.json({
      companyName: agency.companyName,
      isUnsubscribed,
    }, { headers: optOutHeaders });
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
    if (Number(request.headers.get("content-length")) > 16384)
      return NextResponse.json({ error: "Geçersiz istek" }, { status: 413, headers: optOutHeaders });
    const params = new URL(request.url).searchParams;
    const contentType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    const oneClick = contentType === "application/x-www-form-urlencoded" || contentType === "multipart/form-data";
    let body;
    if (oneClick) {
      const form = await request.formData().catch(() => null);
      body = { token: params.get("token"), jobId: params.get("jobId"), confirm: form?.get("List-Unsubscribe") === "One-Click" };
    } else {
      body = await request.json().catch(() => null);
    }
    if (typeof body?.token !== "string" || !body.token || body.token.length > 200 ||
        (body.jobId != null && (typeof body.jobId !== "string" || !body.jobId || body.jobId.length > 200)) ||
        (oneClick && !body.jobId)) {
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
      const job = body.jobId ? await tx.bulkJob.findFirst({ where: { id: body.jobId, agencyId: agency.id, attemptedAt: { not: null } }, select: { email: true } }) : null;
      if (body.jobId && !job) return null;
      const changed = await tx.agency.updateMany({
        where: { id: agency.id, isUnsubscribed: false },
        data: { isUnsubscribed: true },
      });
      const contacts = await tx.contact.findMany({
        where: { agencyId: agency.id, email: { not: null } },
        select: { email: true },
      });
      const suppressions = [...contacts, ...(job ? [job] : [])].flatMap(({ email }) => {
        const address = email?.trim().toLowerCase();
        return address ? [{ email: address, reason: "UNSUBSCRIBED" }] : [];
      });
      if (suppressions.length) await tx.bulkSuppression.createMany({ data: suppressions, skipDuplicates: true });
      return changed.count > 0;
    });

    if (newlyUnsubscribed === null) return NextResponse.json({ error: "Bağlantı bulunamadı" }, { status: 404, headers: optOutHeaders });
    if (newlyUnsubscribed) {
      try {
        await recordOptOutNote(agency);
      } catch {
        console.error("[Unsubscribe POST] Abonelikten çıkış kaydedildi, firma notu eklenemedi.");
      }
    }
    return NextResponse.json({ success: true }, { headers: optOutHeaders });
  } catch {
    console.error("[Unsubscribe POST] Abonelikten çıkış kaydedilemedi.");
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
}
