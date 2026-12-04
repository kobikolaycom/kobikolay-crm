import { agencyCategory,requireAgencyActor,AgencyAccessError } from "@/lib/agency-access";
import { agencyApiError,agencyJson } from "@/lib/agency-api";
import { categoryFilterOptions } from "@/services/agency-list";
export async function GET(req:Request) {
  try {
    const actor=await requireAgencyActor();
    const params=new URL(req.url).searchParams;
    const categoryId=params.get("categoryId");
    if(!categoryId) throw new AgencyAccessError(400,"Kategori seçin.");
    await agencyCategory(actor,categoryId);
    const options=await categoryFilterOptions(categoryId,params.get("btkZone")||undefined,params.get("province")||undefined,actor.allowedCategoryIds,actor.taskOwnerId,actor.id);
    return agencyJson({districts:options.districts,provinces:options.provinces});
  } catch(error) {return agencyApiError(error);}
}
