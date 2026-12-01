import { z } from "zod";
import { AgencyAccessError } from "@/lib/agency-access";
import { BusinessInputError } from "@/services/BusinessIdentityService";
import { BusinessSpreadsheetError } from "@/lib/business-excel";
import { crmResetMessage } from "@/lib/crm-reset-maintenance";

export function agencyJson(data:unknown,status=200) {
  return Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
}
export function agencyApiError(error:unknown) {
  if (error instanceof AgencyAccessError) return agencyJson({error:error.message},error.status);
  if (error instanceof BusinessInputError || error instanceof BusinessSpreadsheetError) return agencyJson({error:error.message},400);
  if (error instanceof Error&&error.message===crmResetMessage) return agencyJson({error:crmResetMessage},503);
  if (error instanceof z.ZodError) return agencyJson({error:"Geçersiz işlem alanı. Seçimleri kontrol edin."},400);
  if (error && typeof error==="object" && "code" in error && error.code==="P2002")
    return agencyJson({error:"İşletme veya kategori kimliği başka bir kayıtla çakışıyor."},409);
  console.error("[Agency workspace]",error instanceof Error ? error.name : "Unknown error");
  return agencyJson({error:"İşlem tamamlanamadı. Tekrar deneyin."},500);
}
