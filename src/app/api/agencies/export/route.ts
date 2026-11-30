import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import prisma from "@/lib/prisma";
import { AgencyService } from "@/services/AgencyService";
import { getAgencyDateError, parseAgencyListParams } from "@/lib/agency-list-params";
import { businessExportValues, exportBusinessWorkbook } from "@/lib/business-excel";

export const maxDuration = 300;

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
      const category = await tx.businessCategory.findUnique({ where: { id: categoryId }, select: { slug: true, formType: true } });
      if (!category) return null;
      if (category.formType !== "SHORT") filters.sector = "";
      const agencies = await AgencyService.listForExport(filters, tx);
      return { ...category, agencies };
    }, { isolationLevel: "RepeatableRead", timeout: 180_000 });
    if (!result) {
      return NextResponse.json({ error: "Kategori bulunamadı." }, { status: 404 });
    }

    const file = exportBusinessWorkbook(result.formType,
      result.agencies.map(agency => businessExportValues(result.formType, agency)));
    const scope = result.slug.replace(/[^a-z0-9_-]/gi, "-") || "kategori";
    const date = new Date().toISOString().slice(0, 10);
    return new Response(new Uint8Array(file), {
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
