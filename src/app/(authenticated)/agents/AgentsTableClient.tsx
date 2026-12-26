"use client";
import { useEffect,useRef,useState,useTransition } from "react";
import { useRouter,useSearchParams } from "next/navigation";
import Link from "next/link";
import { Bookmark,Check,ChevronDown,Columns3,Download,FileSpreadsheet,Filter,Mail,Plus,Search,Trash2,Unlink,Upload,UserRoundPlus,X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenu,DropdownMenuContent,DropdownMenuItem,DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ActionMenu } from "@/components/ui/action-menu";
import { MailingComposer } from "@/components/mailings/MailingComposer";
import { AgencyTable } from "@/components/agencies/AgencyTable";
import { AgencyFilterDialog,ColumnDialog,SavedViewsDialog,activeFilter,filterLabels,filterValueLabel } from "@/components/agencies/AgencyFilters";
import { BulkDialog,ExportDialog,ImportDialog,NewBusinessDialog,TemplateDialog } from "@/components/agencies/AgencyDialogs";
import { AgencyDetailPanel } from "@/components/agencies/AgencyDetailPanel";
import { agencyFilterKeys,agencyViews,selectionFingerprint,type AgencySelection } from "@/lib/agency-list-params";
import type { AgencyPreferences } from "@/lib/agency-workspace-preferences";
import type { AgencyListRow } from "@/services/agency-list";
import { bulkLabels,focusClass,fmt,workspaceRequest,type WorkspaceProps,type BulkKind,type SelectionTarget } from "@/components/agencies/workspace-types";
import { cn } from "@/lib/utils";

const viewLabels={general:"Genel",mailing:"Mailing",sales:"Satış ve arama"};
type SelectionState={scope:string;mode:"ids"|"filtered";members:Set<string>};
type DialogState={type:"filters"|"columns"|"views"|"new"|"import"|"template"}|
  {type:"export";preferSelected:boolean;target:SelectionTarget|null}|
  {type:"bulk";kind:BulkKind;target:SelectionTarget};

