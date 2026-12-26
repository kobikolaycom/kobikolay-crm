import type { Prisma, SalesStage } from "@prisma/client";
import prisma from "@/lib/prisma";
import { visibleActivities, ownedTasks } from "@/lib/task-scope";
import { isDemoTrackingId } from "@/lib/demo-link";
import { AgencyAccessError, agencyCategory, requireAgencyMembership, type AgencyActor } from "@/lib/agency-access";
import type { BusinessFormValues } from "@/lib/business-forms";
import { discoverySourcesForBusinesses } from "@/services/discovery/records";
import {
  BusinessInputError, attachBusiness, businessCreateData, changeBusinessForm, ensureBusinessForAgency,
  findIdentityCandidates, identityKey, identityMatches, lockBusinessIdentities, prepareBusiness, realDocument,
  toSharedBusiness, writeSharedBusiness, type SharedBusiness,
} from "@/services/BusinessIdentityService";

type Tx = Prisma.TransactionClient;
const allowed = (actor: AgencyActor, categoryId: string|null) =>
  actor.allowedCategoryIds === undefined || (categoryId !== null && actor.allowedCategoryIds.includes(categoryId));
const latest = [{ createdAt:"desc" },{ id:"desc" }] as const;

async function loadIdentity(actor: AgencyActor, identityId: string, agencyId?: string, db: Tx = prisma) {
  const member = agencyId ? await db.agency.findFirst({
    where:{id:agencyId,status:{not:"DELETED"}},include:{business:true,contacts:{orderBy:[{createdAt:"asc"},{id:"asc"}]}},
  }) : null;
  if (agencyId && (!member || !allowed(actor,member.categoryId))) throw new AgencyAccessError(404,"İşletme bu kategoride bulunamadı.");
  const master = member?.business || await db.business.findUnique({where:{id:identityId}});
  if (member && identityId !== (member.businessId || member.id) && identityId !== member.id)
    throw new AgencyAccessError(404,"İşletme kimliği değişti. Listeyi yenileyin.");
  const legacy = master ? null : member || await db.agency.findFirst({
    where:{id:identityId,businessId:null,status:{not:"DELETED"}},include:{business:true,contacts:{orderBy:[{createdAt:"asc"},{id:"asc"}]}},
  });
  if (!master && (!legacy || !allowed(actor,legacy.categoryId))) throw new AgencyAccessError(404,"İşletme bulunamadı.");
  const rows = await db.agency.findMany({
    where: master ? {businessId:master.id,status:{not:"DELETED"}} : {id:legacy!.id,status:{not:"DELETED"}},
    select:{ id:true, categoryId:true,category:{select:{name:true,formType:true}},status:true },
    orderBy:[{categoryId:"asc"},{id:"asc"}],
  });
  const permitted = rows.filter(row => allowed(actor,row.categoryId));
  if (!permitted.length && actor.allowedCategoryIds !== undefined) throw new AgencyAccessError(404,"İşletmeye erişim yok.");
  const memberships = permitted.flatMap(row => row.categoryId && row.category ? [{
    id:row.id,categoryId:row.categoryId,name:row.category.name,formType:row.category.formType,
  }] : []);
  const contacts = legacy?.contacts.map(({phone,email,address,province,district}) => ({phone,email,address,province,district})) || [];
  const shared: SharedBusiness = master ? toSharedBusiness(master) : {
    id:legacy!.id,instagramUrl:null,companyName:legacy!.companyName,documentNo:realDocument(legacy!.documentNo),
    authorizedPerson:legacy!.authorizedPerson,website:legacy!.website,btkZone:legacy!.btkZone,sector:legacy!.sector,
    contacts,matchKey:identityKey(legacy!.companyName,contacts[0]),
  };
  return {shared,memberships,legacyId:legacy?.id,version:(master?.updatedAt || legacy!.updatedAt).toISOString()};
}

