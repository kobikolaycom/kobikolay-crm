import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { Sidebar } from "@/components/layout/sidebar";
import { AutoLogout } from "@/components/layout/AutoLogout";
import { businessCategoryOrder } from "@/services/BusinessCategoryService";
import prisma from "@/lib/prisma";
import { ReportCategoryProvider } from "@/components/reports/ReportCategoryProvider";
import { agencyActor } from "@/lib/agency-access";

export default async function AuthenticatedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();

  if (!session) {
    redirect("/");
  }

  let logoUrl: string | null = null;
  let categories: { id: string; name: string; logoUrl: string | null }[] = [];
  let canDiscover = false;
  try {
    const actor=await agencyActor(session.user.id);
    canDiscover = !!actor?.canView && actor.canImport;
    const [logoSetting, allCategories] = await Promise.all([
      prisma.systemSetting.findFirst({ where: { category: "corporate", key: "logo_url" } }),
      prisma.businessCategory.findMany({ where:!actor?{id:{in:[]}}:actor.allowedCategoryIds===undefined?{}:{id:{in:actor.allowedCategoryIds}},select: { id: true, name: true, logoUrl: true }, orderBy: businessCategoryOrder }),
    ]);
    logoUrl = logoSetting?.value || null;
    categories = allCategories;
  } catch {}

  return (
    <ReportCategoryProvider><div className="flex h-screen bg-slate-50">
      <Sidebar logoUrl={logoUrl} categories={categories} canDiscover={canDiscover} />
      <AutoLogout />
      <main className="min-w-0 flex-1 overflow-y-auto pt-14 md:pt-0">
        {children}
      </main>
    </div></ReportCategoryProvider>
  );
}
