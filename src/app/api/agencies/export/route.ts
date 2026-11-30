import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { auth } from "@/auth";
import prisma from "@/lib/prisma";

export const maxDuration = 300;

const headers = ["İşletme adı", "Adres", "Telefon", "E-posta", "Yetkili kişi adı", "Kategori adı"];
const batchSize = 1000;

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Oturum açmanız gerekiyor." }, { status: 401 });
  }

  const { role, permissions, isActive } = session.user;
  const canExport = role === "Super Admin" || permissions?.includes("*") || permissions?.includes("agents:export");
  if (isActive === false || !canExport) {
    return NextResponse.json({ error: "Excel indirme yetkiniz yok." }, { status: 403 });
  }

  const categoryParam = request.nextUrl.searchParams.get("categoryId");
  const categoryId = categoryParam === "all" ? null : categoryParam;

  try {
    const sheet = XLSX.utils.aoa_to_sheet([headers]);
    const categorySlug = await prisma.$transaction(async (tx) => {
      const category = categoryId
        ? await tx.businessCategory.findUnique({ where: { id: categoryId }, select: { slug: true } })
        : null;
      if (categoryId && !category) return null;

      let lastId: string | undefined;
      while (true) {
        const agencies = await tx.agency.findMany({
          where: {
            status: { not: "DELETED" },
            ...(categoryId && { categoryId }),
            ...(lastId && { id: { gt: lastId } }),
          },
          select: {
            id: true,
            companyName: true,
            authorizedPerson: true,
            category: { select: { name: true } },
            contacts: {
              orderBy: [{ createdAt: "asc" }, { id: "asc" }],
              select: { address: true, district: true, province: true, phone: true, email: true },
            },
          },
          orderBy: { id: "asc" },
          take: batchSize,
        });
        if (agencies.length === 0) break;

        const rows = agencies.map(({ companyName, contacts, authorizedPerson, category }) => [
          companyName,
          contacts.map(({ address, district, province }) => [address, district, province].filter(Boolean).join(", ")).join("\n"),
          contacts.map(({ phone }) => phone ?? "").join("\n"),
          contacts.map(({ email }) => email ?? "").join("\n"),
          authorizedPerson ?? "",
          category?.name ?? "",
        ]);
        XLSX.utils.sheet_add_aoa(sheet, rows, { origin: -1 });
        if (agencies.length < batchSize) break;
        lastId = agencies[agencies.length - 1].id;
      }
      return category?.slug ?? "tumu";
    }, { isolationLevel: "RepeatableRead", timeout: 180_000 });

    if (categorySlug === null) {
      return NextResponse.json({ error: "Kategori bulunamadı." }, { status: 404 });
    }

    sheet["!cols"] = [40, 65, 25, 42, 28, 28].map((wch) => ({ wch }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, "İşletmeler");
    const file = XLSX.write(workbook, { type: "buffer", bookType: "xlsx", compression: true });
    const scope = categorySlug.replace(/[^a-z0-9_-]/gi, "-") || "kategori";
    const date = new Date().toISOString().slice(0, 10);
    return new Response(file, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="isletmeler-${scope}-${date}.xlsx"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("[Agencies] Excel export failed", error);
    return NextResponse.json({ error: "Excel dosyası oluşturulamadı." }, { status: 500 });
  }
}