export async function workspaceDetail(actor: AgencyActor, identityId: string, categoryId?: string, agencyId?: string) {
  await agencyCategory(actor,categoryId);
  const identity = await loadIdentity(actor,identityId,agencyId);
  const chosen = identity.memberships.find(row => row.categoryId===categoryId);
  if (!chosen || (agencyId && chosen.id!==agencyId))
    throw new AgencyAccessError(404,"İşletme seçili kategoride bulunamadı.");
  const {id,companyName,documentNo,authorizedPerson,website,instagramUrl,btkZone,sector,contacts}=identity.shared;
  const common={id,companyName,documentNo,authorizedPerson,website,instagramUrl,btkZone,sector,contacts};
  const discoverySources=(await discoverySourcesForBusinesses(prisma,[id])).map(source=>source.record);
  const base = {
    common, discoverySources, version:identity.version, memberships:identity.memberships,
    formType:chosen.formType,
  };
  const memberId = chosen.id;
  const [agency, activities, notes, mails, legacyMails, bulk, pending] = await Promise.all([
    prisma.agency.findUniqueOrThrow({where:{id:memberId},select:{id:true,categoryId:true,representativeId:true,salesStage:true,status:true,isUnsubscribed:true,
      representative:{select:{name:true,email:true}}}}),
    prisma.activity.findMany({where:{agencyId:memberId,...visibleActivities(actor.taskOwnerId)},orderBy:[...latest],take:80,include:{
      creator:{select:{name:true,email:true}},assignedTo:{select:{name:true,email:true}},
    }}),
    prisma.conversation.findMany({where:{agencyId:memberId,channelType:"MANUAL_NOTE"},orderBy:[...latest],take:60,include:{
      createdByUser:{select:{name:true,email:true}},messages:{orderBy:[...latest],take:10,select:{id:true,content:true,createdAt:true,senderName:true}},
    }}),
    prisma.mailLog.findMany({where:{agencyId:memberId},orderBy:[...latest],take:60,select:{
      id:true,subject:true,status:true,createdAt:true,sentAt:true,openedAt:true,clickedAt:true,trackingId:true,errorMessage:true,sentBy:{select:{name:true,email:true}},
      delivery:{select:{accountName:true,fromEmail:true,status:true}},
    }}),
    prisma.campaignLog.findMany({where:{agencyId:memberId},orderBy:[...latest],take:60,include:{campaign:{select:{name:true,senderLabel:true,ownerId:true}}}}),
    prisma.bulkJob.findMany({where:{agencyId:memberId},orderBy:[{run:{createdAt:"desc"}},{id:"desc"}],take:60,
      select:{id:true,state:true,attemptedAt:true,finishedAt:true,detail:true,sender:true,run:{select:{templateName:true,createdAt:true,ownerId:true}}}}),
    prisma.activity.findFirst({where:{agencyId:memberId,status:"PENDING",type:{in:["SELF_REMINDER","TASK_ASSIGNMENT"]},...ownedTasks(actor.id)},orderBy:[{dueDate:{sort:"asc",nulls:"last"}},{createdAt:"asc"},{id:"asc"}],
      select:{id:true,content:true,dueDate:true,type:true}}),
  ]);
  const actorIds=[...new Set([...legacyMails.flatMap(m=>m.campaign.ownerId?[m.campaign.ownerId]:[]),...bulk.map(m=>m.run.ownerId)])];
  const historyUsers=actorIds.length?await prisma.user.findMany({where:{id:{in:actorIds}},select:{id:true,name:true,email:true}}):[];
  const actors=Object.fromEntries(historyUsers.map(user=>[user.id,user.name||user.email]));
  return {...base,process:{...agency,categoryId:chosen.categoryId,category:chosen,activities,notes,mails:mails.map(({trackingId,...mail})=>({...mail,demoTracked:!!trackingId&&isDemoTrackingId(trackingId)})),legacyMails,bulk,pending,actors}};
}

