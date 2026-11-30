import { redirect } from "next/navigation";
import { smtpPath } from "@/lib/integrations/fields";
export default function IntegrationsPage() { redirect(smtpPath); }
