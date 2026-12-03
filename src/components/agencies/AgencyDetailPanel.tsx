"use client";
import { useEffect,useRef,useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X,Mail,Phone,MapPin,ExternalLink,Pencil,Plus,RefreshCw,Check,CalendarClock,StickyNote,PhoneCall } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ResponsiveSelect } from "@/components/ui/responsive-select";
import type { BusinessFormValues } from "@/lib/business-forms";
import { discoveryRecordSources,discoverySourceLabel,publicHttpUrl,instagramProfile } from "@/lib/discovery-data";
import { stageLabels,type AgencySelection } from "@/lib/agency-list-params";
import { agencyStatusLabels,callLabels,mailStateLabels,turkeyDate } from "@/lib/agency-labels";
import type { AgencyListRow } from "@/services/agency-list";
import type { workspaceDetail } from "@/services/BusinessWorkspaceService";
import { BusinessFields } from "./AgencyDialogs";
import { StageLabel,StateBadge } from "./AgencyTable";
import { errorText,focusClass,readResponse,selectClass,workspaceRequest,type WorkspaceCategory,type WorkspacePermissions,type WorkspaceUser } from "./workspace-types";

type Detail=Awaited<ReturnType<typeof workspaceDetail>>;
type Process=NonNullable<Detail["process"]>;
const tabs={general:"Genel bilgiler",activities:"Aktiviteler",mailing:"Mailing",calls:"Aramalar",notes:"Notlar"} as const;
type Tab=keyof typeof tabs;
const activityLabels:Record<string,string>={CALL_LOG:"Arama",TASK_ASSIGNMENT:"Görev",SELF_REMINDER:"Takip / hatırlatıcı"};
const activityStatus:Record<string,string>={PENDING:"Bekliyor",COMPLETED:"Tamamlandı",CANCELLED:"İptal"};
const callChoices=Object.entries(callLabels).filter(([key])=>key!=="none"&&key!=="unknown");
type Person={name?:string|null;email?:string|null}|null|undefined;
const personName=(person:Person)=>person?.name||person?.email||"Bilinmiyor";
const areaClass="min-h-20 w-full rounded-md border border-slate-200 px-3 py-2 text-sm resize-y focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500";
function commonValues(detail:Detail):BusinessFormValues {
  const {companyName,documentNo,authorizedPerson,website,instagramUrl,btkZone,sector,contacts}=detail.common;
  return {companyName,instagramUrl:instagramUrl||"",documentNo:documentNo||"",authorizedPerson:authorizedPerson||"",website:website||"",btkZone:btkZone||"",sector:sector||"",
    phone:contacts[0]?.phone||"",email:contacts[0]?.email||"",address:contacts[0]?.address||"",province:contacts[0]?.province||"",district:contacts[0]?.district||""};
}
type TimelineItem={id:string;date:Date|string;title:string;actor:string;content:string;status?:string};
function activityItems(p:Process):TimelineItem[]{
  return p.activities.map(a=>({id:a.id,date:a.createdAt,title:activityLabels[a.type]||a.type,actor:personName(a.creator),
    content:[a.callStatus?callLabels[a.callStatus]:"",a.content,a.dueDate?"Takip: "+turkeyDate(a.dueDate):"",a.assignedTo?"Sorumlu: "+personName(a.assignedTo):"",a.completionNote||""].filter(Boolean).join("\n"),
    status:activityStatus[a.status]||a.status}));
}
function noteItems(p:Process):TimelineItem[]{
  return p.notes.flatMap(note=>note.messages.map(m=>({id:m.id,date:m.createdAt,title:"Not",actor:note.createdByUser?personName(note.createdByUser):m.senderName||"Bilinmiyor",content:m.content})));
}
function mailItems(p:Process):TimelineItem[]{
  return [
    ...p.mails.map(m=>({id:"mail:"+m.id,date:m.sentAt||m.createdAt,title:m.subject||"E-posta",actor:personName(m.sentBy),
      content:[m.delivery?[m.delivery.accountName,m.delivery.fromEmail].filter(Boolean).join(" · "):"",
        m.openedAt?"Açılma: "+turkeyDate(m.openedAt,true):"",m.clickedAt?"Tıklanma: "+turkeyDate(m.clickedAt,true):"",m.errorMessage||""].filter(Boolean).join("\n"),
      status:mailStateLabels[m.status]||"Bilinmiyor"})),
    ...p.legacyMails.map(m=>({id:"campaign:"+m.id,date:m.sentAt||m.createdAt,title:"Kampanya · "+m.campaign.name,actor:p.actors[m.campaign.ownerId||""]||"Başlatan kaydedilmedi",content:[m.campaign.senderLabel,m.errorMessage].filter(Boolean).join("\n"),status:mailStateLabels[m.status]||"Bilinmiyor"})),
    ...p.bulk.map(m=>({id:"bulk:"+m.id,date:m.finishedAt||m.attemptedAt||m.run.createdAt,title:"Mailing · "+m.run.templateName,
      actor:p.actors[m.run.ownerId]||"Başlatan kaydedilmedi",content:[m.sender,m.detail].filter(Boolean).join("\n"),status:mailStateLabels[m.state]||"Bilinmiyor"})),
  ];
}
function Timeline({items,empty,limited=false}:{items:TimelineItem[];empty:string;limited?:boolean}){
  const sorted=[...items].sort((a,b)=>new Date(b.date).getTime()-new Date(a.date).getTime());
  return <div className="space-y-2.5">
    {!items.length&&<p className="rounded-md border border-dashed bg-white p-5 text-sm text-slate-500">{empty}</p>}
    {limited&&items.length>0&&<p className="text-xs text-slate-500">En güncel kayıtlar gösteriliyor.</p>}
    {sorted.map(item=><article key={item.id} className="rounded-lg border border-slate-200 bg-white p-3">
      <div className="flex flex-wrap items-start justify-between gap-2"><h4 className="text-sm font-semibold break-words min-w-0">{item.title}</h4>{item.status&&<StateBadge>{item.status}</StateBadge>}</div>
      <p className="mt-1 text-xs text-slate-500">{turkeyDate(item.date,true)} · {item.actor}</p>
      {item.content&&<p className="mt-2 text-sm text-slate-700 whitespace-pre-wrap break-words">{item.content}</p>}
    </article>)}
  </div>;
}

