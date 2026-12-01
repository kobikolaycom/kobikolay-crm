import { auth } from "@/auth";
import { PageHeader } from "@/components/layout/PageHeader";
import { IntegrationTabs } from "./IntegrationTabs";

export default async function IntegrationLayout({ children }: { children: React.ReactNode }) {
  const user = (await auth())?.user;
  if (!user || user.isActive === false || (user.role !== "Super Admin" && !user.permissions?.includes("*"))) {
    return <p className="p-6">Entegrasyon yönetim yetkiniz yok.</p>;
  }
  return <div className="min-w-0 space-y-5 p-4 md:p-6 xl:p-8">
    <PageHeader title="Entegrasyonlar" description="E-posta ve API bağlantılarını yönetin." />
    {children}<IntegrationTabs />
  </div>;
}
