"use client";

import { useEffect,useMemo,useRef,useState } from "react";
import Link from "next/link";
import { AlertCircle,ArrowDownToLine,ArrowRight,Building2,Camera,CheckCircle2,ExternalLink,Globe2,Loader2,Mail,MapPin,Search,Square,Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ResponsiveSelect } from "@/components/ui/responsive-select";
import { DiscoveryLocationSelect } from "./DiscoveryLocationSelect";
import { businessForms,type BusinessFormType } from "@/lib/business-forms";
import {
  DISCOVERY_LIMIT,discoveryEligibility,discoveryRecordSources,discoverySearchSchema,discoverySourceLabel,foldDiscovery,GOOGLE_SETTINGS_PATH,mapSearchLink,OSM_CREDIT,OSM_LICENSE,OSM_TURKEY_PROVIDER_TERMS,OSM_WORLD_PROVIDER_TERMS,OVERTURE_CREDIT,OVERTURE_LICENSE,
  type DiscoveryImportOutcome,type DiscoveryRow,type DiscoverySearch,type DiscoverySourceChoice,type DiscoveryTransferFilter,type GooglePlacePreview,type LocationChoice,type WebsiteState,
} from "@/lib/discovery-data";
import type { DiscoverySearchStatus } from "@/services/discovery/search";

type Category={id:string;name:string;formType:BusinessFormType};
type LocationList={key:number;attempt:number;items:LocationChoice[];error?:string};
type Phase="idle"|"searching"|"enriching"|"done"|"stopped"|"error";
const selectClass="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-slate-50 disabled:text-slate-400";
const fieldClass="grid gap-1.5 text-sm font-medium text-slate-700 min-w-0";
const websiteLabels:Record<WebsiteState,string>={pending:"Web kontrolü bekliyor",checked:"İletişim kontrol edildi",not_allowed:"Site izni doğrulanamadı",unavailable:"Siteye erişilemedi",no_website:"Web sitesi bulunamadı",not_requested:"Web kontrolü seçilmedi"};
const outcomeLabels={new:"Yeni işletme",linked:"Kategoriye bağlandı",existing:"Zaten kayıtlı",error:"Aktarılamadı"};

async function requestJson<T>(response:Response):Promise<T>{
  let body;
  try{body=await response.json();}catch{throw new Error("Sunucudan geçerli yanıt alınamadı.");}
  if(!response.ok)throw new Error(typeof body?.error==="string"?body.error:"İstek tamamlanamadı.");
  return body as T;
}
function post<T>(body:object,signal?:AbortSignal){
  return fetch("/api/discovery",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store",signal}).then(requestJson<T>);
}
function useLocations(kind:"district"|"neighborhood",key:number|undefined){
  const [result,setResult]=useState<LocationList|null>(null);
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    if(!key)return;
    const controller=new AbortController();
    fetch(`/api/discovery?kind=${kind}&id=${key}`,{signal:controller.signal,cache:"no-store"}).then(requestJson<{locations:LocationChoice[]}>)
      .then(data=>{if(!controller.signal.aborted)setResult({key,attempt,items:data.locations});})
      .catch(()=>{if(!controller.signal.aborted)setResult({key,attempt,items:[],error:"Liste alınamadı. Bölge adını yazabilirsiniz."});});
    return()=>controller.abort();
  },[kind,key,attempt]);
  const current=result?.key===key&&result?.attempt===attempt;
  return {items:current?result.items:[],error:current?result.error:undefined,loading:!!key&&!current,retry:()=>setAttempt(value=>value+1)};
}
const locationOptions=(items:LocationChoice[])=>items.map(item=>({value:item.name,label:item.name}));
function waitForNext(signal:AbortSignal){
  return new Promise<void>(resolve=>{
    if(signal.aborted){resolve();return;}
    const finish=()=>{clearTimeout(timer);signal.removeEventListener("abort",finish);resolve();};
    const timer=setTimeout(finish,800);signal.addEventListener("abort",finish,{once:true});
  });
}
function SourceLink({href,children}:{href:string;children:React.ReactNode}){
  return href?<a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1 text-blue-700 hover:underline break-all">{children}<ExternalLink className="size-3 shrink-0"/></a>:<span className="text-slate-400">—</span>;
}

