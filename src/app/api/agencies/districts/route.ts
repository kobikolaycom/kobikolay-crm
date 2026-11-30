import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { AgencyService } from "@/services/AgencyService";
import { BusinessCategoryService } from "@/services/BusinessCategoryService";

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Yetkisiz erişim" }, { status: 401 });
  }

  const province = req.nextUrl.searchParams.get("province");
  const categoryId = req.nextUrl.searchParams.get("categoryId")?.trim();
  if (!categoryId || categoryId === "all" || categoryId === "none") {
    return NextResponse.json({ error: "Bir kategori seçin." }, { status: 400 });
  }
  if (!await BusinessCategoryService.getById(categoryId)) {
    return NextResponse.json({ error: "Kategori bulunamadı." }, { status: 404 });
  }
  if (!province) {
    return NextResponse.json({ districts: [] });
  }

  const districts = await AgencyService.getDistrictsByProvince(province, categoryId, req.nextUrl.searchParams.get("btkZone") || undefined);
  return NextResponse.json({ districts });
}
