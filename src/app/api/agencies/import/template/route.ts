import { NextRequest } from "next/server";
import { requireAgencyActor,agencyCategory } from "@/lib/agency-access";
import { agencyApiError } from "@/lib/agency-api";
import { businessForms } from "@/lib/business-forms";
import { exampleBusinessWorkbook } from "@/lib/business-excel";

export async function GET(request:NextRequest) {
  try {
    const actor=await requireAgencyActor();
    const category=await agencyCategory(actor,request.nextUrl.searchParams.get("categoryId"));
    return new Response(new Uint8Array(exampleBusinessWorkbook(category.formType)),{
      headers:{"Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition":'attachment; filename="'+businessForms[category.formType].templateFilename+'"',"Cache-Control":"private, no-store"},
    });
  } catch(error) { return agencyApiError(error); }
}