export async function createWorkspaceBusiness(actor: AgencyActor,categoryId:string,input:BusinessFormValues) {
  const category = await agencyCategory(actor,categoryId);
  return prisma.$transaction(async tx => {
    await lockBusinessIdentities(tx);
    const candidate = prepareBusiness(category.formType,input);
    const candidates = await findIdentityCandidates(tx,[candidate]);
    let business = identityMatches(candidate,candidates.map(toSharedBusiness));
    const existing = !!business;
    if (business) {
      const matched = candidates.find(row=>row.id===business!.id)!;
      if (actor.allowedCategoryIds && !matched.memberships.some(row=>allowed(actor,row.categoryId) && row.status!=="DELETED"))
        throw new BusinessInputError("Eşleşen ortak kayıt yönetici incelemesi gerektiriyor.");
      const hasCategory = matched.memberships.some(row => row.categoryId && row.status !== "DELETED");
      const alreadyInCategory = matched.memberships.some(row => row.categoryId === categoryId && row.status !== "DELETED");
      if (hasCategory && !alreadyInCategory && !actor.canChangeCategory) {
        throw new AgencyAccessError(403,"Firmanın kategorisini yalnızca Super Admin değiştirebilir.");
      }
      if (!business.documentNo && candidate.documentNo) {
        business = {...business,documentNo:candidate.documentNo};
        await writeSharedBusiness(tx,business);
      }
    } else {
      business = candidate;
      await tx.business.create({data:businessCreateData(business)});
    }
    const attached = await attachBusiness(tx,business,categoryId,"ACTIVE");
    return { id:attached.id,businessId:business.id,status:attached.created ? existing ? "linked" : "new" : "existing" };
  },{timeout:30000});
}

export async function updateWorkspaceBusiness(actor: AgencyActor,identityId:string,categoryId:string|undefined,agencyId:string|undefined,input:BusinessFormValues,version?:string) {
  return prisma.$transaction(async tx=>{
    await lockBusinessIdentities(tx);
    const current = await loadIdentity(actor,identityId,agencyId,tx);
    if (version && version!==current.version) throw new AgencyAccessError(409,"Ortak işletme bilgisi değişti. Yeniden açıp kontrol edin.");
    const category = current.memberships.find(row=>row.categoryId===categoryId);
    if (!category) throw new AgencyAccessError(404,"İşletme bu kategoride bulunamadı.");
    const business = current.legacyId ? await ensureBusinessForAgency(tx,current.legacyId) : current.shared;
    await changeBusinessForm(tx,business,category.formType,input);
    return { businessId:business.id };
  },{timeout:30000});
}

export async function attachWorkspaceBusiness(actor: AgencyActor,identityId:string,categoryId:string) {
  if (!actor.canEdit || !actor.canChangeCategory) {
    throw new AgencyAccessError(403,"Firmanın kategorisini yalnızca Super Admin değiştirebilir.");
  }
  await agencyCategory(actor,categoryId);
  return prisma.$transaction(async tx=>{
    await lockBusinessIdentities(tx);
    const current = await loadIdentity(actor,identityId,undefined,tx);
    const business = current.legacyId ? await ensureBusinessForAgency(tx,current.legacyId) : current.shared;
    const result = await attachBusiness(tx,business,categoryId);
    return {...result,businessId:business.id};
  },{timeout:30000});
}

export async function addWorkspaceNote(actor: AgencyActor,agencyId:string,categoryId:string,content:string) {
  await requireAgencyMembership(actor,agencyId,categoryId);
  return prisma.$transaction(async tx=>{
    const note = await tx.conversation.create({data:{
      agencyId,channelType:"MANUAL_NOTE",createdByUserId:actor.id,
      messages:{create:{content,senderType:"agent",senderName:actor.name || "Personel"}},
    }});
    await tx.agency.update({where:{id:agencyId},data:{lastInteractionAt:new Date()}});
    await tx.agency.updateMany({where:{id:agencyId,representativeId:null},data:{representativeId:actor.id}});
    await tx.agency.updateMany({where:{id:agencyId,status:{in:["PASSIVE","LEAD"]}},data:{status:"ACTIVE"}});
    return note;
  });
}

export async function bulkWorkspaceProcess(tx: Tx,categoryId:string,ids:string[],action:"assign"|"stage",value:string|null) {
  if (categoryId==="all") throw new AgencyAccessError(400,"Kategori seçin.");
  if (action==="assign") {
    if (value && !await tx.user.findFirst({where:{id:value,isActive:true},select:{id:true}}))
      throw new AgencyAccessError(400,"Etkin bir temsilci seçin.");
    return tx.$executeRaw`UPDATE agencies SET representative_id=${value}, updated_at=now()
      WHERE category_id=${categoryId} AND id=ANY(${ids}::text[]) AND status<>'DELETED'`;
  }
  return tx.$executeRaw`UPDATE agencies SET sales_stage=${value as SalesStage|null}::"SalesStage", updated_at=now()
    WHERE category_id=${categoryId} AND id=ANY(${ids}::text[]) AND status<>'DELETED'`;
}

