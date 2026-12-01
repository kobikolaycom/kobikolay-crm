"use client";

import { useEffect,useState } from "react";
import { ArrowDown,ArrowUp,Check,Save,Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { agencyFilterKeys,validateAgencyDates,stageLabels,type AgencyListParams } from "@/lib/agency-list-params";
import { callLabels,engagementLabels,mailStateLabels } from "@/lib/agency-labels";
import { commonViewColumns,categoryOnlyColumns,columnLabels,defaultColumns,type AgencyColumn,type AgencyPreferences } from "@/lib/agency-workspace-preferences";
import type { AgencyFilterOptions } from "@/services/agency-list";
import { selectClass,readResponse,focusClass,errorText } from "./workspace-types";

export const filterLabels:Record<typeof agencyFilterKeys[number],string>={
  province:"Şehir",district:"İlçe",sector:"Sektör",representativeId:"Temsilci",salesStage:"Satış aşaması",
  callStatusFilter:"Arama durumu",mailStatus:"Mail durumu",mailInteraction:"Mail etkileşimi",campaignId:"Kampanya",
  dateFrom:"Mail başlangıç",dateTo:"Mail bitiş",callFrom:"Son arama başlangıç",callTo:"Son arama bitiş",
  followFrom:"Takip başlangıç",followTo:"Takip bitiş",btkZone:"BTK bölgesi",campaignFilter:"Gönderim dönemi",pitchStatus:"Gönderim filtresi",
};
const presets:Record<string,string>={today:"Bugün",week:"Bu hafta",month:"Bu ay",last_6_months:"Son 6 ay",last_12_months:"Son 12 ay",last_16_months:"Son 16 ay",never:"Hiç gönderilmedi"};
const stages={unset:"Belirlenmedi",...stageLabels};
type FilterKey=typeof agencyFilterKeys[number];
type Choice={value:string;label:string};
const strings=(values:string[],labels:Record<string,string>={})=>values.map(value=>({value,label:labels[value]||value}));
const entries=(values:Record<string,string>)=>Object.entries(values).map(([value,label])=>({value,label}));
export const activeFilter=(key:FilterKey,value:string)=>!!value&&(key==="sector"||value!=="all");

function filterChoices(options:AgencyFilterOptions,key:FilterKey):Choice[]{
  switch(key){
    case "province":return strings(options.provinces);
    case "district":return strings(options.districts);
    case "sector":return strings(options.sectors);
    case "btkZone":return strings(options.btkZones);
    case "representativeId":return [{value:"unassigned",label:"Atanmamış"},...options.representatives.map(a=>({value:a.id,label:a.name||a.id}))];
    case "salesStage":return entries(stages);
    case "callStatusFilter":return strings(options.callStatuses,callLabels);
    case "mailStatus":return strings(options.mailStatuses,mailStateLabels);
    case "mailInteraction":return strings(options.mailInteractions,engagementLabels);
    case "campaignId":return options.campaigns.map(c=>({value:c.id,label:c.name}));
    case "campaignFilter":return entries(presets);
    case "pitchStatus":return [{value:"sent",label:"Gönderilen"},{value:"pending",label:"Gönderilmeyen"}];
    default:return [];
  }
}
export function filterValueLabel(options:AgencyFilterOptions,key:FilterKey,value:string){
  return filterChoices(options,key).find(option=>option.value===value)?.label||value;
}
function SelectField({name,value,choices,onChange,disabled}:{name:string;value:string;choices:Choice[];onChange:(value:string)=>void;disabled?:boolean}){
  return <label className="grid gap-1.5 text-sm font-medium text-slate-700">{name}
    <select aria-label={name} className={selectClass} value={value} onChange={e=>onChange(e.target.value)} disabled={disabled}>
      <option value="">Tümü</option>
      {value&&!choices.some(c=>c.value===value)&&<option value={value}>{value} (mevcut seçim)</option>}
      {choices.map(c=><option key={c.value} value={c.value}>{c.label}</option>)}
    </select>
  </label>;
}
export function AgencyFilterDialog({filters,options,onClose,onApply}:{filters:AgencyListParams;options:AgencyFilterOptions;onClose:()=>void;onApply:(value:Partial<AgencyListParams>)=>void}){
  const [draft,setDraft]=useState(filters);
  const [locationResult,setLocationResult]=useState<{key:string;data?:{provinces:string[];districts:string[]};error?:string}|null>(null);
  const [error,setError]=useState("");
  const locationKey=JSON.stringify([filters.categoryId,draft.btkZone,draft.province]);
  const changedLocation=draft.btkZone!==filters.btkZone||draft.province!==filters.province;
  const loading=changedLocation&&locationResult?.key!==locationKey;
  const locationError=changedLocation&&locationResult?.key===locationKey?locationResult.error:undefined;
  const locations=(changedLocation&&locationResult?.key===locationKey&&locationResult.data)||{provinces:options.provinces,districts:options.districts};
  const all=filters.categoryId==="all";
  useEffect(()=>{
    if(!changedLocation)return;
    const controller=new AbortController();
    fetch("/api/agencies/districts?"+new URLSearchParams({categoryId:filters.categoryId,btkZone:draft.btkZone,province:draft.province}),{signal:controller.signal,cache:"no-store"})
      .then(readResponse<{districts:string[];provinces:string[]}>).then(data=>{if(!controller.signal.aborted)setLocationResult({key:locationKey,data});})
      .catch(e=>{if(!controller.signal.aborted)setLocationResult({key:locationKey,error:errorText(e)});});
    return()=>controller.abort();
  },[draft.btkZone,draft.province,filters.categoryId,changedLocation,locationKey]);
  function change(key:FilterKey,value:string){
    setError("");
    setDraft(previous=>({...previous,[key]:value,...(key==="btkZone"?{province:"",district:""}:key==="province"?{district:""}: {})}));
  }
  function field(key:FilterKey){
    return <SelectField key={key} name={filterLabels[key]} value={activeFilter(key,draft[key])?draft[key]:""}
      choices={filterChoices({...options,...locations},key)} onChange={v=>change(key,v)}
      disabled={(loading&&(key==="province"||key==="district"))||(key==="district"&&!activeFilter("province",draft.province))}/>;
  }
  function dateRange(title:string,from:FilterKey,to:FilterKey){
    return <fieldset className="space-y-1.5"><legend className="text-sm font-medium text-slate-700">{title}</legend>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-slate-500">Başlangıç<Input type="date" className="h-9 mt-1 min-w-0" aria-label={filterLabels[from]} value={draft[from]} onChange={e=>change(from,e.target.value)}/></label>
        <label className="text-xs text-slate-500">Bitiş<Input type="date" className="h-9 mt-1 min-w-0" aria-label={filterLabels[to]} value={draft[to]} onChange={e=>change(to,e.target.value)}/></label>
      </div>
    </fieldset>;
  }
  return <Dialog open onOpenChange={open=>{if(!open)onClose();}}>
    <DialogContent className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-[690px]">
      <DialogHeader className="shrink-0 border-b px-5 pt-5 pb-4"><DialogTitle>Filtreler</DialogTitle><DialogDescription>{all?"Ortak işletme alanları. Kategoriye özel filtreler için kategori seçin.":"Filtreler seçili kategori içinde birlikte uygulanır."}</DialogDescription></DialogHeader>
      <form className="flex min-h-0 flex-col overflow-hidden" onSubmit={e=>{e.preventDefault();const message=validateAgencyDates(draft);if(message){setError(message);return;}onApply(Object.fromEntries(agencyFilterKeys.map(key=>[key,draft[key]])));}}>
        <div className="min-h-0 overflow-y-auto space-y-5 px-5 py-4">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">{(["btkZone","province","district","sector"] as const).map(field)}</div>
        {!all&&<><div className="border-t pt-4 grid grid-cols-2 sm:grid-cols-3 gap-3">
          {(["representativeId","salesStage","callStatusFilter","mailStatus","mailInteraction","campaignId","campaignFilter","pitchStatus"] as const).map(field)}
        </div><div className="border-t pt-4 space-y-3">
          {dateRange("Mail gönderim tarihi","dateFrom","dateTo")}{dateRange("Son arama tarihi","callFrom","callTo")}{dateRange("Sonraki takip tarihi","followFrom","followTo")}
        </div></>}
        </div>
        {(error||locationError)&&<p role="alert" className="shrink-0 px-5 pb-2 text-sm text-red-700">{error||locationError}</p>}
        <div className="flex shrink-0 justify-between gap-3 border-t px-5 py-3">
          <Button type="button" variant="outline" onClick={()=>{setError("");setDraft(d=>({...d,...Object.fromEntries(agencyFilterKeys.map(key=>[key,""]))}));}}>Temizle</Button>
          <Button type="submit" disabled={loading||!!locationError} className="bg-blue-600 hover:bg-blue-700">Uygula</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}

export function ColumnDialog({preferences,view,all,onClose,onSave}:{preferences:AgencyPreferences;view:AgencyListParams["view"];all:boolean;onClose:()=>void;onSave:(p:AgencyPreferences)=>Promise<void>}){
  const [columns,setColumns]=useState(all?preferences.allColumns[view]:preferences.columns[view]);
  const [density,setDensity]=useState(preferences.density);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const available=(Object.keys(columnLabels) as AgencyColumn[]).filter(key=>key!=="business"&&(all?!categoryOnlyColumns.has(key):key!=="categories"));
  function move(index:number,delta:number){
    setColumns(current=>{const next=[...current];const to=index+delta;if(to<1||to>=next.length)return current;[next[index],next[to]]=[next[to],next[index]];return next;});
  }
  return <Dialog open onOpenChange={open=>{if(!open&&!busy)onClose();}}>
    <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-auto">
      <DialogHeader><DialogTitle>Sütunlar ve yoğunluk</DialogTitle><DialogDescription>Tercihler hesabınızda saklanır. İşletme sütunu sabittir.</DialogDescription></DialogHeader>
      <fieldset className="flex flex-wrap items-center gap-4 text-sm"><legend className="mb-2 font-medium">Yoğunluk</legend>
        {(["normal","compact"] as const).map(value=><label className="flex items-center gap-2" key={value}><input type="radio" name="density" checked={density===value} onChange={()=>setDensity(value)}/>{value==="normal"?"Normal":"Kompakt"}</label>)}
      </fieldset>
      <div className="space-y-1 max-h-56 overflow-auto border rounded-md p-2">
        {columns.map((key,index)=><div key={key} className="flex items-center gap-2 rounded px-2 py-1 bg-slate-50">
          <label className="flex flex-1 items-center gap-2 text-sm"><input type="checkbox" checked disabled={index===0} onChange={()=>setColumns(c=>c.filter(k=>k!==key))}/>{columnLabels[key]}</label>
          {index>0&&<><Button type="button" size="icon" variant="ghost" className="size-7" title="Yukarı taşı" aria-label={columnLabels[key]+" yukarı taşı"} disabled={index===1} onClick={()=>move(index,-1)}><ArrowUp className="size-3.5"/></Button>
          <Button size="icon" variant="ghost" className="size-7" title="Aşağı taşı" aria-label={columnLabels[key]+" aşağı taşı"} disabled={index===columns.length-1} onClick={()=>move(index,1)}><ArrowDown className="size-3.5"/></Button></>}
        </div>)}
      </div>
      <div className="grid grid-cols-2 gap-2 text-sm">{available.filter(key=>!columns.includes(key)).map(key=><label key={key} className="flex items-center gap-2"><input type="checkbox" checked={false} onChange={()=>setColumns(c=>[...c,key])}/>{columnLabels[key]}</label>)}</div>
      {error&&<p role="alert" className="text-red-700 text-sm">{error}</p>}
      <div className="flex justify-between gap-2"><Button variant="outline" disabled={busy} onClick={()=>{setColumns(all?[...commonViewColumns[view]]:[...defaultColumns[view]]);setDensity("normal");}}>Varsayılan</Button>
        <Button className="bg-blue-600 hover:bg-blue-700" disabled={busy} onClick={async()=>{setBusy(true);setError("");try{await onSave({...preferences,density,...(all?{allColumns:{...preferences.allColumns,[view]:columns}}:{columns:{...preferences.columns,[view]:columns}})});onClose();}catch(e){setError(errorText(e));}finally{setBusy(false);}}}>{busy?"Kaydediliyor…":"Kaydet"}</Button></div>
    </DialogContent>
  </Dialog>;
}

export function SavedViewsDialog({preferences,query,onClose,onSave,onNavigate}:{preferences:AgencyPreferences;query:string;onClose:()=>void;onSave:(p:AgencyPreferences)=>Promise<void>;onNavigate:(query:string)=>void}){
  const [name,setName]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function persist(views:AgencyPreferences["savedViews"]){
    setBusy(true);setError("");try{await onSave({...preferences,savedViews:views});setName("");}catch(e){setError(errorText(e));}finally{setBusy(false);}
  }
  return <Dialog open onOpenChange={open=>{if(!open&&!busy)onClose();}}>
    <DialogContent className="sm:max-w-lg">
      <DialogHeader><DialogTitle>Kaydedilmiş görünümler</DialogTitle><DialogDescription>Kategori, filtre, arama, sıralama ve görünümü tekrar kullanın.</DialogDescription></DialogHeader>
      <form className="flex gap-2" onSubmit={e=>{
        e.preventDefault();if(!name.trim())return;
        if(preferences.savedViews.some(view=>view.name.toLocaleLowerCase("tr")===name.trim().toLocaleLowerCase("tr"))){setError("Bu adla bir görünüm var.");return;}
        void persist([...preferences.savedViews,{id:crypto.randomUUID(),name:name.trim(),query}]);
      }}>
        <Input required maxLength={80} aria-label="Görünüm adı" placeholder="Görünüm adı" value={name} onChange={e=>setName(e.target.value)} />
        <Button type="submit" disabled={busy||!name.trim()||preferences.savedViews.length>=50}><Save className="size-4 mr-1"/>Kaydet</Button>
      </form>
      {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="max-h-72 overflow-auto divide-y">
        {preferences.savedViews.length===0&&<p className="text-sm text-slate-500 py-3">Henüz kaydedilmiş görünüm yok.</p>}
        {preferences.savedViews.map(view=><div key={view.id} className="flex items-center gap-2 py-2">
          <button className={"flex min-w-0 flex-1 items-center gap-2 rounded-md py-1 text-left text-sm hover:text-blue-700 "+focusClass} onClick={()=>{onNavigate(view.query);onClose();}} disabled={busy}><Check className="size-4 shrink-0"/><span className="truncate" title={view.name}>{view.name}</span></button>
          <Button variant="ghost" size="icon" aria-label={view.name+" görünümünü sil"} disabled={busy} onClick={()=>void persist(preferences.savedViews.filter(v=>v.id!==view.id))}><Trash2 className="size-4 text-slate-500"/></Button>
        </div>)}
      </div>
    </DialogContent>
  </Dialog>;
}
