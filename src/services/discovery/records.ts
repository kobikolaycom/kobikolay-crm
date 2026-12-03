import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { BusinessFormType, Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { AgencyAccessError, type AgencyActor } from "@/lib/agency-access";
import {
  discoveryEligibility, discoveryRecordSources, instagramProfile, emailValue, foldDiscovery, openDiscoveryRecordSchema, phoneIdentity, phoneValue,
  type DiscoveryImportOutcome, type DiscoveryRow, type OpenDiscoveryRecord,
} from "@/lib/discovery-data";
import {
  attachBusiness, BusinessInputError, businessCreateData, findIdentityCandidates, identityKey, identityMatches,
  lockBusinessIdentities, prepareBusiness, realDocument, toSharedBusiness, writeSharedBusiness,
  type SharedBusiness,
} from "@/services/BusinessIdentityService";

const tokenLifetime=4*60*60*1000;
function signature(payload:string) {
  const key=process.env.AUTH_SECRET||process.env.NEXTAUTH_SECRET;
  if(!key)throw new AgencyAccessError(503,"Keşif kayıtlarının doğrulama anahtarı yapılandırılmamış.");
  return createHmac("sha256",key).update("business-discovery:v1\0"+payload).digest("base64url");
}

export function signDiscoveryRecord(record:OpenDiscoveryRecord,actorId:string,now=Date.now()):DiscoveryRow {
  const verified=openDiscoveryRecordSchema.parse(record);
  const payload=Buffer.from(JSON.stringify({actorId,expiresAt:now+tokenLifetime,record:verified}),"utf8").toString("base64url");
  return {...verified,token:payload+"."+signature(payload)};
}
export function readDiscoveryToken(token:string,actorId:string,now=Date.now()):OpenDiscoveryRecord {
  if(typeof token!=="string"||token.length>16000)throw new AgencyAccessError(400,"Keşif kaydı geçersiz.");
  const [payload, mac, extra]=token.split(".");
  if(!payload||!mac||extra!==undefined||!/^[-_A-Za-z0-9]+$/.test(payload)||!/^[-_A-Za-z0-9]{43}$/.test(mac))throw new AgencyAccessError(400,"Keşif kaydı doğrulanamadı. Yeniden arayın.");
  const expected=signature(payload);
  if(!timingSafeEqual(Buffer.from(mac),Buffer.from(expected)))throw new AgencyAccessError(400,"Keşif kaydı doğrulanamadı. Yeniden arayın.");
  try{
    const parsed=JSON.parse(Buffer.from(payload,"base64url").toString("utf8"));
    if(parsed.actorId!==actorId||!Number.isFinite(parsed.expiresAt)||parsed.expiresAt<now)throw new Error("Expired or different actor");
    return openDiscoveryRecordSchema.parse(parsed.record);
  }catch{throw new AgencyAccessError(400,"Keşif kaydının süresi doldu veya başka bir oturuma ait. Yeniden arayın.");}
}

const requestLimits={open:{gap:20000,max:40,label:"Açık veri araması"},google:{gap:5000,max:60,label:"Google Places konum kontrolü"},website:{gap:750,max:200,label:"Web sitesi kontrolü"}};
// A small, CRM-wide budget works across concurrent serverless invocations.
// This is operational metadata, never a list of provider results or API keys.
export async function reserveDiscoveryRequest(kind:keyof typeof requestLimits,now=new Date()) {
  const day=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Istanbul",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
  const limit=requestLimits[kind],category="discovery_limits",key=kind;
  await prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${"crm-discovery-rate:"+kind}))`;
    const row=await tx.systemSetting.findUnique({where:{category_key:{category,key}}});
    let old:{day?:string;count?:number;at?:number}={};
    try{old=JSON.parse(row?.value||"{}");}catch{/* invalid metadata: initialize */}
    const count=old.day===day&&Number.isSafeInteger(old.count)&&Number(old.count)>=0?Number(old.count):0;
    if(count>=limit.max)throw new AgencyAccessError(429,`${limit.label} için günlük güvenli sorgu sınırına ulaşıldı.`);
    if(typeof old.at==="number"&&now.getTime()-old.at<limit.gap)throw new AgencyAccessError(429,`${limit.label} için kısa süre bekleyip yeniden deneyin.`);
    const value=JSON.stringify({day,count:count+1,at:now.getTime()});
    await tx.systemSetting.upsert({where:{category_key:{category,key}},update:{value},create:{category,key,value}});
  });
}

type Tx=Prisma.TransactionClient;
type Category={id:string;formType:BusinessFormType};
const membershipSelect={id:true,categoryId:true,status:true,isUnsubscribed:true} as const;
const accessible=(actor:AgencyActor,memberships:{categoryId:string|null;status:string}[])=>actor.allowedCategoryIds===undefined||memberships.some(m=>m.categoryId&&actor.allowedCategoryIds!.includes(m.categoryId)&&m.status!=="DELETED");

export function prepareDiscoveryBusiness(record:OpenDiscoveryRecord,type:BusinessFormType,documentNo=""):SharedBusiness {
  const issue=discoveryEligibility(record,type,documentNo);
  if(issue)throw new BusinessInputError(issue);
  const input={companyName:record.companyName,phone:record.phone,email:record.email,address:record.address,province:record.province,district:record.district,website:record.website,sector:record.sector,documentNo};
  if(type==="TRAVEL_AGENCY")return {...prepareBusiness(type,input),sector:record.sector||null};
  const contacts=[{phone:record.phone||null,email:record.email||null,address:record.address||null,province:record.province||null,district:record.district||null}];
  return {id:randomUUID(),instagramUrl:instagramProfile(record.instagramUrl).url || null,companyName:record.companyName,documentNo:null,authorizedPerson:null,website:record.website||null,btkZone:null,sector:record.sector||null,contacts,matchKey:identityKey(record.companyName,contacts[0])};
}

function sameText(a:string|null|undefined,b:string|null|undefined) {
  return !!a&&!!b&&foldDiscovery(a)===foldDiscovery(b);
}
function conflicting(a:string|null|undefined,b:string|null|undefined) {return !!a&&!!b&&!sameText(a,b);}

// Do not merge different branches on name alone. Exact source keys and the
// existing full document/contact identity rules take precedence. A partial
// contact match requires the same company name, a matching contact and no
// conflict in known address/location or the other contact field.
type MatchableBusiness=Pick<SharedBusiness,"companyName"|"contacts"|"documentNo">;
export function partialDiscoveryMatch(candidate:MatchableBusiness,other:MatchableBusiness):"match"|"review"|"different" {
  if(!sameText(candidate.companyName,other.companyName))return "different";
  const c=candidate.contacts[0];
  if(!c)return "different";
  let review=false;
  for(const existing of other.contacts){
    const samePhone=!!c.phone&&!!existing.phone&&phoneIdentity(c.phone)===phoneIdentity(existing.phone);
    const sameEmail=!!c.email&&!!existing.email&&emailValue(c.email)===emailValue(existing.email);
    const locationConflict=conflicting(c.province,existing.province)||conflicting(c.district,existing.district)||conflicting(c.address,existing.address);
    if(samePhone||sameEmail){
      const conflict=(!!c.phone&&!!existing.phone&&!samePhone)||(!!c.email&&!!existing.email&&!sameEmail)||locationConflict||
        (!!candidate.documentNo&&!!other.documentNo&&candidate.documentNo!==other.documentNo);
      if(!conflict)return "match";
      review=true;
    }
    if(!locationConflict&&(sameText(c.address,existing.address)||(sameText(c.province,existing.province)&&sameText(c.district,existing.district))))review=true;
  }
  return review?"review":"different";
}

async function namedCandidates(tx:Tx,name:string) {
  const characters="ÇĞİIÖŞÜçğıöşüÂâÊêÎîÔôÛû";
  const folded=[...characters].map(foldDiscovery).join("");
  const rows=await tx.$queryRaw<{id:string}[]>`SELECT id FROM businesses
    WHERE regexp_replace(lower(translate(normalize(trim(company_name), NFC),${characters},${folded})), '[[:space:]]+', ' ', 'g')=${foldDiscovery(name)} LIMIT 201`;
  if(rows.length>200)throw new BusinessInputError("Aynı isimde çok sayıda işletme var. Kimlik bilgilerini gözden geçirin.");
  return rows.map(row=>row.id);
}

function mergeMissing(existing:SharedBusiness,candidate:SharedBusiness,confirmedSource:boolean) {
  // Shared identity and previous CRM edits remain authoritative. When the same
  // licensed source later obtains a missing contact, fill only empty fields.
  const next={...existing,documentNo:existing.documentNo||candidate.documentNo};
  if(confirmedSource&&sameText(existing.companyName,candidate.companyName)){
    const contact=existing.contacts[0], incoming=candidate.contacts[0];
    const conflict=contact&&incoming&&((!!contact.phone&&!!incoming.phone&&phoneIdentity(contact.phone)!==phoneIdentity(incoming.phone))||
      (!!contact.email&&!!incoming.email&&emailValue(contact.email)!==emailValue(incoming.email))||conflicting(contact.province,incoming.province)||conflicting(contact.district,incoming.district));
    if(incoming&&!conflict){
      const filled={phone:contact?.phone||incoming.phone,email:contact?.email||incoming.email,address:contact?.address||incoming.address,
        province:contact?.province||incoming.province,district:contact?.district||incoming.district};
      next.contacts=[filled,...existing.contacts.slice(1)];
      next.website=existing.website||candidate.website;
      next.sector=existing.sector||candidate.sector;
      next.instagramUrl=existing.instagramUrl||candidate.instagramUrl;
    }
  }
  return next;
}

export async function importDiscoveryRecord(actor:AgencyActor,category:Category,record:OpenDiscoveryRecord,documentNo=""):Promise<DiscoveryImportOutcome> {
  if(!actor.canView||!actor.canImport||(actor.allowedCategoryIds&&!actor.allowedCategoryIds.includes(category.id)))throw new AgencyAccessError(403,"Bu kategoriye aktarım yetkiniz yok.");
  const sourceId=record.sourceId;
  try{
    const candidate=prepareDiscoveryBusiness(record,category.formType,documentNo);
    return await prisma.$transaction(async tx=>{
      await lockBusinessIdentities(tx);
      const references=discoveryRecordSources(record);
      const knownSources=await tx.businessDiscoverySource.findMany({where:{id:{in:references.map(ref=>ref.sourceId)}}});
      if(new Set(knownSources.map(source=>source.businessId)).size>1)throw new BusinessInputError("Kaynaklar farklı ortak işletmelere bağlı. Yönetici incelemesi gerekli.");
      const source=knownSources.find(item=>item.id===sourceId);
      const knownBusinessId=knownSources[0]?.businessId;
      const [strong,names]=await Promise.all([findIdentityCandidates(tx,[candidate]),namedCandidates(tx,candidate.companyName)]);
      const ids=[...new Set([...strong.map(b=>b.id),...names,...(knownBusinessId?[knownBusinessId]:[])])];
      const rows=ids.length?await tx.business.findMany({where:{id:{in:ids}},include:{memberships:{select:membershipSelect}}}):[];
      const full=identityMatches(candidate,rows.map(toSharedBusiness));
      const sourceMatch=knownBusinessId?rows.find(b=>b.id===knownBusinessId):undefined;
      if(sourceMatch&&full&&full.id!==sourceMatch.id)throw new BusinessInputError("Kaynak kimliği ve mevcut işletme kimliği çakışıyor. Yönetici incelemesi gerekli.");
      if(sourceMatch&&!full&&!sameText(sourceMatch.companyName,candidate.companyName))throw new BusinessInputError("Kaynak işletmenin adı değişmiş. Eşleşmeyi yönetici kontrol etmelidir.");
      let row=sourceMatch||rows.find(b=>b.id===full?.id);
      if(!row){
        const matches=rows.filter(b=>partialDiscoveryMatch(candidate,toSharedBusiness(b))==="match");
        if(matches.length>1)throw new BusinessInputError("Birden fazla ortak işletme eşleşiyor. Yönetici incelemesi gerekli.");
        if(matches.length===1)row=matches[0];
        if(!row&&rows.some(b=>partialDiscoveryMatch(candidate,toSharedBusiness(b))==="review"))throw new BusinessInputError("Olası mevcut işletme bulundu. İletişim ve adres bilgilerini kontrol edin.");
      }
      let shared:SharedBusiness;
      if(row){
        if(!accessible(actor,row.memberships))throw new BusinessInputError("Eşleşen ortak kayıt yönetici incelemesi gerektiriyor.");
        if(row.memberships.some(m=>m.categoryId===category.id&&m.status==="DELETED"))throw new BusinessInputError("Bu kategoride daha önce silinmiş bir kayıt var. Yönetici incelemesi gerekli.");
        if(candidate.documentNo&&realDocument(row.documentNo)&&candidate.documentNo!==row.documentNo)throw new BusinessInputError("Belge numarası mevcut ortak işletmeyle çelişiyor.");
        const current=toSharedBusiness(row);
        shared=mergeMissing(current,candidate,!!sourceMatch||partialDiscoveryMatch(candidate,current)==="match");
        if(category.formType==="TRAVEL_AGENCY"&&(!phoneValue(shared.contacts[0]?.phone)||!emailValue(shared.contacts[0]?.email)))
          throw new BusinessInputError("Tam form için ortak işletme kaydının telefon ve e-posta bilgilerini tamamlayın.");
        if(JSON.stringify(current)!==JSON.stringify(shared))await writeSharedBusiness(tx,shared);
      }else{
        shared=candidate;
        await tx.business.create({data:businessCreateData(shared)});
      }
      const membership=await attachBusiness(tx,shared,category.id);
      if(membership.created&&row?.memberships.some(m=>m.isUnsubscribed))await tx.agency.update({where:{id:membership.id},data:{isUnsubscribed:true}});
      const observedAt=new Date(record.observedAt);
      if(!source)await tx.businessDiscoverySource.create({data:{id:sourceId,businessId:shared.id,data:record,observedAt}});
      else if(observedAt>source.observedAt||(source.observedAt.getTime()===observedAt.getTime()&&record.websiteState==="checked"))
        await tx.businessDiscoverySource.update({where:{id:sourceId},data:{data:record,observedAt}});
      // Bind corroborating provider IDs to the same shared business. An
      // independently imported observation can still update its own source
      // later; do not overwrite an existing observation from that provider.
      for(const ref of references.slice(1))if(!knownSources.some(item=>item.id===ref.sourceId)){
        const alias=openDiscoveryRecordSchema.parse({...record,...ref,relatedSources:references.filter(item=>item.sourceId!==ref.sourceId)});
        await tx.businessDiscoverySource.create({data:{id:ref.sourceId,businessId:shared.id,data:alias,observedAt}});
      }
      const status=membership.created?(row?"linked":"new"):"existing";
      return {sourceId,status,message:status==="new"?"İşletme kategoriye eklendi.":status==="linked"?"Ortak işletme bu kategoriye bağlandı. Mevcut geçmiş korundu.":"İşletme zaten seçili kategoride."};
    },{timeout:20000});
  }catch(error){
    if(error instanceof BusinessInputError)return {sourceId,status:"error",message:error.message};
    if(error&&typeof error==="object"&&"code" in error&&error.code==="P2002")return {sourceId,status:"error",message:"İşletme kimliği başka bir kayıtla çakıştı. Yeniden kontrol edin."};
    throw error;
  }
}

export async function discoverySourcesForBusinesses(db:Tx,ids:string[]) {
  const sources:{businessId:string;record:OpenDiscoveryRecord}[]=[];
  const seen=new Set<string>();
  const unique=[...new Set(ids)];
  for(let start=0;start<unique.length;start+=1000){
    const rows=await db.businessDiscoverySource.findMany({where:{businessId:{in:unique.slice(start,start+1000)}},orderBy:[{observedAt:"desc"},{id:"asc"}]});
    for(const row of rows){const parsed=openDiscoveryRecordSchema.safeParse(row.data);if(parsed.success){const record=parsed.data;const key=JSON.stringify([row.businessId,record.observedAt,discoveryRecordSources(record).map(ref=>ref.sourceId).sort()]);if(!seen.has(key)){seen.add(key);sources.push({businessId:row.businessId,record});}}}
  }
  return sources;
}
