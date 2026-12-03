"use client";

import { useEffect,useRef,useState,type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import * as MenuPrimitive from "@radix-ui/react-dropdown-menu";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle,ArrowUpRight,Building2,Check,CheckCircle2,ChevronDown,Eye,Info,Layers,Loader2,Mail,MailPlus,Plus,RefreshCw,Send,Settings,ShieldCheck,UsersRound,X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog,DialogClose,DialogContent,DialogDescription,DialogHeader,DialogOverlay,DialogPortal,DialogTitle,DialogTrigger } from "@/components/ui/dialog";
import { DropdownMenu,DropdownMenuContent,DropdownMenuItem,DropdownMenuLabel,DropdownMenuSeparator,DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ResponsiveSelect } from "@/components/ui/responsive-select";
import { useCompactLayout } from "@/components/layout/MobileViewport";
import { smtpPath } from "@/lib/integrations/fields";
import { cn } from "@/lib/utils";
import type { MailingProgress } from "@/services/MailingService";
import type { AgencySelection } from "@/lib/agency-list-params";
import { mailingConfirmReason,mailingNumber,mailingPreviewReason,reconcileMailingConfiguration,type MailingConfiguration,type MailingContext,type MailingPreview } from "./mailing-composer-state";
import { MailingRecipientPreview } from "./MailingRecipientPreview";

const buttonOutline="h-12 rounded-[10px] border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 shadow-none hover:bg-slate-50 active:scale-100 disabled:opacity-50";
const buttonPrimary="h-12 rounded-[10px] bg-primary px-4 text-sm font-semibold text-white shadow-none hover:bg-blue-700 active:scale-100 disabled:opacity-50";
const selectStyle="flex h-12 w-full min-w-0 items-center rounded-[10px] border border-slate-200 bg-white px-3.5 text-sm text-slate-800 shadow-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400";

async function readResponse<T>(response:Response):Promise<T>{
  const data=await response.json().catch(()=>null);
  if(!response.ok)throw new Error(data?.error||(response.status===401?"Oturumunuz sona erdi.":response.status===403?"Bu işlem için yetkiniz yok.":"Mailing işlemi tamamlanamadı."));
  if(!data)throw new Error("Sunucudan geçerli bir yanıt alınamadı.");
  return data as T;
}
async function request<T>(body:object,url="/api/bulk"):Promise<T>{
  return readResponse<T>(await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}));
}

