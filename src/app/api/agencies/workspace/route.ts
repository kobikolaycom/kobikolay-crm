import { z } from "zod";
import prisma from "@/lib/prisma";
import { requireCategoryAssignee } from "@/services/category-assignees";
import { agencyCategory, requireAgencyActor, requireAgencyMembership, AgencyAccessError } from "@/lib/agency-access";
import { agencyApiError,agencyJson } from "@/lib/agency-api";
import { requireCrmWrites } from "@/lib/crm-reset-maintenance";
import { stageLabels,getAgencyDateError } from "@/lib/agency-list-params";
import { istanbulDateOnly } from "@/lib/turkey-date";
import { normalizeAgencyPreferences } from "@/lib/agency-workspace-preferences";
import { ActivityService } from "@/services/ActivityService";
import { completionNoteSchema, completionNoteRequired } from "@/lib/task-completion";
import {
  workspaceDetail, createWorkspaceBusiness, updateWorkspaceBusiness, attachWorkspaceBusiness,
  addWorkspaceNote, bulkWorkspaceProcess,
} from "@/services/BusinessWorkspaceService";
import { agencySelectionSchema,resolveSelection,selectionSignature,verifySelectionSignature } from "@/services/agency-selection";
import { inspectDeletion,applyWorkspaceDeletion } from "@/services/AgencyDeletionService";
import { lockBusinessIdentities } from "@/services/BusinessIdentityService";
import { lockPolicy } from "@/services/BulkMailing";

export const dynamic = "force-dynamic";
export const maxDuration = 300;
const id = z.string().min(1).max(200);
const values = z.record(z.string(),z.string().max(8000));
const detail = z.object({businessId:id,agencyId:id.optional(),categoryId:id});
const process = z.object({agencyId:id,categoryId:id});
const bulk = z.object({categoryId:id,kind:z.enum(["assign","stage","remove","delete"]),
  value:z.string().max(200).nullable().optional(),selection:agencySelectionSchema,signature:z.string().optional()});
const input = z.discriminatedUnion("action",[
  z.object({action:z.literal("preferences"),preferences:z.unknown()}),
  z.object({action:z.literal("create"),categoryId:id,values}),
  detail.extend({action:z.literal("update"),values,version:z.string().optional()}),
  z.object({action:z.literal("attach"),businessId:id,categoryId:id}),
  process.extend({action:z.literal("assign"),value:id.nullable()}),
  process.extend({action:z.literal("stage"),value:z.string().nullable()}),
  process.extend({action:z.literal("call"),content:z.string().trim().min(1).max(8000),callStatus:z.enum(["REACHED","NO_ANSWER","BUSY","WRONG_NUMBER","GOOD","NORMAL","BAD"])}),
  process.extend({action:z.literal("note"),content:z.string().trim().min(1).max(8000)}),
  process.extend({action:z.literal("followup"),content:z.string().trim().min(1).max(8000),date:z.string().min(1),assignedToId:id.optional()}),
  process.extend({action:z.literal("complete"),taskId:id,completionNote:completionNoteSchema}),
  bulk.extend({action:z.literal("bulkPreview")}),
  bulk.extend({action:z.literal("bulkApply")}),
]);

export async function GET(request:Request) {
  try {
    const actor = await requireAgencyActor();
    const params = new URL(request.url).searchParams;
    const data = detail.parse({businessId:params.get("businessId"),agencyId:params.get("agencyId") || undefined,categoryId:params.get("categoryId") || undefined});
    return agencyJson(await workspaceDetail(actor,data.businessId,data.categoryId,data.agencyId));
  } catch (error) { return agencyApiError(error); }
}

function validStage(value:string|null|undefined) {
  if (value!=null && !Object.hasOwn(stageLabels,value)) throw new AgencyAccessError(400,"Geçerli satış aşamasını seçin.");
}
function issueSummary(issues:{id:string;name:string;reasons:string[]}[]) {
  const counts:Record<string,number>={};
  for (const issue of issues) for (const reason of issue.reasons) counts[reason]=(counts[reason]||0)+1;
  return { reasons:counts, examples:issues.slice(0,30) };
}

