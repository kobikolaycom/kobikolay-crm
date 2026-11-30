import { notFound } from "next/navigation";
import { tabs } from "@/lib/integrations/fields";

export default async function IntegrationTab({ params }: { params: Promise<{ tab: string }> }) {
  const { tab } = await params;
  if (!tabs.some(t => t.slug === tab)) notFound();
  return null;
}
