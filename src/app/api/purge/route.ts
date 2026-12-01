import { auth } from "@/auth";
import prisma from "@/lib/prisma";
import { messagingEnabled } from "@/lib/messaging";
import { canResetAgencyTestData } from "@/lib/agency-test-reset";

export async function POST(req: Request) {
  const id = (await auth())?.user?.id;
  if (!id) return Response.json({ error: "Oturum açmanız gerekiyor." }, { status: 401 });

  const body: unknown = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || !("target" in body) || body.target !== "conversations") {
    return Response.json({ error: "Geçersiz temizleme işlemi." }, { status: 400 });
  }
  try {
    const user = await prisma.user.findFirst({
      where: { id, isActive: true }, select: { role: { select: { name: true } }, isActive: true },
    });
    if (user?.role.name !== "Super Admin") {
      return Response.json({ error: "Verileri temizleme yetkiniz yok." }, { status: 403 });
    }
    if (!messagingEnabled || !await canResetAgencyTestData({ role: user.role.name, isActive: user.isActive })) {
      return Response.json({ error: "Mesaj temizliği yalnızca etkin bir test ortamında kullanılabilir." }, { status: 409 });
    }
    const [messages, conversations] = await prisma.$transaction([
      prisma.conversationMessage.deleteMany({}), prisma.conversation.deleteMany({}),
    ]);
    return Response.json({ success: true, results: [`${conversations.count} konuşma ve ${messages.count} mesaj silindi`] });
  } catch {
    return Response.json({ error: "Temizleme işlemi tamamlanamadı." }, { status: 500 });
  }
}