function SetupWarning({children,actions}:{children:ReactNode;actions:ReactNode}){
  return <div className="rounded-[10px] border border-amber-200 bg-amber-50 p-4">
    <div className="flex items-start gap-3 text-sm leading-relaxed text-amber-800">
      <AlertCircle aria-hidden="true" className="mt-0.5 size-[18px] shrink-0"/>
      <div className="min-w-0">
        <p className="font-medium">{children}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">{actions}</div>
      </div>
    </div>
  </div>;
}
function SetupLink({href,children,secondary=false}:{href:string;children:ReactNode;secondary?:boolean}){
  return <Button asChild variant="outline" className={cn("min-h-9 h-auto max-w-full whitespace-normal rounded-lg border-amber-200 bg-white px-3 py-2 text-xs font-semibold text-amber-900 shadow-none hover:bg-amber-100 active:scale-100",secondary&&"border-transparent bg-transparent text-amber-900 hover:bg-amber-100")}>
    <a href={href} target="_blank" rel="noopener noreferrer" className="gap-1.5">{children}<ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true"/></a>
  </Button>;
}
function CategoryCard({category}:{category:MailingContext["category"]}){
  return <section aria-label="İşletme kategorisi" className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-blue-100 bg-blue-50 px-4 py-4 sm:px-5">
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <div className="flex size-11 shrink-0 items-center justify-center rounded-[10px] border border-blue-100 bg-white text-blue-600"><Building2 className="size-5" aria-hidden="true"/></div>
      <div className="min-w-0">
        <p className="text-xs font-medium text-slate-500">İşletme kategorisi</p>
        <p className="mt-1 break-words text-[15px] font-semibold leading-snug text-slate-900">{category.name}</p>
      </div>
    </div>
    <div className="flex shrink-0 items-center gap-2.5 border-blue-100 text-blue-700 sm:border-l sm:pl-5">
      <UsersRound className="size-5 shrink-0" aria-hidden="true"/>
      <div>
        <p className="text-lg font-semibold leading-tight tabular-nums" aria-live="polite" data-testid="mailing-category-count">{mailingNumber(category.firmCount)}</p>
        <p className="text-xs text-slate-500">Kayıtlı firma</p>
      </div>
    </div>
  </section>;
}
function SenderSelect({accounts,selected,disabled,onChange}:{accounts:MailingContext["accounts"];selected:string[];disabled:boolean;onChange:(ids:string[])=>void}){
  const chosen=accounts.filter(a=>selected.includes(a.id));
  const compact=useCompactLayout();
  const trigger=<Button id="mail-sender" aria-label="Gönderici Hesabı" aria-describedby="mail-sender-value" variant="outline" disabled={disabled||!accounts.length}
        className={cn(selectStyle,"justify-between gap-3 font-normal hover:bg-slate-50 active:scale-100 disabled:opacity-100")}>
        {chosen.length===1?<span className="flex min-w-0 items-center gap-2"><span className="truncate font-medium">{chosen[0].name}</span><span className="hidden min-w-0 truncate text-xs text-slate-500 min-[480px]:inline">· {chosen[0].fromEmail}</span></span>
          :chosen.length>1?<span className="min-w-0 truncate font-medium">{mailingNumber(chosen.length)} gönderici hesabı seçildi</span>
          :<span className="truncate text-slate-500">{accounts.length?"Gönderici hesabı seçin":"Aktif hesap bulunamadı"}</span>}
        <span id="mail-sender-value" className="sr-only">{chosen.length?chosen.map(a=>a.name+" · "+a.fromEmail).join(", "):accounts.length?"Hesap seçilmedi":"Aktif hesap bulunamadı"}</span>
        <ChevronDown className="size-4 shrink-0 text-slate-400" aria-hidden="true"/>
      </Button>;
  if(compact)return <Dialog>
    <DialogTrigger asChild>{trigger}</DialogTrigger>
    <DialogContent layerClassName="z-[70]">
      <DialogHeader><DialogTitle>Gönderici hesabı</DialogTitle><DialogDescription>Aktif gönderici hesaplarını seçin.</DialogDescription></DialogHeader>
      <div className="max-h-[52dvh] overflow-y-auto space-y-2">
        {accounts.map(account=><label key={account.id} className="flex items-center gap-2 rounded-xl border bg-slate-50 p-2">
          <Checkbox aria-label={account.name+" seç"} checked={selected.includes(account.id)} onCheckedChange={checked=>onChange(accounts.filter(a=>a.id===account.id?checked===true:selected.includes(a.id)).map(a=>a.id))}/>
          <span className="min-w-0 flex-1"><span className="block break-words font-medium text-sm">{account.name}</span><span className="block break-all text-xs text-slate-500">{account.fromEmail}</span></span>
          <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">Aktif</span>
        </label>)}
      </div>
      <DialogClose asChild><Button className="w-full">Tamam</Button></DialogClose>
    </DialogContent>
  </Dialog>;
  return <DropdownMenu modal={false}>
    <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
    <DropdownMenuContent align="start" sideOffset={6} className="z-[80] max-h-[min(320px,var(--radix-dropdown-menu-content-available-height))] w-[var(--radix-dropdown-menu-trigger-width)] max-w-[calc(100vw-32px)] overflow-y-auto rounded-xl border-slate-200 bg-white p-1.5 shadow-lg">
      <DropdownMenuLabel className="px-3 py-2 text-xs font-medium text-slate-500">Aktif gönderici hesapları</DropdownMenuLabel>
      {accounts.map(account=><MenuPrimitive.CheckboxItem key={account.id} textValue={account.name+" "+account.fromEmail} checked={selected.includes(account.id)}
        onSelect={e=>e.preventDefault()} onCheckedChange={checked=>onChange(accounts.filter(a=>a.id===account.id?checked:selected.includes(a.id)).map(a=>a.id))}
        className="relative flex cursor-pointer select-none items-center gap-3 rounded-lg py-2.5 pl-3 pr-3 text-sm outline-none focus:bg-blue-50">
        <span className={cn("flex size-4 shrink-0 items-center justify-center rounded border",selected.includes(account.id)?"border-blue-600 bg-blue-600 text-white":"border-slate-300 bg-white")}><MenuPrimitive.ItemIndicator><Check className="size-3.5"/></MenuPrimitive.ItemIndicator></span>
        <span className="min-w-0 flex-1"><span className="block break-words font-medium text-slate-900">{account.name}</span><span className="block break-all text-xs text-slate-500">{account.fromEmail}</span></span>
        <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">Aktif</span>
      </MenuPrimitive.CheckboxItem>)}
      <DropdownMenuSeparator className="bg-slate-100"/>
      <DropdownMenuItem className="cursor-pointer justify-end px-3 py-2.5 font-semibold text-blue-700">Tamam</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}