export function AgentsTableClient({list,categories,filters,options,users,permissions,initialPreferences,importLimit}:WorkspaceProps){
  const router=useRouter();
  const currentParams=useSearchParams();
  const [pending,startTransition]=useTransition();
  const [preferences,setPreferences]=useState(initialPreferences);
  const [search,setSearch]=useState(filters.search);
  const [dialog,setDialog]=useState<DialogState|null>(null);
  const [panel,setPanel]=useState<{row:AgencyListRow;opener?:HTMLElement}|null>(null);
  const [mailing,setMailing]=useState<{categoryId:string;selection:AgencySelection}|null>(null);
  const [notice,setNotice]=useState("");
  const [networkError,setNetworkError]=useState("");
  const [selection,setSelection]=useState<SelectionState>({scope:"",mode:"ids",members:new Set()});
  const queryRef=useRef(currentParams.toString());
  const failedNavigation=useRef<{params:URLSearchParams;replace:boolean}|null>(null);
  useEffect(()=>{queryRef.current=currentParams.toString();},[currentParams]);
  const searchTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const wantedSearch=useRef<string|null>(null);
  const importTarget=useRef("");
  const scrollTop=useRef<number|null>(null);
  const tableContainer=useRef<HTMLDivElement>(null);
  const activeCategoryRef=useRef<HTMLButtonElement>(null);
  const categoryId=filters.categoryId;
  useEffect(()=>{
    const button=activeCategoryRef.current,nav=button?.parentElement;
    if(button&&nav){
      const rect=button.getBoundingClientRect(),viewport=nav.getBoundingClientRect();
      if(rect.right>viewport.right)nav.scrollLeft+=rect.right-viewport.right+8;
      if(rect.left<viewport.left)nav.scrollLeft-=viewport.left-rect.left+8;
    }
    if(window.matchMedia("(max-width: 1279px)").matches)tableContainer.current?.closest(".crm-main")?.scrollTo({top:0});
  },[categoryId]);
  const category=categories.find(c=>c.id===categoryId);
  const categoryName=category?.name||"Kategori";
  const queryParams=new URLSearchParams(currentParams.toString());queryParams.set("categoryId",categoryId);
  const query=queryParams.toString();
  const scope=selectionFingerprint(queryParams);
  const validSelection=selection.scope===scope?selection:{scope,mode:"ids" as const,members:new Set<string>()};
  const selectionCount=validSelection.mode==="filtered"?Math.max(0,list.total-validSelection.members.size):validSelection.members.size;
  const target:SelectionTarget|null=selectionCount>0?{
    count:selectionCount,selection:validSelection.mode==="filtered"?{mode:"filtered",excluded:[...validSelection.members],query:scope}:{mode:"ids",ids:[...validSelection.members],query:scope},
  }:null;
  const active=agencyFilterKeys.filter(key=>activeFilter(key,filters[key]));
  const hasFilters=!!filters.search||active.length>0;
  const demoFilter=filters.mailInteraction==="demo_clicked"||filters.mailInteraction==="demo_no_click";
  const columns=preferences.columns[filters.view].filter(key=>key!=="categories");
  // Make the call list useful even for users with previously saved columns.
  if(demoFilter){
    if(!columns.includes("demoClicked"))columns.push("demoClicked");
    if(!columns.includes("phone")&&!columns.includes("contact"))columns.splice(1,0,"phone");
  }
  function clearSelection(){setSelection({scope:"",mode:"ids",members:new Set()});}
  useEffect(()=>{
    if(wantedSearch.current===null||filters.search===wantedSearch.current.trim()){wantedSearch.current=null;setSearch(filters.search);}
  },[filters.search]);
  useEffect(()=>{
    const pop=()=>{if(searchTimer.current)clearTimeout(searchTimer.current);wantedSearch.current=null;setSearch(new URLSearchParams(location.search).get("search")||"");clearSelection();};
    window.addEventListener("popstate",pop);return()=>{if(searchTimer.current)clearTimeout(searchTimer.current);window.removeEventListener("popstate",pop);};
  },[]);
  // The ID set belongs to a single category+filter fingerprint. Changing
  // pages or ordering does not discard it, but changing the result scope does.
  function cancelSearch(){if(searchTimer.current){clearTimeout(searchTimer.current);searchTimer.current=null;}wantedSearch.current=null;}
  function navigate(params:URLSearchParams,replace=false){
    if(!navigator.onLine){
      failedNavigation.current={params:new URLSearchParams(params),replace};
      setNetworkError("Bağlantı yok. Seçimleriniz ve aramanız korundu. Tekrar deneyin.");
      return;
    }
    failedNavigation.current=null;setNetworkError("");
    cancelSearch();
    if(!params.has("categoryId"))params.set("categoryId",categoryId);
    if(selectionFingerprint(params)!==scope)clearSelection();
    if(selectionFingerprint(params)!==scope || (params.get("page")||"1")!==String(filters.page)) scrollTop.current=0;
    const term=params.get("search")||"";
    wantedSearch.current=term!==filters.search?term:null;
    setSearch(term);
    setNotice("");
    startTransition(()=>{const url="/agents?"+params.toString();if(replace)router.replace(url,{scroll:false});else router.push(url,{scroll:false});});
  }
  function patch(values:Record<string,string|number|undefined>,resetPage=true,replace=false){
    const params=new URLSearchParams(queryRef.current);params.set("categoryId",categoryId);
    if(wantedSearch.current!==null&&values.search===undefined){const term=wantedSearch.current.trim();if(term)params.set("search",term);else params.delete("search");}
    for(const [key,value] of Object.entries(values)){if(value===undefined||value==="")params.delete(key);else params.set(key,String(value));}
    if(resetPage)params.delete("page");
    navigate(params,replace);
  }
  function chooseCategory(id:string){
    if(id===categoryId)return;
    setDialog(null);setPanel(null);setMailing(null);clearSelection();
    navigate(new URLSearchParams({categoryId:id,view:filters.view,pageSize:String(filters.take)}));
  }
  function clearFilters(){patch({search:"",...Object.fromEntries(agencyFilterKeys.map(key=>[key,""]))});}
  function onSearch(value:string){
    setSearch(value);wantedSearch.current=value;
    if(searchTimer.current)clearTimeout(searchTimer.current);
    searchTimer.current=setTimeout(()=>{const term=value.trim();if(term===filters.search){wantedSearch.current=null;return;}patch({search:term},true,true);},350);
  }
  function isSelected(id:string){return validSelection.mode==="filtered"?!validSelection.members.has(id):validSelection.members.has(id);}
  function toggle(ids:string[],on:boolean){
    setSelection(previous=>{const current=previous.scope===scope?previous:{scope,mode:"ids" as const,members:new Set<string>()},members=new Set(current.members);
      for(const id of ids){if(current.mode==="filtered"?on:!on)members.delete(id);else members.add(id);}return {...current,members};});
  }
  function single(row:AgencyListRow):SelectionTarget{return {count:1,selection:{mode:"ids",ids:[row.id],query:scope}};}
  function mutateList(){
    clearSelection();
    const scroller=listScroller();
    if(scroller)scrollTop.current=scroller.scrollTop;
    startTransition(()=>router.refresh());
  }
  function listScroller(){
    return window.matchMedia("(max-width: 1279px)").matches?tableContainer.current?.closest(".crm-main"):tableContainer.current?.querySelector('[data-testid="agency-table-scroll"]');
  }
  useEffect(()=>{
    if(!pending&&scrollTop.current!==null){const element=window.matchMedia("(max-width: 1279px)").matches?tableContainer.current?.closest(".crm-main"):tableContainer.current?.querySelector('[data-testid="agency-table-scroll"]');if(element)element.scrollTop=scrollTop.current;scrollTop.current=null;}
  },[pending,list.data]);
  async function savePreferences(next:AgencyPreferences){const saved=await workspaceRequest<AgencyPreferences>({action:"preferences",preferences:next});setPreferences(saved);}
  function closeImport(){
    setDialog(null);
    if(importTarget.current&&importTarget.current!==categoryId)chooseCategory(importTarget.current);
    importTarget.current="";
  }
  const canSelect=permissions.canEdit||permissions.canExport||permissions.canDelete||permissions.canMail;
  return <div className="crm-agency-page min-w-0 flex flex-col gap-3 px-3 py-4 sm:px-5 xl:px-6 xl:py-5 text-slate-900 xl:h-full xl:overflow-hidden">
    <header className="crm-agency-header flex shrink-0 flex-wrap items-center justify-between gap-3">
      <div className="flex items-baseline flex-wrap gap-x-3 gap-y-1"><h1 className="text-xl xl:text-2xl tracking-tight font-semibold">İşletmeler</h1><span className="text-sm text-slate-500 tabular-nums" aria-live="polite" data-testid="record-count">{fmt(list.total)} kayıt</span></div>
      <div className="crm-agency-primary-actions crm-page-actions flex gap-2">
        {(permissions.canImport||permissions.canExport)&&<ActionMenu title="Excel işlemleri"
          trigger={<Button variant="outline" size="sm" disabled={pending}><FileSpreadsheet className="size-4 mr-2"/>Excel işlemleri<ChevronDown className="size-3.5 ml-2"/></Button>}
          items={[
            ...(permissions.canImport?[{label:"İçe aktar",icon:<Upload className="size-4 shrink-0"/>,disabled:!categories.length,onSelect:()=>{importTarget.current="";setDialog({type:"import"});}}]:[]),
            ...(permissions.canExport?[{label:"Dışa aktar",icon:<Download className="size-4 shrink-0"/>,onSelect:()=>setDialog({type:"export",preferSelected:false,target})}]:[]),
            ...(permissions.canImport?[{label:"Şablon indir",icon:<FileSpreadsheet className="size-4 shrink-0"/>,separator:true,disabled:!categories.length,onSelect:()=>setDialog({type:"template"})}]:[]),
          ]}/>}
        {permissions.canEdit&&<Button className="bg-blue-600 hover:bg-blue-700 text-white" size="sm" disabled={!categories.length||pending} onClick={()=>setDialog({type:"new"})}><Plus className="size-4 mr-1.5"/>Yeni işletme</Button>}
      </div>
    </header>
    <nav aria-label="İşletme kategorileri" className="hidden xl:flex shrink-0 items-center overflow-x-auto border-b border-slate-200 gap-1">
      {categories.map(category=><button key={category.id} type="button" ref={categoryId===category.id?activeCategoryRef:undefined} aria-current={categoryId===category.id?"page":undefined} title={category.name}
        onClick={()=>chooseCategory(category.id)} className={cn("max-w-[290px] shrink-0 truncate px-3.5 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap rounded-t",categoryId===category.id?"border-blue-600 text-blue-700 bg-blue-50/60":"border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900",focusClass)}>{category.name}</button>)}
    </nav>
    {categories.length>0&&<div className="xl:hidden">
      <ActionMenu title="İşletme kategorisi" trigger={<Button variant="outline" aria-label="İşletme kategorisi seç" disabled={pending} className="w-full justify-between min-h-11 h-auto py-3 gap-2 text-left bg-white">
          <span className="min-w-0 break-words font-medium">{categoryName}</span><ChevronDown className="size-4 shrink-0"/>
        </Button>} items={categories.map(category=>({label:category.name,selected:categoryId===category.id,onSelect:()=>chooseCategory(category.id)}))}/>
    </div>}
    {!categories.length&&<p className="text-sm text-slate-600">Henüz erişebildiğiniz kategori yok. {permissions.canEdit&&<Link className="text-blue-700 underline" href="/categories">Kategorilere git</Link>}</p>}
    <div className="flex min-w-0 shrink-0 flex-wrap items-center gap-2.5">
      <div className="flex w-full xl:w-auto flex-wrap gap-1 rounded-lg border border-slate-200 bg-white p-1 xl:p-0.5" aria-label="Çalışma görünümü">
        {agencyViews.map(view=><button key={view} type="button" aria-pressed={view===filters.view} onClick={()=>patch({view},false)}
          className={cn("flex-1 xl:flex-none rounded-md px-2 xl:px-3 py-1.5 text-[13px] font-medium",view===filters.view?"bg-blue-50 text-blue-700":"text-slate-600 hover:bg-slate-50",focusClass)}>{viewLabels[view]}</button>)}
      </div>
      <div className="relative flex-1 basis-full xl:basis-auto min-w-[min(100%,260px)] xl:max-w-[600px]">
        <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-slate-400"/>
        <Input className="h-11 xl:h-9 pl-9 pr-12 xl:pr-9 bg-white border-slate-200 text-[13px]" aria-label="İşletme ara" placeholder="İşletme, belge no, yetkili, e-posta veya telefon ara…" value={search} onChange={e=>onSearch(e.target.value)} maxLength={300}/>
        {search&&<button title="Aramayı temizle" aria-label="Aramayı temizle" className={cn("absolute right-0 xl:right-2 top-1/2 -translate-y-1/2 grid place-items-center rounded-md p-1 text-slate-500 hover:bg-slate-100",focusClass)} onClick={()=>{setSearch("");cancelSearch();patch({search:""},true,true);}}><X className="size-4"/></button>}
      </div>
      <div className="grid w-full grid-cols-2 xl:flex xl:w-auto flex-wrap items-center gap-2">
        <Button variant={filters.mailInteraction==="demo_clicked"?"default":"outline"} size="sm" className="col-span-2" disabled={pending} aria-pressed={filters.mailInteraction==="demo_clicked"}
          onClick={()=>filters.mailInteraction==="demo_clicked"?patch({mailInteraction:""}):patch({view:"mailing",mailInteraction:"demo_clicked",sortBy:"demoClickDate",sortOrder:"desc"})}>Demo linkine tıklayanlar</Button>
        <Button variant="outline" size="sm" onClick={()=>setDialog({type:"filters"})} disabled={pending}><Filter className="size-4 mr-1.5"/>Filtreler{active.length>0&&<span className="ml-1.5 rounded-full px-1.5 text-xs bg-blue-100 text-blue-800">{active.length}</span>}</Button>
        <Button variant="outline" size="sm" onClick={()=>setDialog({type:"columns"})} disabled={pending}><Columns3 className="size-4 mr-1.5"/>Sütunlar</Button>
        <Button variant="outline" size="sm" className="col-span-2" onClick={()=>setDialog({type:"views"})} disabled={pending}><Bookmark className="size-4 mr-1.5"/>Kaydedilmiş görünümler</Button>
      </div>
    </div>
    {demoFilter&&<p className="shrink-0 text-xs text-slate-500">Seçili kategorinin tüm gönderim geçmişi incelenir. Tıklamalar, e-posta güvenlik taramalarından da kaynaklanabilir; demo talebi olarak kabul edilmez.</p>}
    {networkError&&<div role="alert" className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-900 flex flex-wrap items-center gap-2"><span className="min-w-0 flex-1">{networkError}</span><Button variant="outline" disabled={pending} onClick={()=>{const failed=failedNavigation.current;if(failed)navigate(failed.params,failed.replace);}}>Tekrar dene</Button></div>}
    {hasFilters&&<div className="flex shrink-0 flex-wrap items-center gap-1.5 text-xs" aria-label="Aktif filtreler">
      {filters.search&&<button className="flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1.5 text-slate-700 hover:bg-slate-200" onClick={()=>patch({search:""})} aria-label="Arama filtresini kaldır">Arama: <span className="max-w-[200px] truncate">{filters.search}</span><X className="size-3.5"/></button>}
      {active.map(key=><button key={key} onClick={()=>patch({[key]:"",...(key==="btkZone"?{province:"",district:""}:key==="province"?{district:""}:{})})} aria-label={filterLabels[key]+" filtresini kaldır"} className="flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1.5 text-blue-800 hover:bg-blue-100"><span>{filterValueLabel(options,key,filters[key])}</span><X className="size-3"/></button>)}
      <button className="px-2 py-1 text-slate-600 hover:text-blue-700 underline underline-offset-2" onClick={clearFilters}>Filtreleri temizle</button>
    </div>}
    {target&&canSelect&&<div className="crm-agency-bulk-actions crm-page-actions flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5" aria-label="Toplu işlemler">
      <div className="min-w-0 text-xs text-blue-900">
        <div className="font-semibold text-sm tabular-nums" data-testid="selection-count">{fmt(target.count)} seçili <span className="font-normal">· {categoryName}</span></div>
        <p>{validSelection.mode==="filtered"?"Filtreye uyan kayıtlar seçili"+(validSelection.members.size?" ("+fmt(validSelection.members.size)+" hariç)":""):"Seçim sayfalar arasında korunur."}</p>
        {validSelection.mode==="ids"&&list.total>selectionCount&&<button className={cn("font-medium underline underline-offset-2 mt-0.5",focusClass)} disabled={pending} onClick={()=>setSelection({scope,mode:"filtered",members:new Set()})}>Filtreye uyan tüm {fmt(list.total)} kaydı seç</button>}
      </div>
      <div className="hidden xl:flex items-center flex-wrap gap-1.5">
        {permissions.canMail&&<Button size="sm" variant="outline" disabled={pending} onClick={()=>setMailing({categoryId,selection:target.selection})}><Mail className="size-4 mr-1.5"/>Mailing</Button>}
        {permissions.canEdit&&<><Button size="sm" variant="outline" disabled={pending} onClick={()=>setDialog({type:"bulk",kind:"assign",target})}><UserRoundPlus className="size-4 mr-1.5"/>Temsilci ata</Button><Button size="sm" variant="outline" disabled={pending} onClick={()=>setDialog({type:"bulk",kind:"stage",target})}>Satış aşaması</Button></>}
        {permissions.canExport&&<Button size="sm" variant="outline" disabled={pending} onClick={()=>setDialog({type:"export",preferSelected:true,target})}><Download className="size-4 mr-1.5"/>Dışa aktar</Button>}
        {permissions.canDelete&&<DropdownMenu>
          <DropdownMenuTrigger asChild><Button size="sm" variant="outline" disabled={pending} className="text-red-700 hover:text-red-800"><Trash2 className="size-4 mr-1.5"/>Kaldır / sil<ChevronDown className="size-3 ml-1"/></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end"><DropdownMenuItem onSelect={()=>setDialog({type:"bulk",kind:"remove",target})}><Unlink className="size-4 mr-2"/>{bulkLabels.remove}</DropdownMenuItem>
            <DropdownMenuItem className="text-red-700" onSelect={()=>setDialog({type:"bulk",kind:"delete",target})}><Trash2 className="size-4 mr-2"/>{bulkLabels.delete}</DropdownMenuItem></DropdownMenuContent>
        </DropdownMenu>}
        <Button size="icon" variant="ghost" className="size-8" aria-label="Seçimi temizle" onClick={clearSelection}><X className="size-4"/></Button>
      </div>
      <div className="xl:hidden flex items-center w-full flex-wrap gap-2">
        {permissions.canMail&&<Button size="sm" className="flex-1 gap-1.5" disabled={pending} onClick={()=>setMailing({categoryId,selection:target.selection})}><Mail className="size-4"/>Mailing</Button>}
        {(permissions.canEdit||permissions.canDelete||permissions.canExport)&&<ActionMenu title="Seçili işletmeler"
          trigger={<Button size="sm" variant="outline" className="flex-1 gap-1.5" disabled={pending}>İşlemler<ChevronDown className="size-4"/></Button>}
          items={[
            ...(permissions.canEdit?[{label:"Temsilci ata",icon:<UserRoundPlus className="size-4"/>,onSelect:()=>setDialog({type:"bulk",kind:"assign",target})},{label:"Satış aşaması",onSelect:()=>setDialog({type:"bulk",kind:"stage",target})}]:[]),
            ...(permissions.canExport?[{label:"Dışa aktar",icon:<Download className="size-4"/>,onSelect:()=>setDialog({type:"export",preferSelected:true,target})}]:[]),
            ...(permissions.canDelete?[{label:bulkLabels.remove,icon:<Unlink className="size-4"/>,separator:true,onSelect:()=>setDialog({type:"bulk",kind:"remove",target})},{label:bulkLabels.delete,icon:<Trash2 className="size-4"/>,destructive:true,onSelect:()=>setDialog({type:"bulk",kind:"delete",target})}]:[]),
          ]}/>}
        <Button size="icon" variant="ghost" aria-label="Seçimi temizle" onClick={clearSelection}><X className="size-5"/></Button>
      </div>
    </div>}
    {notice&&<div role="status" className="flex justify-between items-center gap-2 rounded-md bg-emerald-50 text-emerald-800 px-3 py-2 text-sm"><span className="flex items-center gap-2"><Check className="size-4"/>{notice}</span><button className="p-1 rounded" aria-label="Bildirimi kapat" onClick={()=>setNotice("")}><X className="size-4"/></button></div>}
    <div ref={tableContainer} className="min-w-0 xl:flex-1 xl:min-h-0">
      <AgencyTable rows={list.data} total={list.total} page={list.currentPage} columns={columns} density={preferences.density} filters={filters} pending={pending}
        showDocumentSort={category?.formType==="TRAVEL_AGENCY"}
        permissions={permissions} isSelected={isSelected} onToggle={id=>toggle([id],!isSelected(id))}
        onPageToggle={()=>toggle(list.data.map(row=>row.id),!list.data.every(row=>isSelected(row.id)))}
        onOpen={(row,opener)=>setPanel({row,opener})} onBulk={(kind,row)=>setDialog({type:"bulk",kind,target:single(row)})}
        onMail={row=>setMailing({categoryId,selection:single(row).selection})}
        onSort={sortBy=>patch({sortBy,sortOrder:filters.sortBy===sortBy&&filters.sortOrder==="asc"?"desc":"asc"},sortBy==="documentNo")}
        onPage={page=>patch({page},false)} onSize={size=>patch({pageSize:size})} onClearFilters={clearFilters} hasFilters={hasFilters}/>
    </div>
    {dialog?.type==="filters"&&<AgencyFilterDialog filters={filters} options={options} onClose={()=>setDialog(null)} onApply={draft=>{setDialog(null);patch(draft as Record<string,string>);}}/>}
    {dialog?.type==="columns"&&<ColumnDialog preferences={preferences} view={filters.view} onClose={()=>setDialog(null)} onSave={savePreferences}/>}
    {dialog?.type==="views"&&<SavedViewsDialog preferences={preferences} query={query} onClose={()=>setDialog(null)} onSave={savePreferences} onNavigate={saved=>navigate(new URLSearchParams(saved))}/>}
    {dialog?.type==="new"&&<NewBusinessDialog categories={categories} initialCategoryId={categoryId} onClose={()=>setDialog(null)} onDone={(id,message)=>{setDialog(null);if(id!==categoryId)chooseCategory(id);else mutateList();setNotice(message);}}/>}
    {dialog?.type==="import"&&<ImportDialog limit={importLimit} categories={categories} initialCategoryId={categoryId} onClose={closeImport} onDone={id=>{importTarget.current=id;mutateList();}}/>}
    {dialog?.type==="template"&&<TemplateDialog categories={categories} initialCategoryId={categoryId} onClose={()=>setDialog(null)}/>}
    {dialog?.type==="export"&&<ExportDialog categoryId={categoryId} categoryName={categoryName} query={query} total={list.total} selected={dialog.target} preferSelected={dialog.preferSelected} onClose={()=>setDialog(null)}/>}
    {dialog?.type==="bulk"&&<BulkDialog kind={dialog.kind} categoryId={categoryId} categoryName={categoryName} target={dialog.target} users={users} onClose={()=>setDialog(null)} onDone={mutateList}/>}
    {panel&&<AgencyDetailPanel key={panel.row.id} row={panel.row} opener={panel.opener} initialCategoryId={categoryId} categories={categories} users={users} permissions={permissions}
      onClose={()=>setPanel(null)} onMutate={mutateList} onMail={(id,selection)=>setMailing({categoryId:id,selection})}/>}
    {mailing&&<MailingComposer categoryId={mailing.categoryId} ids={[]} workspaceSelection={mailing.selection} onClose={()=>setMailing(null)} onQueued={mutateList}/>}
  </div>;
}