export function AgencyDetailPanel({row,initialCategoryId,categories,users,permissions,opener,onClose,onMutate,onMail}:{
  row:AgencyListRow;initialCategoryId:string;categories:WorkspaceCategory[];users:WorkspaceUser[];permissions:WorkspacePermissions;
  opener?:HTMLElement;onClose:()=>void;onMutate:()=>void;onMail:(categoryId:string,selection:AgencySelection)=>void;
}){
  const [identityId,setIdentityId]=useState(row.businessId);
  const categoryId=initialCategoryId;
  const [detail,setDetail]=useState<Detail|null>(null);
  const [tab,setTab]=useState<Tab>("general");
  const [reload,setReload]=useState(0);
  const [loading,setLoading]=useState(true);
  const [loadError,setLoadError]=useState("");
  const [error,setError]=useState("");
  const [success,setSuccess]=useState("");
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const bodyRef=useRef<HTMLDivElement>(null);
  const [editing,setEditing]=useState(false);
  const [values,setValues]=useState<BusinessFormValues>({});
  const [note,setNote]=useState("");
  const [call,setCall]=useState("");
  const [callStatus,setCallStatus]=useState("");
  const [followDate,setFollowDate]=useState("");
  const [followContent,setFollowContent]=useState("");
  const [followOwner,setFollowOwner]=useState("");
  const [attachTo,setAttachTo]=useState("");
  const dirty=editing||!!(note.trim()||call.trim()||callStatus||followDate||followContent.trim()||followOwner);
  const process=detail?.process;
  useEffect(()=>{
    const controller=new AbortController();
    const params=new URLSearchParams({businessId:identityId});
    params.set("categoryId",categoryId);
    fetch("/api/agencies/workspace?"+params,{signal:controller.signal,cache:"no-store"})
      .then(readResponse<Detail>).then(data=>{if(!controller.signal.aborted){setDetail(data);setLoading(false);}})
      .catch(e=>{if(!controller.signal.aborted){setLoadError(errorText(e));setDetail(null);setLoading(false);}});
    return()=>controller.abort();
  },[identityId,categoryId,reload]);
  useEffect(()=>{
    if(!dirty)return;
    const confirmLeave=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue="";};
    window.addEventListener("beforeunload",confirmLeave);return()=>window.removeEventListener("beforeunload",confirmLeave);
  },[dirty]);
  useEffect(()=>{if(bodyRef.current)bodyRef.current.scrollTop=0;},[tab]);
  function clearDrafts(){setEditing(false);setNote("");setCall("");setCallStatus("");setFollowDate("");setFollowContent("");setFollowOwner("");}
  function discard(){return !dirty||window.confirm("Kaydedilmemiş değişiklikler var. Vazgeçmek istiyor musunuz?");}
  function close(){if(!lock.current&&discard())onClose();}
  function changeTab(value:Tab){if(value===tab||lock.current)return;if(discard()){clearDrafts();setTab(value);setError("");setSuccess("");}}
  async function mutate(body:object,message:string,after?:(data:{businessId?:string;id?:string;created?:boolean})=>void){
    if(lock.current)return;lock.current=true;setBusy(true);setError("");setSuccess("");
    try{const data=await workspaceRequest<{businessId?:string;id?:string;created?:boolean}>(body);after?.(data);setSuccess(message);setLoading(true);setLoadError("");setReload(r=>r+1);onMutate();}
    catch(e){setError(errorText(e));}
    finally{lock.current=false;setBusy(false);}
  }
  function processMutation(action:string,params:object,message:string,after?:()=>void){
    if(!process)return;
    void mutate({action,categoryId:process.categoryId,agencyId:process.id,...params},message,after);
  }
  const instagram = instagramProfile(detail?.common.instagramUrl);
  const title=detail?.common.companyName||row.companyName;
  const currentCategory=categories.find(c=>c.id===categoryId);
  const attachCategories=categories.filter(c=>!detail?.memberships.some(member=>member.categoryId===c.id));
  function sendMail(){
    if(process)onMail(process.categoryId,{mode:"ids",ids:[process.id],query:new URLSearchParams({categoryId:process.categoryId}).toString()});
  }
  return <Dialog.Root open onOpenChange={open=>{if(!open)close();}}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/30 data-[state=open]:animate-in data-[state=open]:fade-in-0"/>
      <Dialog.Content data-testid="agency-detail-panel" className="crm-agency-detail fixed inset-y-0 right-0 z-50 flex w-full sm:w-[580px] max-w-full flex-col border-l border-slate-200 bg-slate-50 shadow-2xl data-[state=open]:animate-in data-[state=open]:slide-in-from-right duration-200"
        onCloseAutoFocus={e=>{e.preventDefault();if(opener?.isConnected)opener.focus({preventScroll:true});}} onInteractOutside={e=>{if(dirty||busy){e.preventDefault();if(!busy)close();}}}>
        <header className="crm-detail-header shrink-0 border-b bg-white px-4 xl:px-5 py-3 xl:py-4 relative space-y-2">
          <Dialog.Title className="text-lg font-semibold text-slate-900 pr-9 leading-snug break-words">{title}</Dialog.Title>
          <Dialog.Description className="text-sm text-slate-500 pr-9">{[detail?.common.documentNo||row.documentNo,detail?.common.contacts[0]?.province||row.province].filter(Boolean).join(" · ")||"Ortak işletme kaydı"}</Dialog.Description>
          <Dialog.Close asChild><Button variant="ghost" size="icon" className="crm-detail-close absolute right-3 top-3" disabled={busy} aria-label="Detay panelini kapat"><X className="size-5"/></Button></Dialog.Close>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-medium text-slate-600">Kategori:</span>
            <strong className="text-blue-700 rounded-md bg-blue-50 px-2 py-1">{currentCategory?.name||"Kategori"}</strong>
            {process&&!loading&&<StageLabel value={process.salesStage}/>}
          </div>
        </header>
        <div role="tablist" aria-label="İşletme detay bölümleri" className="hidden xl:flex shrink-0 overflow-x-auto border-b border-slate-200 bg-white px-3">
          {Object.entries(tabs).map(([key,label])=><button key={key} type="button" role="tab" aria-selected={tab===key} aria-controls={"agency-tab-"+key} disabled={busy}
            className={"shrink-0 whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium "+(tab===key?"border-blue-600 text-blue-700":"border-transparent text-slate-500 hover:text-slate-900")+" "+focusClass} onClick={()=>changeTab(key as Tab)}>{label}</button>)}
        </div>
        <div className="crm-detail-nav xl:hidden shrink-0 bg-white border-b px-3 py-2">
          <ResponsiveSelect label="Detay bölümü" value={tab} disabled={busy} onChange={value=>changeTab(value as Tab)} choices={Object.entries(tabs).map(([value,label])=>({value,label}))}/>
        </div>
        <div ref={bodyRef} role="tabpanel" id={"agency-tab-"+tab} aria-label={tabs[tab]} className="crm-detail-body min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-3 sm:px-5 py-4 space-y-3">
          {loading&&<div className="space-y-3" aria-busy="true"><p role="status" className="text-sm text-slate-500">İşletme bilgileri yükleniyor…</p>{[1,2,3].map(i=><div key={i} className="rounded-lg h-24 bg-slate-200 animate-pulse"/>)}</div>}
          {loadError&&<div role="alert" className="rounded-md border border-red-200 p-4 bg-white text-red-800 text-sm">{loadError}<Button className="mt-2" variant="outline" onClick={()=>{setLoading(true);setLoadError("");setReload(r=>r+1);}}><RefreshCw className="size-4 mr-2"/>Tekrar dene</Button></div>}
          {error&&<p role="alert" className="rounded-md p-3 text-sm bg-red-50 text-red-800 whitespace-pre-line">{error}</p>}
          {success&&<p role="status" className="flex gap-2 items-center rounded-md p-3 text-sm bg-emerald-50 text-emerald-800"><Check className="size-4 shrink-0"/>{success}</p>}
          {detail&&!loading&&!loadError&&tab==="general"&&<>
            <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex items-center justify-between gap-3"><h3 className="font-semibold text-sm">Ortak işletme bilgileri</h3>
                {permissions.canEdit&&!editing&&<Button size="sm" variant="outline" onClick={()=>{setValues(commonValues(detail));setEditing(true);setError("");setSuccess("");}}><Pencil className="size-3.5 mr-1.5"/>Düzenle</Button>}</div>
              {editing?<form className="space-y-3" onSubmit={e=>{e.preventDefault();void mutate({action:"update",businessId:identityId,categoryId,agencyId:process?.id,version:detail.version,values},"Ortak bilgiler güncellendi.",data=>{setEditing(false);if(data.businessId)setIdentityId(data.businessId);});}}>
                <p className="text-xs bg-blue-50 text-blue-800 p-2 rounded-md">Bu değişiklik, işletmenin bulunduğu tüm kategorilerdeki ortak bilgilere uygulanır. Satış ve iletişim geçmişleri değişmez. İlk iletişim kaydını düzenliyorsunuz.</p>
                {detail.formType==="SHORT"&&detail.discoverySources?.length>0&&(!detail.common.contacts[0]?.phone||!detail.common.contacts[0]?.email)&&<p className="text-xs text-slate-600">Keşiften aktarılan bu kayıtta en az bir geçerli telefon veya e-posta zorunludur.</p>}
                <BusinessFields type={detail.formType} values={values} onChange={setValues} disabled={busy} partialContact={detail.formType==="SHORT"&&detail.discoverySources?.length>0&&(!detail.common.contacts[0]?.phone||!detail.common.contacts[0]?.email)}/>
                <div className="crm-dialog-actions flex justify-end gap-2"><Button type="button" variant="outline" disabled={busy} onClick={()=>{if(discard())setEditing(false);}}>Vazgeç</Button><Button type="submit" disabled={busy} className="bg-blue-600 hover:bg-blue-700">Ortak bilgileri kaydet</Button></div>
              </form>:<>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-3 text-sm">
                  {([["Yetkili kişi",detail.common.authorizedPerson],["Sektör",detail.common.sector],["Belge no",detail.common.documentNo],["BTK bölgesi",detail.common.btkZone]] as const).map(([label,value])=><div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="mt-0.5 break-words">{value||"—"}</dd></div>)}
                </dl>
                {detail.formType==="SHORT"&&instagram.url&&<a className="flex items-center gap-2 text-sm text-blue-700 break-all hover:underline" href={instagram.url} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-4 shrink-0"/>Instagram: @{instagram.username}</a>}
                {detail.common.website&&<div className="flex items-center gap-2 text-sm break-all text-slate-700"><ExternalLink className="size-4 shrink-0 text-slate-400"/>{detail.common.website}</div>}
                {detail.common.contacts.map((contact,index)=><div key={index} className="border-t pt-3 space-y-2 text-sm">
                  {detail.common.contacts.length>1&&<p className="text-xs text-slate-500">İletişim {index+1}</p>}
                  {contact.email&&<a className="flex items-center gap-2 text-blue-700 break-all hover:underline" href={"mailto:"+contact.email}><Mail className="size-4 shrink-0"/>{contact.email}</a>}
                  {contact.phone&&<a className="flex items-center gap-2 text-blue-700 break-all hover:underline" href={"tel:"+contact.phone.replace(/[^\d+]/g,"")}><Phone className="size-4 shrink-0"/>{contact.phone}</a>}
                  {[contact.address,contact.district,contact.province].some(Boolean)&&<p className="flex items-start gap-2 text-slate-700"><MapPin className="size-4 shrink-0 mt-0.5 text-slate-400"/>{[contact.address,contact.district,contact.province].filter(Boolean).join(", ")}</p>}
                </div>)}
                {detail.common.contacts.length===0&&<p className="text-sm text-slate-500">İletişim kaydı yok.</p>}
              </>}
            </section>
            {!!detail.discoverySources?.length&&!editing&&<section className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
              <h3 className="font-semibold text-sm">İşletme keşfi · Kaynak bilgileri</h3>
              {detail.discoverySources.map(source=><div key={source.sourceId} className="text-sm space-y-2 border-t pt-3 first:border-0 first:pt-0">
                <p className="text-xs text-slate-500">{[source.country,source.province,source.district,source.neighborhood].filter(Boolean).join(" / ")} · {turkeyDate(source.observedAt)}</p>
                {source.instagramUsername&&publicHttpUrl(source.instagramUrl)&&<a className="flex items-center gap-2 text-blue-700 break-all hover:underline" href={source.instagramUrl} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-4"/>Instagram: @{source.instagramUsername}</a>}
                {source.website&&publicHttpUrl(source.website)&&<a className="block text-blue-700 break-all hover:underline" href={source.website} target="_blank" rel="noopener noreferrer">Kaynak web sitesi</a>}
                <div className="flex flex-wrap items-center gap-2 text-xs">{discoveryRecordSources(source).map(ref=><div key={ref.sourceId} className="flex flex-wrap items-center gap-2"><a className="text-blue-700 hover:underline" href={ref.sourceUrl} target="_blank" rel="noopener noreferrer">{discoverySourceLabel(ref)} ↗</a><a className="text-blue-700 hover:underline" href={ref.licenseUrl} target="_blank" rel="noopener noreferrer">{ref.attribution} · Lisans</a></div>)}{source.emailSource&&<a className="text-blue-700 hover:underline" href={source.emailSource} target="_blank" rel="noopener noreferrer">E-posta kaynağı ↗</a>}</div>
              </div>)}
            </section>}
            <section className="rounded-lg border bg-white p-4 space-y-3">
              <h3 className="text-sm font-semibold">Kategori ilişkileri</h3>
              <div className="flex flex-wrap gap-1.5">{detail.memberships.length?detail.memberships.map(member=><span key={member.id} className={"rounded px-2 py-1 text-xs "+(member.categoryId===categoryId?"bg-blue-100 text-blue-800":"bg-slate-100 text-slate-700")}>{member.name}</span>):<span className="text-sm text-slate-500">Kategori ilişkisi yok.</span>}</div>
              {permissions.canEdit&&attachCategories.length>0&&!editing&&<div className="flex flex-wrap gap-2 items-center">
                <div className="flex-1 min-w-0"><ResponsiveSelect label="Eklenecek kategori" className={selectClass} disabled={busy||dirty} value={attachTo} onChange={setAttachTo} choices={[{value:"",label:"Başka kategoriye ekle…"},...attachCategories.map(c=>({value:c.id,label:c.name}))]}/></div>
                <Button variant="outline" size="sm" disabled={!attachTo||busy||dirty} onClick={()=>void mutate({action:"attach",categoryId:attachTo,businessId:identityId},"Kategori ilişkisi eklendi.",data=>{if(data.businessId)setIdentityId(data.businessId);setAttachTo("");})}><Plus className="size-4 mr-1"/>Ekle</Button>
              </div>}
            </section>
            {process&&<>
              <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-3"><div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Satış süreci · {process.category.name}</h3><StateBadge>{agencyStatusLabels[process.status]||"—"}</StateBadge></div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="grid min-w-0 gap-1.5 text-sm font-medium"><span>Temsilci</span><ResponsiveSelect label="Temsilci" className={selectClass} value={process.representativeId||""} disabled={!permissions.canEdit||busy||dirty} onChange={value=>processMutation("assign",{value:value||null},"Temsilci güncellendi.")}
                    choices={[{value:"",label:"Atanmamış"},...(process.representativeId&&!users.some(u=>u.id===process.representativeId)?[{value:process.representativeId,label:personName(process.representative)}]:[]),...users.map(user=>({value:user.id,label:user.name}))]}/></div>
                  <div className="grid min-w-0 gap-1.5 text-sm font-medium"><span>Satış aşaması</span><ResponsiveSelect label="Satış aşaması" className={selectClass} value={process.salesStage||""} disabled={!permissions.canEdit||busy||dirty} onChange={value=>processMutation("stage",{value:value||null},"Satış aşaması güncellendi.")}
                    choices={[{value:"",label:"Belirlenmedi"},...Object.entries(stageLabels).map(([value,label])=>({value,label}))]}/></div>
                </div>
                {permissions.canMail&&<Button size="sm" variant="outline" className="hidden xl:inline-flex" disabled={busy||dirty} onClick={sendMail}><Mail className="size-4 mr-2"/>Mail gönder</Button>}
              </section>
              <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-3"><h3 className="text-sm flex items-center gap-2 font-semibold"><CalendarClock className="size-4 text-slate-500"/>Sonraki takip</h3>
                {process.pending?<div className="bg-amber-50 border border-amber-100 p-3 rounded-md text-sm">
                  <div className="font-medium text-amber-900">{process.pending.dueDate?turkeyDate(process.pending.dueDate):"Tarih belirlenmedi"}</div><p className="break-words whitespace-pre-wrap">{process.pending.content}</p>
                  {permissions.canEdit&&<Button variant="outline" className="mt-2 bg-white" size="sm" disabled={busy||dirty} onClick={()=>processMutation("complete",{taskId:process.pending!.id},"Takip tamamlandı.")}>Tamamlandı olarak işaretle</Button>}
                </div>:<p className="text-sm text-slate-500">Bekleyen takip yok.</p>}
                {permissions.canEdit&&<form className="space-y-2" onSubmit={e=>{e.preventDefault();processMutation("followup",{date:followDate,content:followContent,assignedToId:followOwner||undefined},"Takip oluşturuldu.",()=>{setFollowDate("");setFollowContent("");setFollowOwner("");});}}>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2"><label className="text-xs text-slate-600">Takip tarihi<Input type="date" required value={followDate} disabled={busy||editing} onChange={e=>setFollowDate(e.target.value)}/></label>
                    <div className="text-xs text-slate-600"><span>Sorumlu</span><ResponsiveSelect label="Sorumlu" className={selectClass} value={followOwner} disabled={busy||editing} onChange={setFollowOwner} choices={[{value:"",label:"Ben"},...users.map(user=>({value:user.id,label:user.name}))]}/></div></div>
                  <label className="block text-xs text-slate-600">Yapılacak işlem<textarea required maxLength={8000} className={areaClass} rows={2} value={followContent} disabled={busy||editing} onChange={e=>setFollowContent(e.target.value)} placeholder="Örn. teklif sonrası tekrar ara"/></label>
                  <Button size="sm" type="submit" disabled={busy||editing||!followDate||!followContent.trim()}>Takip oluştur</Button>
                </form>}
              </section>
            </>}
          </>}
          {detail&&!loading&&!process&&(tab!=="general"||!categoryId)&&<div className="border border-blue-100 rounded-lg bg-blue-50 p-4 text-sm text-blue-800">Kategoriye özel temsilci, satış, mailing ve arama işlemleri için üstten bir kategori seçin.</div>}
          {process&&!loading&&tab==="activities"&&<Timeline items={[...activityItems(process),...noteItems(process),...mailItems(process)]} empty="Bu kategoride henüz aktivite yok." limited/>}
          {process&&!loading&&tab==="mailing"&&<>
            {permissions.canMail&&<Button variant="outline" className="hidden xl:inline-flex" disabled={busy} size="sm" onClick={sendMail}><Mail className="size-4 mr-2"/>Mail gönder</Button>}
            <Timeline items={mailItems(process)} empty="Bu kategoride henüz mail gönderim kaydı yok." limited/>
          </>}
          {process&&!loading&&tab==="calls"&&<>
            {permissions.canEdit&&<form id="agency-call-form" className="rounded-lg border bg-white p-4 space-y-3" onSubmit={e=>{e.preventDefault();processMutation("call",{content:call,callStatus},"Görüşme kaydedildi.",()=>{setCall("");setCallStatus("");});}}>
              <h3 className="text-sm font-semibold">Görüşme kaydet · {process.category.name}</h3>
              <div className="grid gap-1 text-sm font-medium"><span>Görüşme sonucu</span><ResponsiveSelect label="Görüşme sonucu" className={selectClass} required disabled={busy} value={callStatus} onChange={setCallStatus} choices={[{value:"",label:"Sonuç seçin"},...callChoices.map(([value,label])=>({value,label}))]}/></div>
              <label className="grid gap-1 text-sm">Görüşme açıklaması<textarea required maxLength={8000} className={areaClass} rows={3} disabled={busy} value={call} onChange={e=>setCall(e.target.value)}/></label>
              <Button type="submit" className="hidden xl:inline-flex" size="sm" disabled={busy||!callStatus||!call.trim()}>Görüşmeyi kaydet</Button>
            </form>}
            <Timeline items={activityItems(process).filter(item=>item.title==="Arama")} empty="Bu kategoride henüz görüşme kaydı yok." limited/>
          </>}
          {process&&!loading&&tab==="notes"&&<>
            {permissions.canEdit&&<form id="agency-note-form" className="rounded-lg border bg-white p-4 space-y-2" onSubmit={e=>{e.preventDefault();processMutation("note",{content:note},"Not kaydedildi.",()=>setNote(""));}}>
              <label className="grid gap-2 text-sm font-medium">Kategori notu · {process.category.name}<textarea className={areaClass} required maxLength={8000} rows={3} value={note} disabled={busy} onChange={e=>setNote(e.target.value)}/></label>
              <Button type="submit" className="hidden xl:inline-flex" size="sm" disabled={busy||!note.trim()}>Not ekle</Button>
            </form>}
            <Timeline items={noteItems(process)} empty="Bu kategoride henüz not yok." limited/>
          </>}
        </div>
        {process&&(permissions.canEdit||permissions.canMail)&&<footer className="crm-detail-actions grid xl:hidden grid-cols-3 gap-2 shrink-0 bg-white border-t p-3">
          {permissions.canEdit&&(tab==="calls"?
            <Button form="agency-call-form" type="submit" className="crm-keyboard-primary h-auto min-h-11 px-2 whitespace-normal" disabled={busy||loading||!callStatus||!call.trim()}>{busy?"Kaydediliyor…":"Görüşmeyi kaydet"}</Button>:
            <Button type="button" variant="outline" className="crm-keyboard-secondary gap-1 h-auto px-2 whitespace-normal" disabled={busy||loading} onClick={()=>changeTab("calls")}><PhoneCall className="size-4 shrink-0"/><span>Görüşme</span></Button>)}
          {permissions.canEdit&&(tab==="notes"?
            <Button form="agency-note-form" type="submit" className="crm-keyboard-primary h-auto min-h-11 px-2 whitespace-normal" disabled={busy||loading||!note.trim()}>{busy?"Kaydediliyor…":"Notu kaydet"}</Button>:
            <Button type="button" variant="outline" className="crm-keyboard-secondary gap-1 h-auto px-2 whitespace-normal" disabled={busy||loading} onClick={()=>changeTab("notes")}><StickyNote className="size-4 shrink-0"/><span>Not yaz</span></Button>)}
          {permissions.canMail&&<Button type="button" className="crm-keyboard-secondary gap-1 h-auto px-2 whitespace-normal" disabled={busy||loading||dirty} onClick={sendMail}><Mail className="size-4 shrink-0"/><span>Mail gönder</span></Button>}
        </footer>}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
