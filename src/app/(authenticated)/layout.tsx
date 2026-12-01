import Link from "next/link";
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

  const actor = await agencyActor(session.user.id);
  if (!actor) return <main className="p-6" role="alert">Bu kullanıcı hesabı etkin değil. <Link prefetch={false} href="/api/auth/signout" className="underline">Oturumu kapat</Link></main>;
  const [logoSetting, categories] = await Promise.all([
    prisma.systemSetting.findFirst({ where: { category: "corporate", key: "logo_url" } }),
    prisma.businessCategory.findMany({
      where: actor.canView ? { id: { in: actor.allowedCategoryIds } } : { id: { in: [] } },
      select: { id: true, name: true, logoUrl: true },
      orderBy: businessCategoryOrder,
    }),
  ]);

  return (
    <ReportCategoryProvider><div className="flex h-screen bg-slate-50">
      <Sidebar logoUrl={logoSetting?.value || null} categories={categories} canDiscover={actor.canView && actor.canImport} />
      <AutoLogout />
      <main className="min-w-0 flex-1 overflow-y-auto pt-14 md:pt-0">
        {children}
      </main>
    </div></ReportCategoryProvider>
  );
}
