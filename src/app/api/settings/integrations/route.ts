import { auth } from "@/auth";
import prisma from "@/lib/prisma";
import { tabs } from "@/lib/integrations/fields";
import { deleteAccount, editAccount, publicAccountFields } from "@/services/SmtpService";
import { editIntegration, readIntegration } from "@/services/IntegrationService";
import { SystemSettingService } from "@/services/SystemSettingService";
import { businessCategoryOrder } from "@/services/BusinessCategoryService";
import { crmResetPaused, crmResetResponse } from "@/lib/crm-reset-maintenance";
import { effectiveCategoryIds } from "@/lib/agency-role";

async function authorize() {
  const id = (await auth())?.user?.id;
  if (!id) return Response.json({ error: "Oturum açmanız gerekiyor." }, { status: 401 });
  const user=await prisma.user.findFirst({where:{id,isActive:true},select:{id:true,categoryAllCategories:true,categoryIds:true,role:{select:{name:true,permissions:true,reportAllCategories:true,reportCategoryIds:true}}}});
  if (!user || effectiveCategoryIds(user.role,user)!==undefined || (user.role.name !== "Super Admin" && !user.role.permissions.includes("*"))) {
    return Response.json({ error: "Entegrasyon yönetim yetkiniz yok." }, { status: 403 });
  }
  return {id:user.id,role:user.role.name};
}

export async function GET(request: Request) {
  const user = await authorize();
  if (user instanceof Response) return user;
  const tab = tabs.find(t => t.id === new URL(request.url).searchParams.get("tab"));
  if (!tab) return Response.json({ error: "Bir entegrasyon seçin." }, { status: 400 });
  try {
    let data;
    if (tab.id === "smtp") {
      const [accounts,categories]=await Promise.all([
        prisma.smtpAccount.findMany({select:{...publicAccountFields,password:true},orderBy:[{createdAt:"asc"},{id:"asc"}]}),
        prisma.businessCategory.findMany({select:{id:true,name:true,smtpAccountId:true},orderBy:businessCategoryOrder}),
      ]);
      data={accounts:accounts.map(({password,...account})=>({...account,hasPassword:Boolean(password)})),categories};
    } else data=await readIntegration(tab.id);
    return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return Response.json({ error: "Entegrasyon bilgileri yüklenemedi." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const user = await authorize();
  if (user instanceof Response) return user;
  try {
    const body = await request.json();
    if (body.tab === "system" && typeof body.enabled === "boolean" && user.role === "Super Admin") {
      await SystemSettingService.saveCategory("system", [{ key: "testMode", value: String(body.enabled) }]);
      return Response.json({ saved: true });
    }
    const tab = tabs.find(t => t.id === body.tab);
    const invalid = () => Response.json({ error: "Geçersiz istek." }, { status: 400 });
    if (!tab) return invalid();
    if (tab.id === "smtp" && await crmResetPaused()) return crmResetResponse();
    if (tab.id === "smtp" && body.action === "delete" && typeof body.id === "string" && body.id) {
      const result = await deleteAccount(body.id);
      return Response.json(result, { status: "error" in result ? 409 : 200 });
    }
    if (!["save", "test"].includes(body.action) || !body.values || typeof body.values !== "object" || Array.isArray(body.values)) return invalid();
    if (tab.id === "smtp" && (typeof body.active !== "boolean" || (body.id != null && typeof body.id !== "string"))) return invalid();
    const result = tab.id === "smtp" ? await editAccount(body, body.action === "test", user.id)
      : await editIntegration(tab.id, body.values, body.version, body.action === "test");
    return Response.json(result, { status: "errors" in result ? 422 : "error" in result ? 409 : 200 });
  } catch {
    return Response.json({ error: "Ayarlar işlenemedi. Bağlantı yapılandırmasını kontrol edin." }, { status: 500 });
  }
}
