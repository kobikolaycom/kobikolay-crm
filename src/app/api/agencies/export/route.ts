import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { auth } from "@/auth";
import prisma from "@/lib/prisma";
import { AgencyService } from "@/services/AgencyService";
import { getAgencyDateError, parseAgencyListParams } from "@/lib/agency-list-params";

export const maxDuration = 300;

const headers = ["İşletme adı", "Adres", "Telefon", "E-posta", "Yetkili kişi adı", "Kategori adı"];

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

  const params = request.nextUrl.searchParams;
  const categoryId = params.get("categoryId")?.trim();
  if (!categoryId || categoryId === "all" || categoryId === "none") {
    return NextResponse.json({ error: "Excel indirmek için bir kategori seçin." }, { status: 400 });
  }

  try {
    const filters = parseAgencyListParams(params, categoryId);
    const dateError = getAgencyDateError(filters.dateFrom, filters.dateTo);
    if (dateError) return NextResponse.json({ error: dateError }, { status: 400 });

    const result = await prisma.$transaction(async (tx) => {
      const category = await tx.businessCategory.findUnique({ where: { id: categoryId }, select: { slug: true } });
      if (!category) return null;
      const agencies = await AgencyService.listForExport(filters, tx);
      return { slug: category.slug, agencies };
    }, { isolationLevel: "RepeatableRead", timeout: 180_000 });
    if (!result) {
      return NextResponse.json({ error: "Kategori bulunamadı." }, { status: 404 });
    }

    const sheet = XLSX.utils.aoa_to_sheet([headers]);
    for (const { companyName, contacts, authorizedPerson, category } of result.agencies) {
      XLSX.utils.sheet_add_aoa(sheet, [[
        companyName,
        contacts.map(({ address, district, province }) => [address, district, province].filter(Boolean).join(", ")).join("\n"),
        contacts.map(({ phone }) => phone ?? "").join("\n"),
        contacts.map(({ email }) => email ?? "").join("\n"),
        authorizedPerson ?? "",
        category?.name ?? "",
      ]], { origin: -1 });
    }
    sheet["!cols"] = [40, 65, 25, 42, 28, 28].map((wch) => ({ wch }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, "İşletmeler");
    const file = XLSX.write(workbook, { type: "buffer", bookType: "xlsx", compression: true });
    const scope = result.slug.replace(/[^a-z0-9_-]/gi, "-") || "kategori";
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