function LoadingConfiguration(){
  return <div aria-busy="true" role="status" className="space-y-5">
    <div className="h-[88px] animate-pulse rounded-xl bg-slate-100"/>
    {[0,1].map(index=><div className="space-y-3" key={index}><div className="h-4 w-40 animate-pulse rounded bg-slate-100"/><div className="h-12 animate-pulse rounded-lg bg-slate-100"/></div>)}
    <p className="text-sm text-slate-500">Mailing bilgileri yükleniyor…</p>
  </div>;
}

type Approval={key:string;data:MailingPreview;requestId:string};
type WorkKind="preview"|"confirm"|"cancel";
export function MailingComposer({categoryId,ids,workspaceSelection,runId,onClose,onQueued}:{
  categoryId:string;ids:string[];workspaceSelection?:AgencySelection;runId?:string;onClose:()=>void;onQueued?:()=>void;
}){
  const router=useRouter();
  const scope=JSON.stringify([categoryId,ids,workspaceSelection,runId]);
  const [configuration,setConfiguration]=useState<MailingConfiguration|null>(null);
  const [loadFailure,setLoadFailure]=useState<{scope:string;message:string}|null>(null);
  const [refreshingScope,setRefreshingScope]=useState<string|null>(null);
  const [approval,setApproval]=useState<Approval|null>(null);
  const [queuedScope,setQueuedScope]=useState<string|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState<WorkKind|null>(null);
  const lock=useRef(false);
  const mounted=useRef(true);
  const refreshRef=useRef<()=>void>(()=>{});
  const previewRef=useRef<HTMLDivElement>(null);
  const contentRef=useRef<HTMLDivElement>(null);
  const opener=useRef<HTMLElement|null>(null);
  const config=configuration?.scope===scope?configuration:null;
  const context=config?.context;
  const loadError=loadFailure?.scope===scope?loadFailure.message:"";
  const refreshing=refreshingScope===scope;
  const templateId=config?.templateId||"";
  const accountIds=config?.accountIds||[];
  const selectedTemplate=context?.templates.find(t=>t.id===templateId);
  const approvalKey=JSON.stringify([scope,config?.revision,templateId,accountIds]);
  const preview=approval?.key===approvalKey?approval.data:null;
  const queued=queuedScope===scope;
  const run=context?.run;
  const selection={categoryId,ids,workspaceSelection,templateId,accountIds};
  const previewReason=mailingPreviewReason(config,!!workspaceSelection||ids.length>0,loadError);
  const confirmReason=context?.releaseReason || mailingConfirmReason(previewReason,preview);

  useEffect(()=>{
    mounted.current=true;
    let current=true;
    let pending:AbortController|null=null;
    async function refresh(interactive=false){
      if(!current||lock.current||pending)return;
      const controller=new AbortController();
      pending=controller;
      if(interactive)setRefreshingScope(scope);
      const params=new URLSearchParams({categoryId});
      if(runId)params.set("runId",runId);
      try{
        const data=await readResponse<MailingContext>(await fetch("/api/mailings?"+params,{cache:"no-store",signal:controller.signal}));
        if(!current)return;
        setConfiguration(previous=>reconcileMailingConfiguration(previous,scope,data));
        setLoadFailure(null);
      }catch(e){
        if(current&&!controller.signal.aborted)setLoadFailure({scope,message:e instanceof Error?e.message:"Mailing bilgileri yüklenemedi."});
      }finally{
        pending=null;
        if(current&&interactive)setRefreshingScope(null);
      }
    }
    // Separate setup tabs keep the unsent selection intact. Re-read current
    // configuration on return as well as periodically while this modal is visible.
    const refreshVisible=()=>{if(document.visibilityState==="visible")void refresh();};
    refreshRef.current=()=>void refresh(true);
    void refresh();
    window.addEventListener("focus",refreshVisible);
    document.addEventListener("visibilitychange",refreshVisible);
    const interval=window.setInterval(refreshVisible,12000);
    return()=>{current=false;mounted.current=false;pending?.abort();window.removeEventListener("focus",refreshVisible);document.removeEventListener("visibilitychange",refreshVisible);window.clearInterval(interval);};
  },[scope,categoryId,runId]);
  useEffect(()=>{
    if(preview&&previewRef.current)previewRef.current.scrollIntoView({block:"start",inline:"nearest"});
  },[preview]);

  function updateSelection(values:Partial<Pick<MailingConfiguration,"templateId"|"accountIds">>){
    setConfiguration(current=>current?.scope===scope?{...current,...values}:current);
    setApproval(null);setError("");
  }
  async function work(kind:WorkKind,task:()=>Promise<void>){
    if(lock.current)return;
    if(!navigator.onLine){setError("Bağlantı yok. Seçimleriniz korundu. Tekrar deneyin.");return;}
    lock.current=true;setBusy(kind);setError("");
    try{await task();}
    catch(e){if(mounted.current)setError(e instanceof TypeError?"Sunucudan yanıt alınamadı. Gönderim durumunu kontrol edip tekrar deneyin.":e instanceof Error?e.message:"İşlem tamamlanamadı.");}
    finally{lock.current=false;if(mounted.current)setBusy(null);}
  }
  function inspect(){
    if(previewReason||refreshing)return;
    void work("preview",async()=>{
      setApproval(null);
      const data=await request<MailingPreview>({...selection,action:"preview"});
      if(mounted.current)setApproval({key:approvalKey,data,requestId:crypto.randomUUID()});
    });
  }
  function confirm(){
    if(confirmReason||refreshing||!preview||!approval)return;
    // The existing server-side proof and idempotency key remain mandatory.
    // A retry of the same confirmed preview uses the same request ID.
    void work("confirm",async()=>{
      await request({...selection,action:"confirm",id:approval.requestId,signature:preview.signature});
      if(mounted.current){setQueuedScope(scope);if(onQueued)onQueued();else router.refresh();}
    });
  }
  const setupUrl=(action:"create"|"assign")=>"/mail-sablonlari?"+new URLSearchParams({categoryId,mailingSetup:action});
  const disabled=!!busy||refreshing;
  const footerReason=busy==="preview"?"Alıcılar ve gönderim planı kontrol ediliyor…":busy==="confirm"?"Onaylanan gönderim güvenli kuyruğa alınıyor…":refreshing?"Bağlantılar güncelleniyor…":confirmReason;

  return <Dialog open onOpenChange={open=>{if(!open&&!lock.current)onClose();}}>
    <DialogPortal>
      <DialogOverlay className="z-[60] bg-slate-900/35 backdrop-blur-[3px]"/>
      <DialogPrimitive.Content ref={contentRef} className="crm-mailing-dialog fixed xl:left-1/2 xl:top-1/2 z-[60] flex max-h-[calc(100dvh_-_24px)] w-[calc(100%_-_24px)] max-w-[780px] xl:-translate-x-1/2 xl:-translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-[0_24px_72px_-24px_rgba(15,23,42,0.35)] outline-none sm:max-h-[calc(100dvh_-_40px)] sm:w-[calc(100%_-_40px)]"
        data-testid="mailing-composer"
        onOpenAutoFocus={event=>{opener.current=document.activeElement instanceof HTMLElement?document.activeElement:null;event.preventDefault();contentRef.current?.focus({preventScroll:true});}}
        onCloseAutoFocus={event=>{if(opener.current?.isConnected){event.preventDefault();opener.current.focus({preventScroll:true});}}}
        onEscapeKeyDown={event=>{if(lock.current)event.preventDefault();}}
        onPointerDownOutside={event=>{if(lock.current)event.preventDefault();}}>
        <header className="crm-mailing-header grid shrink-0 grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-x-3 gap-y-2.5 border-b border-slate-200 px-4 py-4 sm:flex sm:items-start sm:gap-4 sm:px-7 sm:py-6">
          <div className="col-start-1 row-start-1 flex size-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 sm:size-12">
            {run?<Mail className="size-6" aria-hidden="true"/>:<MailPlus className="size-6" aria-hidden="true"/>}
          </div>
          <div className="contents min-w-0 flex-1 sm:block">
            <DialogTitle className="col-start-2 row-start-1 text-[18px] font-semibold leading-snug tracking-tight text-slate-900 sm:text-xl">{run?"Mailing durumu":"Tanıtım E-postası Gönder"}</DialogTitle>
            <DialogDescription className="col-span-3 row-start-2 max-w-[560px] text-[13px] leading-relaxed text-slate-500 sm:mt-1.5 sm:text-sm">{run?"Gönderim durumunu ve kalan alıcıları takip edin.":"Seçilen işletme kategorisindeki firmalara toplu tanıtım e-postası gönderin."}</DialogDescription>
          </div>
          <DialogClose asChild><Button size="icon" variant="ghost" aria-label="Mailing penceresini kapat" disabled={!!busy}
            className="col-start-3 row-start-1 -mr-1 -mt-1 size-9 shrink-0 rounded-[10px] text-slate-500 hover:bg-slate-100 hover:text-slate-900 active:scale-100"><X className="size-5"/></Button></DialogClose>
        </header>

        <div className="crm-mailing-body min-h-0 min-w-0 flex-1 space-y-5 xl:space-y-6 overflow-y-auto overscroll-contain px-4 py-4 sm:px-7 sm:py-6" aria-busy={!!busy||refreshing}>
          {loadError&&<div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <span className="flex min-w-0 items-start gap-2 break-words"><AlertCircle className="mt-0.5 size-4 shrink-0"/>{loadError}</span>
            <Button variant="outline" size="sm" disabled={disabled} onClick={()=>refreshRef.current()} className="gap-1.5 border-red-200 bg-white shadow-none"><RefreshCw className={cn("size-4",refreshing&&"animate-spin")}/>Tekrar dene</Button>
          </div>}
          {!context&&!loadError&&<LoadingConfiguration/>}
          {context&&!run&&!queued&&<>
            <CategoryCard category={context.category}/>
            <section className="space-y-3" aria-label="E-posta şablonu seçimi">
              <Label htmlFor="mail-template" className="flex items-center gap-2 text-sm font-semibold text-slate-800"><Layers className="size-[18px] text-slate-500" aria-hidden="true"/>E-posta Şablonu <span aria-hidden="true" className="text-red-500">*</span></Label>
              <ResponsiveSelect id="mail-template" label="E-posta Şablonu" required className={selectStyle} value={templateId} disabled={disabled||!context.templates.length}
                layerClassName="z-[70]" onChange={templateId=>updateSelection({templateId})}
                choices={[...(!templateId?[{value:"",label:context.templates.length?"E-posta şablonu seçin":"Şablon bulunamadı"}]:[]),...context.templates.map(t=>({value:t.id,label:t.name}))]}/>
              {!context.templates.length?<SetupWarning actions={<>
                <SetupLink href={setupUrl("create")}><Plus className="size-4 shrink-0" aria-hidden="true"/>Şablon oluştur</SetupLink>
                <SetupLink href={setupUrl("assign")} secondary><Layers className="size-4 shrink-0" aria-hidden="true"/>Mevcut şablonu ata</SetupLink>
              </>}>Bu kategoriye atanmış bir e-posta şablonu bulunmuyor.</SetupWarning>:selectedTemplate&&<details className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-medium text-slate-600 [&::-webkit-details-marker]:hidden"><span className="flex min-w-0 items-center gap-2"><Eye className="size-4 shrink-0 text-slate-500" aria-hidden="true"/><span className="truncate">{selectedTemplate.subject?"Konu: "+selectedTemplate.subject:"Şablon içeriğini göster"}</span></span><ChevronDown className="size-3.5 shrink-0 text-slate-400" aria-hidden="true"/></summary>
                <p className="mt-2 max-h-28 overflow-y-auto whitespace-pre-wrap break-words border-t border-slate-200 pt-2 text-xs leading-relaxed text-slate-600">{selectedTemplate.content}</p>
              </details>}
            </section>
            <section className="space-y-3" aria-label="Gönderici seçimi">
              <Label htmlFor="mail-sender" className="flex items-center gap-2 text-sm font-semibold text-slate-800"><Send className="size-[18px] text-slate-500" aria-hidden="true"/>Gönderici Hesabı <span aria-hidden="true" className="text-red-500">*</span></Label>
              <SenderSelect accounts={context.accounts} selected={accountIds} disabled={disabled} onChange={accountIds=>updateSelection({accountIds})}/>
              {!context.accounts.length?<SetupWarning actions={<SetupLink href={smtpPath}><Settings className="size-4 shrink-0" aria-hidden="true"/>E-posta (SMTP) Ayarları</SetupLink>}>Gönderimi başlatabilmek için en az bir aktif e-posta hesabı tanımlamanız gerekiyor.</SetupWarning>
              :<div className="space-y-1.5">
                {accountIds.length>1&&<ul className="flex flex-wrap gap-1.5 text-xs text-slate-600">{context.accounts.filter(a=>accountIds.includes(a.id)).map(a=><li key={a.id} className="max-w-full break-all rounded-md border bg-slate-50 px-2 py-1">{a.name} · {a.fromEmail}</li>)}</ul>}
                {context.accounts.length===1&&accountIds.length===1&&<p className="break-all text-xs text-slate-500 min-[480px]:hidden">{context.accounts.find(a=>a.id===accountIds[0])?.fromEmail}</p>}
                <p className="text-xs leading-relaxed text-slate-500">{context.accounts.length>1?"Bir veya birden fazla aktif gönderici hesabı seçebilirsiniz. Gönderimler mevcut hesap ve kategori limitlerine göre planlanır.":accountIds.length===1?"Gönderici hesabının günlük gönderim limiti uygulanır.":"Aktif hesabı seçin."}</p>
              </div>}
            </section>
            {(!context.templates.length||!context.accounts.length)&&<div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span className="flex items-start gap-2"><Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true"/>Ayarları yeni sekmede tamamlayıp bu pencereye dönün; bilgiler otomatik güncellenir.</span>
              <button type="button" onClick={()=>refreshRef.current()} disabled={disabled} className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-1.5 py-1 font-medium text-blue-700 hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50">
                <RefreshCw className={cn("size-3.5",refreshing&&"animate-spin")} aria-hidden="true"/>Bilgileri yenile
              </button>
            </div>}
            {preview&&<div ref={previewRef}><MailingRecipientPreview preview={preview}/></div>}
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">Yalnızca iletişim izni ve yasal uygunluğu doğrulanmış alıcılara gönderim yapın. Kamuya açık e-posta adresi, kendiliğinden gönderim izni değildir.</p>
          </>}
          {queued&&<div role="status" className="flex items-start gap-4 rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-900">
            <CheckCircle2 className="mt-1 size-6 shrink-0 text-emerald-600"/>
            <div><h3 className="font-semibold">Gönderim kuyruğa alındı</h3><p className="mt-1 text-sm leading-relaxed">Onaylanan alıcılar, mevcut günlük limitler ve gönderim kurallarıyla işlenecek. Pencereyi güvenle kapatabilirsiniz.</p><Link className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium underline underline-offset-4" href="/offers">Mailing geçmişi<ArrowUpRight className="size-4"/></Link></div>
          </div>}
          {run&&<>
            {context&&<CategoryCard category={context.category}/>}
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="break-words font-semibold">{run.name}</p>
              <p className="break-words text-sm text-slate-600">{run.sender||"—"}</p>
              <div role="status" className="text-sm font-medium text-slate-800">{run.status==="COMPLETED"?"Tamamlandı":run.status==="CANCELLED"?"Durduruldu":run.error?"Duraklatıldı":"Gönderim sürüyor"} · {mailingNumber(run.sent)} gönderildi / {mailingNumber(run.total)} alıcı</div>
            </div>
            {run.error&&<div role="alert" className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800"><p>{run.error}</p><p>Teslim durumu belirsizse yeniden denemeden önce gönderim geçmişini kontrol edin.</p></div>}
          </>}
        </div>

        <footer className="crm-mailing-footer shrink-0 space-y-3 border-t border-slate-200 bg-white px-4 py-3 sm:px-7 sm:py-5">
          {error&&<div role="alert" className="flex max-h-24 items-start gap-2 overflow-y-auto rounded-lg border border-red-200 bg-red-50 p-3 text-sm leading-relaxed text-red-800"><AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true"/><p className="min-w-0 break-words">{error}</p></div>}
          {run?<div className="flex flex-wrap justify-end gap-3">
            <Button asChild variant="outline" className={buttonOutline}><Link href="/offers">Mailing geçmişi</Link></Button>
            {run.status==="SENDING"&&!run.busy&&<Button variant="outline" disabled={disabled} className={buttonOutline} onClick={()=>void work("cancel",async()=>{
              const result=await request<MailingProgress>({action:"cancel",id:run.id},"/api/mailings");
              if(mounted.current)setConfiguration(current=>current?{...current,context:{...current.context,run:result}}:current);
            })}>{busy==="cancel"&&<Loader2 className="mr-2 size-4 animate-spin"/>}Kalan gönderimi durdur</Button>}
            <Button className={buttonPrimary} disabled={!!busy} onClick={onClose}>Kapat</Button>
          </div>:queued?<div className="flex justify-end"><Button className={buttonPrimary} onClick={onClose}>Kapat</Button></div>:<>
            <div id="mailing-action-help" className="flex items-start gap-2 text-xs leading-relaxed text-slate-500" role="status">
              {footerReason?<Info className="mt-0.5 size-4 shrink-0 text-slate-400" aria-hidden="true"/>:<ShieldCheck className="mt-0.5 size-4 shrink-0 text-blue-600" aria-hidden="true"/>}
              <span>{footerReason||"Onaylanan alıcılar mevcut gönderim limitlerine uygun olarak güvenli kuyruğa alınır."}</span>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:justify-end">
              <Button variant="outline" className={cn(buttonOutline,"gap-2")} aria-describedby="mailing-action-help" disabled={disabled||!!previewReason} onClick={inspect}>
                {busy==="preview"?<Loader2 className="size-[18px] animate-spin" aria-hidden="true"/>:<Eye className="size-[18px]" aria-hidden="true"/>}
                {busy==="preview"?"Alıcılar kontrol ediliyor…":preview?"Önizlemeyi Yenile":"Alıcıları Önizle"}
              </Button>
              <Button className={cn(buttonPrimary,"gap-2")} aria-describedby="mailing-action-help" disabled={disabled||!!confirmReason} onClick={confirm}>
                {busy==="confirm"?<Loader2 className="size-[18px] animate-spin" aria-hidden="true"/>:<Send className="size-[18px]" aria-hidden="true"/>}
                {busy==="confirm"?"Gönderim kuyruğa alınıyor…":"Onayla ve Gönderimi Başlat"}
              </Button>
            </div>
          </>}
        </footer>
      </DialogPrimitive.Content>
    </DialogPortal>
  </Dialog>;
}
