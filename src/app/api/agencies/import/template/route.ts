import { NextRequest } from "next/server";
import { auth } from "@/auth";
import prisma from "@/lib/prisma";
import { businessForms } from "@/lib/business-forms";
import { exampleBusinessWorkbook } from "@/lib/business-excel";

export async function GET(request: NextRequest) {
  const user = (await auth())?.user;
  if (!user) return Response.json({ error: "Oturum açmanız gerekiyor." }, { status: 401 });
  if (user.isActive === false) return Response.json({ error: "Yetkisiz erişim." }, { status: 403 });
  const categoryId = request.nextUrl.searchParams.get("categoryId")?.trim();
  if (!categoryId) return Response.json({ error: "Örnek dosya için işletme kategorisi seçin." }, { status: 400 });
  const category = await prisma.businessCategory.findUnique({
    where: { id: categoryId }, select: { formType: true },
  });
  if (!category) return Response.json({ error: "Kategori bulunamadı." }, { status: 404 });
  return new Response(new Uint8Array(exampleBusinessWorkbook(category.formType)), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${businessForms[category.formType].templateFilename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