export function DiscoveryClient({categories,canExport,googleConfigured,countries,provinces}:{categories:Category[];canExport:boolean;googleConfigured:boolean;countries:{code:string;name:string}[];provinces:LocationChoice[]}){
  const [search,setSearch]=useState<DiscoverySearch>({country:"TR",province:"",district:"",neighborhood:"",query:"",limit:50});
  const [researchSite,setResearchSite]=useState(true);
  const [sourceChoice,setSourceChoice]=useState<DiscoverySourceChoice>("auto");
  const [sourceStatuses,setSourceStatuses]=useState<DiscoverySearchStatus[]>([]);
  const [rows,setRows]=useState<DiscoveryRow[]>([]);
  const [lastSearch,setLastSearch]=useState<DiscoverySearch|null>(null);
  const [phase,setPhase]=useState<Phase>("idle");
  const [scanned,setScanned]=useState(0);
  const [scanTotal,setScanTotal]=useState(0);
  const [scanError,setScanError]=useState("");
  const scan=useRef<AbortController|null>(null);
  const google=useRef<AbortController|null>(null);
  const [googleBusy,setGoogleBusy]=useState(false);
  const [googlePlace,setGooglePlace]=useState<GooglePlacePreview|null>(null);
  const [googleMessage,setGoogleMessage]=useState("");
  const [categoryId,setCategoryId]=useState("");
  const [transferFilter,setTransferFilter]=useState<DiscoveryTransferFilter>("unimported");
  const [documents,setDocuments]=useState<Record<string,string>>({});
  const [selected,setSelected]=useState<string[]>([]);
  const [outcomes,setOutcomes]=useState<Record<string,DiscoveryImportOutcome>>({});
  const [importing,setImporting]=useState(false);
  const importLock=useRef(false);
  const [importNotice,setImportNotice]=useState("");
  const [importError,setImportError]=useState("");
  const [importProgress,setImportProgress]=useState(0);
  const [exporting,setExporting]=useState(false);
  const exportLock=useRef(false);
  const running=phase==="searching"||phase==="enriching";
  const queryValid=discoverySearchSchema.safeParse(search).success;
  const provinceId=search.country==="TR"?provinces.find(p=>p.name===search.province)?.id:undefined;
  const districts=useLocations("district",provinceId);
  const districtId=districts.items.find(item=>foldDiscovery(item.name)===foldDiscovery(search.district))?.id;
  const neighborhoods=useLocations("neighborhood",districtId);
  const category=categories.find(c=>c.id===categoryId);
  const canSearch=queryValid&&!!category;
  const chosenOutcomes=useMemo(()=>Object.fromEntries(rows.flatMap(row=>{
    const outcome=outcomes[categoryId+":"+row.sourceId];return outcome?[[row.sourceId,outcome]]:[];
  })),[rows,outcomes,categoryId]);
  const eligible=useMemo(()=>category?rows.filter(row=>!row.alreadyImported&&!discoveryEligibility(row,category.formType,documents[row.sourceId])&&(!chosenOutcomes[row.sourceId]||chosenOutcomes[row.sourceId].status==="error")):[],[rows,category,documents,chosenOutcomes]);
  const picked=eligible.filter(row=>selected.includes(row.sourceId));
  const emailCount=rows.filter(row=>row.email).length,instagramCount=rows.filter(row=>row.instagramUrl).length;

  useEffect(()=>()=>{scan.current?.abort();google.current?.abort();},[]);
  function patch(next:Partial<DiscoverySearch>){setSearch(previous=>({...previous,...next}));if(next.country!==undefined&&next.country!=="TR"&&sourceChoice==="overture")setSourceChoice("auto");setGooglePlace(null);setGoogleMessage("");}
  function clearResults(){setRows([]);setSourceStatuses([]);setLastSearch(null);setPhase("idle");setScanError("");setScanned(0);setScanTotal(0);setSelected([]);setDocuments({});setOutcomes({});setImportNotice("");setImportError("");setImportProgress(0);}
  function chooseCategory(next:string){if(next===categoryId||scan.current||importLock.current||exportLock.current||google.current)return;setCategoryId(next);clearResults();}
  function chooseTransferFilter(next:DiscoveryTransferFilter){if(next===transferFilter||scan.current||importLock.current||exportLock.current||google.current)return;setTransferFilter(next);clearResults();}
  function toggle(id:string){setSelected(previous=>previous.includes(id)?previous.filter(value=>value!==id):[...previous,id]);}

  async function start(){
    if(scan.current||!canSearch||!category||importLock.current||google.current||exportLock.current)return;
    if(!navigator.onLine){setScanError("Bağlantı yok. Arama bilgileriniz ve bulunan sonuçlar korundu. Tekrar deneyin.");return;}
    const controller=new AbortController();scan.current=controller;
    const {signal}=controller, snapshot={...search},targetId=category.id,view=transferFilter;
    const matchesView=(row:DiscoveryRow)=>view==="all"||(view==="imported"?!!row.alreadyImported:!row.alreadyImported);
    setPhase("searching");setScanError("");setRows([]);setSourceStatuses([]);setScanned(0);setScanTotal(0);setLastSearch(snapshot);
    setSelected([]);setDocuments({});setOutcomes({});setImportNotice("");setImportError("");setGooglePlace(null);setGoogleMessage("");
    try{
      const found=await post<{rows:DiscoveryRow[];sources?:DiscoverySearchStatus[]}>({action:"search",search:snapshot,researchSite,source:sourceChoice,categoryId:targetId,transferFilter:view},signal);
      if(signal.aborted)return;
      const visible=found.rows.filter(matchesView);setRows(visible);setScanTotal(visible.length);
      setSourceStatuses(found.sources||[]);
      const pending=visible.filter(row=>!row.alreadyImported&&row.websiteState==="pending");
      setScanned(visible.length-pending.length);
      if(pending.length)setPhase("enriching");
      for(const row of pending){
        if(signal.aborted)break;
        const result=await post<{row:DiscoveryRow}>({action:"enrich",token:row.token,categoryId:targetId},signal);
        if(signal.aborted)break;
        setRows(previous=>previous.map(item=>item.sourceId===row.sourceId?{...item,...result.row}:item).filter(matchesView));setScanned(count=>count+1);
        await waitForNext(signal);
      }
      if(!signal.aborted)setPhase("done");
    }catch(error){
      if(!signal.aborted){setPhase("error");setScanError(error instanceof Error?error.message:"Tarama tamamlanamadı.");}
    }finally{if(scan.current===controller)scan.current=null;}
  }
  function stop(){scan.current?.abort();scan.current=null;setPhase("stopped");}

  async function checkGoogle(){
    if(!googleConfigured||!queryValid||scan.current||google.current||importLock.current)return;
    if(!navigator.onLine){setGoogleMessage("Bağlantı yok. Tekrar deneyin.");return;}
    const controller=new AbortController();google.current=controller;
    setGoogleBusy(true);setGooglePlace(null);setGoogleMessage("");
    try{
      const result=await post<{place:GooglePlacePreview|null}>({action:"google",search},controller.signal);
      if(!controller.signal.aborted){setGooglePlace(result.place);if(!result.place)setGoogleMessage("Bu aramada konum bulunamadı.");}
    }catch(error){if(!controller.signal.aborted)setGoogleMessage(error instanceof Error?error.message:"Konum kontrol edilemedi.");}
    finally{if(google.current===controller){google.current=null;setGoogleBusy(false);}}
  }

  async function importRows(items:DiscoveryRow[]){
    if(!category||!items.length||running||importLock.current||transferFilter==="imported"||items.some(row=>row.alreadyImported))return;
    if(!navigator.onLine){setImportError("Bağlantı yok. Seçiminiz korundu. Tekrar deneyin.");return;}
    if(!window.confirm(`${items.length} işletme “${category.name}” kategorisine aktarılsın mı?\n\nMevcut ortak kayıtlar korunur. Bu işlem e-posta göndermez. Herkese açık iletişim bilgileri pazarlama izni değildir.`))return;
    importLock.current=true;setImporting(true);setImportProgress(0);setImportError("");setImportNotice("");
    const totals={new:0,linked:0,existing:0,error:0};let done=0;
    try{
      for(let offset=0;offset<items.length;offset+=10){
        const batch=items.slice(offset,offset+10);
        const result=await post<{outcomes:DiscoveryImportOutcome[]}>({action:"import",categoryId:category.id,rows:batch.map(row=>({token:row.token,documentNo:documents[row.sourceId]||undefined}))});
        for(const outcome of result.outcomes)totals[outcome.status]++;
        setOutcomes(previous=>({...previous,...Object.fromEntries(result.outcomes.map(outcome=>[category.id+":"+outcome.sourceId,outcome]))}));
        const success=new Set(result.outcomes.filter(outcome=>outcome.status!=="error").map(outcome=>outcome.sourceId));
        setRows(previous=>transferFilter==="unimported"?previous.filter(row=>!success.has(row.sourceId)):previous.map(row=>success.has(row.sourceId)?{...row,alreadyImported:true}:row));
        setSelected(previous=>previous.filter(id=>!success.has(id)));done+=batch.length;setImportProgress(done);
      }
      setImportNotice(`${totals.new} yeni işletme, ${totals.linked} kategoriye bağlandı, ${totals.existing} zaten kayıtlı${totals.error?`, ${totals.error} aktarım hatası`:""}.`);
    }catch(error){setImportError((error instanceof Error?error.message:"Aktarım tamamlanamadı.")+" Tamamlanan kayıtları tekrar seçmeniz yeni kopya oluşturmaz.");}
    finally{importLock.current=false;setImporting(false);}
  }

  async function download(format:"xlsx"|"csv"){
    if(!rows.length||exportLock.current||running||!canExport)return;
    if(!navigator.onLine){setImportError("Bağlantı yok. Tekrar deneyin.");return;}
    exportLock.current=true;
    setExporting(true);setImportError("");
    try{
      const response=await fetch("/api/discovery",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"export",format,tokens:rows.map(row=>row.token)}),cache:"no-store"});
      if(!response.ok)await requestJson(response);
      const url=URL.createObjectURL(await response.blob()),link=document.createElement("a");
      link.href=url;link.download=`isletme-kesfi.${format}`;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(error){setImportError(error instanceof Error?error.message:"Dosya indirilemedi.");}
    finally{exportLock.current=false;setExporting(false);}
  }

  const disableSearch=running||googleBusy||importing||exporting;
  const phaseText=phase==="searching"?"Açık veri kaynağında işletmeler aranıyor…":phase==="enriching"?`${scanned} / ${scanTotal} işletme kontrol edildi.`:phase==="done"?"Tarama tamamlandı.":phase==="stopped"?"Tarama durduruldu. Bulunan sonuçlar korundu.":phase==="error"?(rows.length?"Tarama tamamlanamadı. Bulunan sonuçları kullanabilirsiniz.":"İşletme araması tamamlanamadı."):"Aramaya başlamak için hedef kategori, bölge ve anahtar kelime seçin.";
  const stats=[{label:"Bulunan işletme",value:rows.length,Icon:Building2},{label:"Taranan işletme",value:scanned,Icon:Search},{label:"Bulunan e-posta",value:emailCount,Icon:Mail},{label:"Instagram hesabı",value:instagramCount,Icon:Camera}];

  return <div className="mx-auto max-w-[1700px] min-w-0 p-4 space-y-4 md:p-6 xl:space-y-5 xl:p-7">
    <header className="pr-0 md:pr-28"><div className="flex items-center gap-3"><div className="rounded-xl bg-blue-50 text-blue-600 p-3"><Search className="size-6"/></div><div className="min-w-0"><div className="flex flex-wrap items-center gap-x-3 gap-y-1"><h1 className="text-2xl font-semibold tracking-tight text-slate-900">İşletme Keşfi</h1><span className="rounded-full bg-amber-100 text-amber-900 border border-amber-200 px-2.5 py-1 text-xs font-semibold">BETA</span></div><p className="text-sm leading-6 text-slate-500">İstediğiniz sektörü veya işletmeyi bulun, inceleyin ve CRM kategorisine aktarın.</p></div></div></header>
    <div role="status" className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-amber-900 sm:p-4"><AlertCircle className="size-5 shrink-0 mt-0.5"/><div className="min-w-0"><p className="text-sm font-semibold">Beta · Deneme sürümü</p><p className="mt-1 text-sm leading-6">İşletme Keşfi geliştirme aşamasındadır. Açık veri kaynaklarında eksik veya güncel olmayan bilgiler bulunabilir. Aktarmadan önce adres, telefon ve e-posta bilgilerini kontrol edin.</p></div></div>

    <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4" aria-labelledby="discovery-search-heading">
      <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 id="discovery-search-heading" className="text-base font-semibold text-slate-900">İşletme ara</h2><p className="text-sm text-slate-500 mt-1">Serbest arama yapabilirsiniz: diş hekimi, oto galeri, hastane, lojistik veya doğrudan firma adı.</p></div><span className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800">Aktarılabilir açık veri</span></div>
      <form id="discovery-search-form" onSubmit={e=>{e.preventDefault();void start();}} className="space-y-4">
        <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-3.5 grid gap-3 sm:grid-cols-2">
          <div className={fieldClass}><label htmlFor="discovery-category">Hedef kategori *</label><ResponsiveSelect id="discovery-category" label="Hedef kategori" className={selectClass} value={categoryId} disabled={disableSearch} onChange={chooseCategory} choices={[{value:"",label:"İşletme kategorisini seçin"},...categories.map(c=>({value:c.id,label:c.name}))]} />{!categories.length&&<p className="text-xs text-slate-500">Önce <Link href="/categories" className="text-blue-700 underline">bir kategori oluşturun</Link>.</p>}</div>
          <div className={fieldClass}><label htmlFor="discovery-transfer-filter">Aktarım durumu</label><ResponsiveSelect id="discovery-transfer-filter" label="Aktarım durumu" className={selectClass} value={transferFilter} disabled={disableSearch} onChange={value=>chooseTransferFilter(value as DiscoveryTransferFilter)} choices={[{value:"unimported",label:"Aktarılmamış işletmeler"},{value:"imported",label:"Daha önce aktarılmış işletmeler"},{value:"all",label:"Tüm işletmeler"}]} /></div>
          <p className="sm:col-span-2 text-xs leading-5 text-blue-900">{transferFilter==="unimported"?"Seçili kategoriye daha önce aktarılmış işletmeler gösterilmez. Yalnızca arayıp aktarmadıklarınız tekrar gelebilir.":transferFilter==="imported"?"Yalnızca seçili kategoriye daha önce aktarılmış işletmeler gösterilir.":"Seçili kategorideki aktarılmış ve henüz aktarılmamış işletmeler birlikte gösterilir."} Kategori veya aktarım durumu değişirse yeniden arayın.</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
          <DiscoveryLocationSelect label="Ülke" clearLabel="Ülke seçimini temizle" placeholder="Ülke seçin" value={search.country} options={countries.map(c=>({value:c.code,label:c.name}))} disabled={disableSearch} icon={<Globe2 className="size-4"/>} onChange={country=>patch({country,province:"",district:"",neighborhood:""})}/>
          <DiscoveryLocationSelect key={"province-"+search.country} label="İl / şehir" clearLabel="İl seçimini temizle" placeholder={search.country==="TR"?"İl seçin":"Şehir adı girin"} value={search.province} options={search.country==="TR"?locationOptions(provinces):[]} manual={search.country!=="TR"} disabled={disableSearch||!search.country} onChange={province=>patch({province,district:"",neighborhood:""})}/>
          <DiscoveryLocationSelect key={"district-"+search.country+"-"+search.province} label="İlçe" clearLabel="İlçe seçimini temizle" placeholder="İlçe seçin" options={locationOptions(districts.items)} value={search.district} loading={districts.loading} manual error={districts.error} retry={districts.retry} disabled={disableSearch||!search.province} onChange={district=>patch({district,neighborhood:""})}/>
          <DiscoveryLocationSelect key={"neighborhood-"+search.country+"-"+search.province+"-"+search.district} label="Mahalle" clearLabel="Mahalle seçimini temizle" placeholder="Tüm ilçede ara" options={locationOptions(neighborhoods.items)} value={search.neighborhood} loading={neighborhoods.loading} manual optional error={neighborhoods.error} retry={neighborhoods.retry} disabled={disableSearch||!search.district} onChange={neighborhood=>patch({neighborhood})}/>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_190px] gap-3 items-end">
          <label className={fieldClass}>Sektör veya işletme adı<div className="relative"><Search className="absolute size-4 text-slate-400 left-3 top-3.5"/><Input aria-label="Sektör veya işletme adı" className="pl-9 h-11" required minLength={2} maxLength={120} disabled={disableSearch} value={search.query} onChange={e=>patch({query:e.target.value})} placeholder="Örn. seyahat acentesi, hastane, oto galeri"/></div></label>
          <label className={fieldClass}>Maksimum işletme<Input aria-label="Maksimum işletme" className="h-11" type="number" required min={1} max={DISCOVERY_LIMIT} step={1} value={search.limit||""} disabled={disableSearch} onChange={e=>patch({limit:e.target.valueAsNumber||0})}/></label>
        </div>
        <div className="grid gap-2 sm:grid-cols-[minmax(0,360px)_1fr] sm:items-end">
          <div className={fieldClass}><label htmlFor="discovery-source-choice">Veri kaynağı</label><ResponsiveSelect id="discovery-source-choice" label="Veri kaynağı" className={selectClass} value={sourceChoice} onChange={value=>setSourceChoice(value as DiscoverySourceChoice)} disabled={disableSearch} choices={[{value:"auto",label:"Otomatik (Overture + OpenStreetMap)"},{value:"overture",label:"Overture Maps (Beta)",disabled:search.country!=="TR"},{value:"osm",label:"OpenStreetMap"}]} /></div>
          <p className="text-xs text-slate-500 leading-5">{search.country!=="TR"?"Overture Beta şimdilik Türkiye'de kullanılabilir.":search.neighborhood?"Overture yalnızca seçili mahalle adı adresinde açıkça belirtilen kayıtları getirir.":"Türkiye'de otomatik arama iki açık veri kaynağını karşılaştırır; daha dolu sonuçlar önce gelir."}</p>
        </div>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <label className="flex items-start gap-2.5 text-sm text-slate-700"><input type="checkbox" className="size-4 mt-0.5 accent-blue-600 shrink-0" checked={researchSite} disabled={disableSearch} onChange={e=>setResearchSite(e.target.checked)}/><span>İzinli web sitelerinden iletişimi araştır<span className="block text-xs font-normal leading-5 text-slate-500">Ana sayfa, iletişim ve footer. Yalnızca açık kurumsal bilgiler; Instagram’a otomatik istek gönderilmez.</span></span></label>
          <div className="hidden xl:flex flex-wrap gap-2 shrink-0"><Button type="submit" disabled={!canSearch||disableSearch} className="bg-blue-600 hover:bg-blue-700">{running?<Loader2 className="size-4 animate-spin"/>:<Search className="size-4"/>} Taramayı başlat</Button><Button type="button" variant="outline" disabled={!running} onClick={stop}><Square className="size-3.5"/> Durdur</Button></div>
        </div>
      </form>
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex flex-col xl:flex-row xl:items-center justify-between gap-2.5 text-xs leading-5 text-slate-600"><p className="min-w-0 break-words">Kaynaklar: <a href={OVERTURE_LICENSE} target="_blank" rel="noopener noreferrer" className="font-medium text-blue-700 hover:underline">{OVERTURE_CREDIT}</a> (Places veri lisansları) · <a href={OSM_LICENSE} target="_blank" rel="noopener noreferrer" className="font-medium text-blue-700 hover:underline">{OSM_CREDIT}</a> (ODbL) · <a href={search.country==="TR"?OSM_TURKEY_PROVIDER_TERMS:OSM_WORLD_PROVIDER_TERMS} target="_blank" rel="noopener noreferrer" className="text-blue-700 hover:underline">Overpass kullanım koşulları</a>. Tek aramada en fazla {DISCOVERY_LIMIT} kayıt alınır. Aramalarda kişisel veya gizli bilgi kullanmayın.</p><span className="shrink-0">Kamuya açık bilgi, gönderim izni değildir.</span></div>
    </section>

    <section className="rounded-xl border border-slate-200 bg-white px-4 py-3 sm:px-5 space-y-3" aria-label="Google Places konum kontrolü">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"><div className="flex gap-3 items-start"><div className="p-2 rounded-lg bg-slate-100 shrink-0"><MapPin className="size-5 text-slate-600"/></div><div><h2 className="font-semibold text-sm text-slate-900">Google Places · Tek konum kontrolü</h2><p className="text-xs mt-1 leading-5 text-slate-500">Belirli bir işletme adını canlı doğrulayın. Google sonuçları CRM&apos;e kaydedilmez, taranmaz ve dışa aktarılmaz.</p></div></div>
        <div className="shrink-0 flex items-center gap-2">{googleConfigured?<Button type="button" variant="outline" disabled={disableSearch||!queryValid} onClick={()=>void checkGoogle()}>{googleBusy?<Loader2 className="size-4 animate-spin"/>:<MapPin className="size-4"/>} Konumu kontrol et</Button>:<Button variant="outline" asChild><Link href={GOOGLE_SETTINGS_PATH}>API anahtarını tanımla <ArrowRight className="size-4"/></Link></Button>}</div>
      </div>
      {googleMessage&&<p role="status" className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">{googleMessage}</p>}
      {googlePlace&&<div className="rounded-lg border border-slate-200 p-3 space-y-2"><p className="font-semibold text-slate-900 text-sm break-words">{googlePlace.name||"Konum sonucu"}</p><p className="text-sm text-slate-600 break-words">{googlePlace.address||"Adres bulunamadı."}</p>{googlePlace.mapsUrl&&<SourceLink href={googlePlace.mapsUrl}>Konumu Google Haritalar&apos;da aç</SourceLink>}<div className="flex flex-wrap gap-2 text-xs text-slate-500"><span translate="no" className="font-normal whitespace-nowrap text-[#5e5e5e] text-[14px]">Google Maps</span>{googlePlace.attributions.map((a,i)=><span key={i}>{a.url?<SourceLink href={a.url}>{a.name}</SourceLink>:a.name}</span>)}</div></div>}
    </section>

    <div className="grid min-w-0 grid-cols-2 xl:grid-cols-4 gap-3" aria-label="Tarama istatistikleri">
      {stats.map(({label,value,Icon})=><div key={label} className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-4 flex items-start justify-between gap-2"><div className="min-w-0"><p className="break-words text-xs text-slate-500 font-medium">{label}</p><p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{value.toLocaleString("tr-TR")}</p></div><span className="shrink-0 rounded-lg p-1.5 sm:p-2 bg-slate-50 text-slate-500"><Icon className="size-4"/></span></div>)}
    </div>

    <section className="min-w-0 rounded-xl border border-slate-200 bg-white overflow-hidden" aria-label="Bulunan işletmeler">
      <div className="p-4 sm:p-5 space-y-4 border-b border-slate-100">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold text-slate-900">Bulunan işletmeler <span className="ml-1 text-sm font-normal text-slate-500">({rows.length})</span></h2><p role="status" className="mt-1 flex items-center gap-2 text-sm text-slate-500">{running&&<Loader2 className="size-4 animate-spin text-blue-600"/>}{phaseText}</p>{lastSearch&&<p className="text-xs text-slate-500 mt-1 break-words">{[lastSearch.query,lastSearch.neighborhood,lastSearch.district,lastSearch.province].filter(Boolean).join(" · ")}</p>}</div>{canExport&&<div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" disabled={!rows.length||running||exporting||importing} onClick={()=>void download("xlsx")}><ArrowDownToLine className="size-4"/> Excel</Button><Button variant="outline" size="sm" disabled={!rows.length||running||exporting||importing} onClick={()=>void download("csv")}><ArrowDownToLine className="size-4"/> CSV</Button></div>}</div>
        {running&&scanTotal>0&&<div className="h-1.5 bg-slate-100 rounded-full overflow-hidden" role="progressbar" aria-label="Tarama ilerlemesi" aria-valuenow={scanned} aria-valuemax={scanTotal}><div className="h-full bg-blue-600 rounded-full transition-all" style={{width:`${scanned/scanTotal*100}%`}}/></div>}
        {scanError&&<p role="alert" className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"><AlertCircle className="size-4 mt-0.5 shrink-0"/>{scanError}</p>}
        {sourceStatuses.length>0&&<div className="flex flex-wrap gap-2" aria-label="Veri kaynaklarının durumu">{sourceStatuses.map(status=><div key={status.provider} className={"rounded-lg border px-3 py-2 text-xs "+(status.status==="ok"?"bg-emerald-50 text-emerald-900 border-emerald-200":"bg-amber-50 text-amber-900 border-amber-200")}><p className="font-semibold">{status.provider==="overture"?"Overture Maps":"OpenStreetMap"} · {status.status==="ok"?`${status.count} aday`:status.status==="skipped"?"Uygulanmadı":"Yanıt alınamadı"}</p>{status.message&&<p className="mt-1 leading-5">{status.message}</p>}</div>)}<p className="w-full text-xs text-slate-500">Ortak kayıtlar birleştirilir; aday toplamı liste sayısından farklı olabilir.</p></div>}
        <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 sm:p-4 space-y-3">
          <div className="flex flex-col xl:flex-row xl:items-end gap-3"><div className="flex-1 min-w-0"><p className="text-xs text-slate-500">Hedef kategori</p><p className="font-semibold text-sm text-slate-900 break-words">{category?.name||"Arama formundan kategori seçin"}</p><p className="mt-1 text-xs text-slate-500">{transferFilter==="unimported"?"Aktarılmamış işletmeler":transferFilter==="imported"?"Daha önce aktarılmış işletmeler":"Tüm işletmeler"}</p></div>
          <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={!category||!eligible.length||running||importing||exporting} onClick={()=>setSelected(eligible.map(row=>row.sourceId))}>Tüm uygunları seç ({eligible.length})</Button><Button className="bg-blue-600 hover:bg-blue-700" disabled={!picked.length||running||importing||exporting} onClick={()=>void importRows(picked)}>{importing?<Loader2 className="size-4 animate-spin"/>:<Upload className="size-4"/>} Seçilenleri aktar ({picked.length})</Button></div></div>
          {!category?<p className="text-xs text-slate-500">Aramadan önce üst bölümde hedef kategori seçin.</p>:transferFilter==="imported"?<p className="text-xs text-slate-500">Bu işletmeler seçili kategoride zaten kayıtlıdır. Farklı kategoriye aktarmak için arama formunda hedef kategoriyi değiştirin.</p>:<p className="text-xs text-slate-500">{businessForms[category.formType].label} · {category.formType==="TRAVEL_AGENCY"?"Belge numarası, telefon ve e-posta gerekli. Eksik bilgiler uydurulmaz.":"Telefon veya e-posta bulunan işletmeler aktarılabilir. Mevcut kayıtlar yinelenmez."}</p>}
          {importing&&<p role="status" className="text-sm text-blue-700">Aktarılıyor… {importProgress} kayıt işlendi.</p>}
          {importNotice&&<div role="status" className="flex flex-wrap gap-2 items-center text-sm text-emerald-800"><CheckCircle2 className="size-4"/>{importNotice}<Link className="text-blue-700 hover:underline" href={`/agents?categoryId=${encodeURIComponent(categoryId)}`}>Kategoriyi aç →</Link></div>}
          {importNotice&&transferFilter==="unimported"&&<p className="text-xs text-slate-500">Başarıyla aktarılanlar listeden çıkarıldı. Yeni işletmeler için yeniden tarayabilirsiniz.</p>}
          {importError&&<p role="alert" className="text-sm text-red-700">{importError}</p>}
        </div>
      </div>
      {!rows.length?<div className="min-h-52 flex flex-col items-center justify-center gap-2 px-6 py-10 text-center"><div className="rounded-full bg-slate-100 p-3 text-slate-400"><Search className="size-6"/></div><h3 className="font-semibold text-sm text-slate-700">{phase==="done"?"Bu görünümde uygun işletme kalmadı":"Henüz işletme sonucu yok"}</h3><p className="text-xs max-w-md text-slate-500 leading-5">{running?"İlk sorgu tamamlanınca işletmeler burada görünecek.":"Arama terimini, bölgeyi veya aktarım durumu filtresini değiştirerek yeniden deneyebilirsiniz."}</p></div>:<div className="crm-discovery-results overflow-x-auto" tabIndex={0} aria-label="İşletme sonuçları"><table className="w-full min-w-[1330px] text-sm text-left">
        <thead className="text-xs text-slate-600 bg-slate-50 border-b"><tr><th className="p-3 w-10"><input type="checkbox" aria-label="Tüm uygun işletmeleri seç" className="size-4 accent-blue-600" checked={eligible.length>0&&eligible.every(row=>selected.includes(row.sourceId))} disabled={!eligible.length||running||importing} onChange={e=>setSelected(e.target.checked?eligible.map(row=>row.sourceId):[])}/></th><th className="p-3 font-semibold min-w-44">İşletme</th><th className="p-3 font-semibold min-w-48">Konum / adres</th><th className="p-3 font-semibold min-w-32">Telefon</th><th className="p-3 font-semibold min-w-40">E-posta</th><th className="p-3 font-semibold min-w-36">Web sitesi</th><th className="p-3 font-semibold min-w-32">Instagram</th><th className="p-3 font-semibold min-w-32">Kaynak</th>{category?.formType==="TRAVEL_AGENCY"&&<th className="p-3 font-semibold min-w-36">TÜRSAB / belge no</th>}<th className="p-3 font-semibold min-w-44">Aktarım</th></tr></thead>
        <tbody className="divide-y divide-slate-100">{rows.map(row=>{
          const outcome=chosenOutcomes[row.sourceId];const issue=category?discoveryEligibility(row,category.formType,documents[row.sourceId]):"Kategori seçin.";
          const ready=!!category&&!row.alreadyImported&&!issue&&(!outcome||outcome.status==="error");
          return <tr key={row.sourceId} data-already-imported={!!row.alreadyImported} data-selected={ready&&selected.includes(row.sourceId)} className="align-top hover:bg-slate-50/70"><td data-field="selection" className="p-3"><label className="crm-discovery-check inline-flex items-center justify-center"><input aria-label={row.companyName+" seç"} type="checkbox" className="size-4 accent-blue-600" disabled={!ready||running||importing||exporting} checked={ready&&selected.includes(row.sourceId)} onChange={()=>toggle(row.sourceId)}/></label></td>
            <td data-field="business" className="p-3"><p className="font-medium text-slate-900 break-words max-w-64">{row.companyName}</p>{row.sector&&<p className="text-xs text-slate-500 mt-1">{row.sector}</p>}<p className="text-xs mt-1 text-slate-500">{row.websiteState==="pending"&&running?<span className="inline-flex gap-1 items-center"><Loader2 className="size-3 animate-spin"/>{websiteLabels.pending}</span>:row.websiteState==="pending"?"Web kontrolü tamamlanmadı":websiteLabels[row.websiteState]}</p></td>
            <td data-field="location" data-label="Konum / adres" className="p-3 text-slate-700 max-w-64"><p className="font-medium text-xs">{[row.province,row.district,row.neighborhood].filter(Boolean).join(" / ")}</p><p className="mt-1 text-xs leading-5 break-words">{row.address||"—"}</p></td>
            <td data-field="phone" data-label="Telefon" className="p-3 whitespace-nowrap text-slate-700">{row.phone||<span className="text-slate-400">—</span>}{row.phoneSource&&<div className="text-xs mt-1"><SourceLink href={row.phoneSource}>Kaynak</SourceLink></div>}</td>
            <td data-field="email" data-label="E-posta" className="p-3 break-all max-w-64 text-slate-700">{row.email||<span className="text-slate-400">—</span>}{row.emailSource&&<div className="text-xs mt-1"><SourceLink href={row.emailSource}>Kaynak</SourceLink></div>}</td>
            <td data-field="website" data-label="Web sitesi" className="p-3 text-xs max-w-48"><SourceLink href={row.website}>{row.website.replace(/^https?:\/\//,"").replace(/\/$/,"")}</SourceLink></td>
            <td data-field="instagram" data-label="Instagram" className="p-3 text-xs max-w-40"><SourceLink href={row.instagramUrl}>{row.instagramUsername?"@"+row.instagramUsername:""}</SourceLink>{row.instagramSource&&<div className="mt-1"><SourceLink href={row.instagramSource}>Kaynak</SourceLink></div>}</td>
            <td data-field="source" data-label="Kaynak" className="p-3 text-xs space-y-2">{discoveryRecordSources(row).map(ref=><div key={ref.sourceId}><SourceLink href={ref.sourceUrl}>{ref.provider==="overture"?"Overture verisi":discoverySourceLabel(ref)}</SourceLink></div>)}<div><SourceLink href={mapSearchLink(row)}>Haritalarda ara</SourceLink></div></td>
            {category?.formType==="TRAVEL_AGENCY"&&<td data-field="document" data-label="TÜRSAB / belge no" className="p-3"><Input aria-label={row.companyName+" belge numarası"} placeholder="Belge no" maxLength={120} className="w-32 h-8" disabled={importing||!!row.alreadyImported||!!outcome&&outcome.status!=="error"} value={documents[row.sourceId]||""} onChange={e=>setDocuments(previous=>({...previous,[row.sourceId]:e.target.value}))}/></td>}
            <td data-field="import" data-label="Aktarım" className="p-3">{row.alreadyImported&&!outcome&&<span className="inline-flex max-w-full items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-800"><CheckCircle2 className="size-3.5 shrink-0"/>Daha önce aktarılmış</span>}{outcome&&<div className={"text-xs font-medium mb-1 "+(outcome.status==="error"?"text-red-700":"text-emerald-700")}>{outcomeLabels[outcome.status]}</div>}{outcome&&<p className="text-xs leading-5 text-slate-500 max-w-48 break-words">{outcome.message}</p>}{!row.alreadyImported&&(!outcome||outcome.status==="error")&&<><Button variant="outline" size="sm" disabled={!ready||running||importing||exporting} onClick={()=>void importRows([row])}><Upload className="size-3.5"/> Aktar</Button>{issue&&<p className="text-xs leading-5 text-slate-500 mt-1 max-w-48">{issue}</p>}</>}</td>
          </tr>;
        })}</tbody>
      </table></div>}
      {rows.length>0&&<footer className="px-4 py-3 text-xs text-slate-500 border-t flex items-center gap-2"><Globe2 className="size-4 shrink-0"/><span>Bağımsız açık veri: <a className="text-blue-700 hover:underline" href={OVERTURE_LICENSE} target="_blank" rel="noopener noreferrer">{OVERTURE_CREDIT}</a> · <a className="text-blue-700 hover:underline" href={OSM_LICENSE} target="_blank" rel="noopener noreferrer">{OSM_CREDIT} · ODbL</a>. Haritalarda ara bağlantıları, doğrulanmış Google Places kayıtları değildir.</span></footer>}
    </section>
    <div className="crm-page-actions flex gap-2 xl:hidden" aria-label="Tarama kontrolleri">
      <Button form="discovery-search-form" type="submit" disabled={!canSearch||disableSearch} className="flex-[1.7] min-w-0 whitespace-normal h-auto bg-blue-600 hover:bg-blue-700">{running?<Loader2 className="size-4 animate-spin"/>:<Search className="size-4"/>} Taramayı başlat</Button>
      <Button type="button" variant="outline" disabled={!running} onClick={stop} className="flex-1 min-w-0 gap-1.5"><Square className="size-3.5"/> Durdur</Button>
    </div>
  </div>;
}