export async function POST(request:Request) {
  try {
    const raw = await request.json();
    if(raw?.action==="complete"&&!completionNoteSchema.safeParse(raw.completionNote).success)
      throw new AgencyAccessError(400,completionNoteRequired);
    const data = input.parse(raw);
    if (data.action==="preferences") {
      const actor = await requireAgencyActor();
      const preferences=normalizeAgencyPreferences(data.preferences);
      await prisma.user.update({where:{id:actor.id},data:{agencyListPreferences:preferences}});
      return agencyJson(preferences);
    }
    await requireCrmWrites();
    if (data.action==="bulkPreview" || data.action==="bulkApply") {
      const destructive=data.kind==="remove" || data.kind==="delete";
      const actor=await requireAgencyActor(destructive?"canDelete":"canEdit");
      await agencyCategory(actor,data.categoryId);
      const value=data.value??null;
      if (data.kind==="stage") validStage(value);
      const applying=data.action==="bulkApply";
      const result=await prisma.$transaction(async tx=>{
        if(data.kind==="assign"&&value&&!await tx.user.findFirst({where:{id:value,isActive:true},select:{id:true}}))
          throw new AgencyAccessError(400,"Etkin bir temsilci seçin.");
        if (destructive && applying) { await lockPolicy(tx); await lockBusinessIdentities(tx); }
        const {ids,missing}=await resolveSelection(actor,data.categoryId,data.selection,tx);
        if (!ids.length) throw new AgencyAccessError(409,"Seçimde işlem yapılabilecek kayıt kalmadı.");
        const plan=destructive ? await inspectDeletion(tx,data.categoryId,ids,data.kind as "remove"|"delete",applying) : null;
        const signature=selectionSignature(actor.id,data.categoryId,JSON.stringify([data.kind,value,
          plan?.memberIds.slice().sort(),plan?.businessIds.slice().sort()]),ids);
        if (!applying) return {signature,count:ids.length,eligible:plan?.eligible??ids.length,
          protectedCount:plan?.issues.length||0,missingCount:missing+(plan?.missing||0),...issueSummary(plan?.issues||[])};
        verifySelectionSignature(data.signature,signature);
        if (destructive) {
          const outcome=await applyWorkspaceDeletion(tx,data.categoryId,ids,data.kind as "remove"|"delete",plan!);
          return {completed:outcome.deletedCount,protectedCount:outcome.protectedCount,missingCount:outcome.missingCount+missing,...issueSummary(outcome.issues)};
        }
        const completed=await bulkWorkspaceProcess(tx,data.categoryId,ids,data.kind as "assign"|"stage",value);
        return {completed,protectedCount:0,missingCount:missing+ids.length-completed,reasons:{},examples:[]};
      },{timeout:120000});
      return agencyJson(result);
    }
    const actor=await requireAgencyActor(data.action==="attach"?"canChangeCategory":"canEdit");
    if (data.action==="create") return agencyJson(await createWorkspaceBusiness(actor,data.categoryId,data.values));
    if (data.action==="update") return agencyJson(await updateWorkspaceBusiness(actor,data.businessId,data.categoryId,data.agencyId,data.values,data.version));
    if (data.action==="attach") return agencyJson(await attachWorkspaceBusiness(actor,data.businessId,data.categoryId));
    await requireAgencyMembership(actor,data.agencyId,data.categoryId);
    if (data.action==="assign" || data.action==="stage") {
      if (data.action==="stage") validStage(data.value);
      const completed=await prisma.$transaction(tx=>bulkWorkspaceProcess(tx,data.categoryId,[data.agencyId],data.action,data.value));
      if (!completed) throw new AgencyAccessError(409,"İşletme bu kategoriye artık bağlı değil.");
    } else if (data.action==="note") {
      await addWorkspaceNote(actor,data.agencyId,data.categoryId,data.content);
    } else if (data.action==="call") {
      await ActivityService.createActivity(data.agencyId,"CALL_LOG",data.content,undefined,actor.id,actor.id,data.callStatus);
    } else if (data.action==="followup") {
      const dateError=getAgencyDateError(data.date);
      if (dateError) throw new AgencyAccessError(400,dateError);
      await requireCategoryAssignee(data.categoryId,data.assignedToId||actor.id);
      // A follow-up assigned to a colleague is a real task, not a self-reminder.
      await ActivityService.createActivity(data.agencyId,data.assignedToId&&data.assignedToId!==actor.id?"TASK_ASSIGNMENT":"SELF_REMINDER",data.content,istanbulDateOnly(data.date),actor.id,data.assignedToId||actor.id);
    } else if (data.action==="complete") {
      if (!await ActivityService.completeTask(data.taskId,data.agencyId,actor.id,actor.taskOwnerId,data.completionNote)) throw new AgencyAccessError(409,"Bekleyen takip bulunamadı.");
    }
    return agencyJson({ok:true});
  } catch(error) { return agencyApiError(error); }
}
