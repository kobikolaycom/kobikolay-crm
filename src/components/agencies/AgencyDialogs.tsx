"use client";
import { importSizeMessage } from "@/lib/excel-transfer";
import { useRef,useState } from "react";
import { Download,Upload,AlertCircle,CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { businessForms,type BusinessFormType,type BusinessFormValues } from "@/lib/business-forms";
import { stageLabels,type AgencySelection } from "@/lib/agency-list-params";
import { bulkLabels,errorText,fmt,readResponse,selectClass,workspaceRequest,type BulkKind,type SelectionTarget,type WorkspaceCategory,type WorkspaceUser } from "./workspace-types";

export function BusinessFields({type,values,onChange,disabled,partialContact=false}:{type:BusinessFormType;values:BusinessFormValues;onChange:(v:BusinessFormValues)=>void;disabled?:boolean;partialContact?:boolean}){
  return <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{businessForms[type].fields.map(field=>{
    const required=field.required&&!(type==="SHORT"&&partialContact&&(field.key==="phone"||field.key==="email"));
    return <label key={field.key} className={"grid gap-1.5 text-sm font-medium text-slate-700 "+(field.fullWidth?"sm:col-span-2":"")}>
    {field.label}{required?" *":""}
    <Input aria-label={field.label+(required?" *":"")} type={field.inputType||"text"} required={required} maxLength={8000} disabled={disabled} placeholder={field.placeholder} value={values[field.key]||""} onChange={e=>onChange({...values,[field.key]:e.target.value})}/>
  </label>;
  })}</div>;
}
function CategoryField({categories,value,onChange,disabled}:{categories:WorkspaceCategory[];value:string;onChange:(v:string)=>void;disabled?:boolean}){
  return <label className="grid gap-1.5 font-medium text-sm text-slate-700">Hedef kategori<select aria-label="Hedef kategori" required className={selectClass} value={value} onChange={e=>onChange(e.target.value)} disabled={disabled}>
    <option value="">Kategori seçin</option>{categories.map(category=><option key={category.id} value={category.id}>{category.name}</option>)}</select>
    {categories.find(c=>c.id===value)&&<span className="text-xs text-slate-500 font-normal">{businessForms[categories.find(c=>c.id===value)!.formType].label}</span>}
  </label>;
}
function Notice({message,ok=false}:{message:string;ok?:boolean}){
  if(!message)return null;
  return <div role={ok?"status":"alert"} className={"flex gap-2 items-start rounded-md p-3 text-sm whitespace-pre-line break-words "+(ok?"bg-emerald-50 text-emerald-800":"bg-red-50 text-red-800")}>{ok?<CheckCircle2 className="size-4 shrink-0 mt-0.5"/>:<AlertCircle className="size-4 shrink-0 mt-0.5"/>}<div className="min-w-0">{message}</div></div>;
}
export function NewBusinessDialog({categories,initialCategoryId,onClose,onDone}:{categories:WorkspaceCategory[];initialCategoryId:string;onClose:()=>void;onDone:(categoryId:string,message:string)=>void}){
  const [categoryId,setCategory]=useState(initialCategoryId==="all"?"":initialCategoryId);
  const [values,setValues]=useState<BusinessFormValues>({});
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const [error,setError]=useState("");
  const chosen=categories.find(c=>c.id===categoryId);
  function close(){if(!lock.current&&(!Object.values(values).some(Boolean)||window.confirm("Kaydedilmemiş işletme bilgileri var. Vazgeçilsin mi?")))onClose();}
  return <Dialog open onOpenChange={open=>{if(!open)close();}}>
    <DialogContent className="max-h-[90dvh] overflow-auto sm:max-w-[650px]">
      <DialogHeader><DialogTitle>Yeni işletme</DialogTitle><DialogDescription>İşletme zaten mevcutsa ortak kayda kategori ilişkisi eklenir. Mevcut geçmiş değişmez.</DialogDescription></DialogHeader>
      <form className="space-y-4" onSubmit={async e=>{
        e.preventDefault();if(!chosen||lock.current)return;lock.current=true;setBusy(true);setError("");
        try{const result=await workspaceRequest<{status:"new"|"linked"|"existing"}>({action:"create",categoryId,values});
          onDone(categoryId,result.status==="new"?"İşletme oluşturuldu.":result.status==="linked"?"Mevcut işletme bu kategoriye eklendi.":"İşletme zaten bu kategoride kayıtlı.");
        }catch(e){setError(errorText(e));}finally{lock.current=false;setBusy(false);}
      }}>
        <CategoryField categories={categories} value={categoryId} disabled={busy} onChange={id=>{setCategory(id);setValues({});setError("");}}/>
        {chosen&&<BusinessFields type={chosen.formType} values={values} onChange={setValues} disabled={busy}/>}
        <Notice message={error}/>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={close} disabled={busy}>Vazgeç</Button><Button type="submit" disabled={busy||!chosen} className="bg-blue-600 hover:bg-blue-700">{busy?"Kaydediliyor…":"Kaydet"}</Button></div>
      </form>
    </DialogContent>
  </Dialog>;
}

type ImportResult={
  total:number;createdBusinesses:number;linkedBusinesses:number;existingBusinesses:number;errors:number;examplesSkipped:number;created:number;skipped:number;
  mapping:{field:string;source:string|null;required:boolean}[];
  sample:{rowNumber:number;name:string;result:"new"|"linked"|"existing"|"error"|"example";reason?:string}[];
  examples:{rowNumber:number;name:string}[];issues:{rowNumber:number;reason:string}[];categoryName:string;signature:string;
};
const importLabels={new:"Yeni işletme",linked:"Kategoriye eklenecek",existing:"Zaten kayıtlı",error:"Hatalı",example:"Örnek"};
function ImportCounts({result,finished=false}:{result:ImportResult;finished?:boolean}){
  const data:[string,number][]=[
    [finished?"Yeni oluşturulan işletmeler":"Yeni işletmeler",result.createdBusinesses],
    [finished?"Mevcut işletmelerden eklenenler":"Mevcut işletmeden ilişki",result.linkedBusinesses],
    ["Zaten kategoride bulunanlar",result.existingBusinesses],["Hatalı satırlar",result.errors],["Atlanan örnek satırlar",result.examplesSkipped],
  ];
  return <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2">{data.map(([label,value])=><div key={label} className="rounded-md bg-slate-50 border p-2"><dt className="text-xs text-slate-600">{label}</dt><dd className="font-semibold text-slate-900 tabular-nums">{fmt(value)}</dd></div>)}</dl>;
}
function SkippedExamples({rows}:{rows:ImportResult["examples"]}) {
  const [page,setPage]=useState(0);
  const pageSize=50;
  if (!rows.length) return null;
  const pages=Math.ceil(rows.length/pageSize);
  return <details className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
    <summary className="cursor-pointer font-medium">Örnek olarak atlanan satırlar ({fmt(rows.length)})</summary>
    <p className="mt-2">İlk hücresi ÖRNEK ile başlayan bu satırlar aktarılmaz. Gerçek bir işletme varsa onaylamadan önce dosyayı kontrol edin.</p>
    <ul className="my-2 max-h-40 overflow-y-auto space-y-1">{rows.slice(page*pageSize,(page+1)*pageSize).map(row=>
      <li key={row.rowNumber} className="break-words">Satır {row.rowNumber} · {row.name}</li>)}</ul>
    {pages>1&&<div className="flex items-center gap-2"><Button size="sm" variant="outline" disabled={!page} onClick={()=>setPage(page-1)}>Önceki</Button>
      <span>{page+1} / {pages}</span><Button size="sm" variant="outline" disabled={page+1>=pages} onClick={()=>setPage(page+1)}>Sonraki</Button></div>}
  </details>;
}

export function ImportDialog({categories,initialCategoryId,onClose,onDone,limit}:{limit:number;categories:WorkspaceCategory[];initialCategoryId:string;onClose:()=>void;onDone:(id:string)=>void}){
  const [categoryId,setCategory]=useState(initialCategoryId==="all"?"":initialCategoryId);
  const [file,setFile]=useState<File|null>(null);
  const [preview,setPreview]=useState<ImportResult|null>(null);
  const [result,setResult]=useState<ImportResult|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const lock=useRef(false);
  const fileInput=useRef<HTMLInputElement>(null);
  function reset(){setPreview(null);setResult(null);setError("");}
  async function send(action:"preview"|"commit"){
    if(lock.current||!categoryId||!file)return;
    if(action==="preview")setPreview(null);
    lock.current=true;setBusy(true);setError("");
    try{
      const body=new FormData();body.set("action",action);body.set("categoryId",categoryId);body.set("file",file);
      if(action==="commit"&&preview)body.set("signature",preview.signature);
      const data=await readResponse<ImportResult>(await fetch("/api/agencies/import",{method:"POST",body}));
      if(action==="preview")setPreview(data);else{setResult(data);onDone(categoryId);}
    }catch(e){setError(errorText(e));if(action==="commit")setPreview(null);}
    finally{lock.current=false;setBusy(false);}
  }
  return <Dialog open onOpenChange={open=>{if(!open&&!lock.current)onClose();}}>
    <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-[790px]">
      <DialogHeader><DialogTitle>Excel ile içe aktar</DialogTitle><DialogDescription>Dosya satırları doğrulanır; ortak işletmeler tekrar oluşturulmaz. Aktarım onaydan sonra yapılır.</DialogDescription></DialogHeader>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <CategoryField categories={categories} value={categoryId} disabled={busy||!!result} onChange={id=>{setCategory(id);reset();setFile(null);if(fileInput.current)fileInput.current.value="";}}/>
          <label className="grid gap-1.5 text-sm font-medium text-slate-700">Excel dosyası<Input ref={fileInput} type="file" accept=".xlsx,.xls" disabled={!categoryId||busy||!!result} onChange={e=>{
            reset();
            const picked=e.currentTarget.files?.[0] || null;
            if(picked && picked.size>limit){setFile(null);e.currentTarget.value="";setError(importSizeMessage(limit));}
            else setFile(picked);
          }}/></label>
        </div>
        {categoryId&&<a className="inline-flex items-center gap-2 text-sm text-blue-700 underline underline-offset-4" href={"/api/agencies/import/template?categoryId="+encodeURIComponent(categoryId)}><Download className="size-4"/>Seçili formun örnek Excel dosyasını indir</a>}
        <Notice message={error}/>
        {!result&&<Button disabled={!file||!categoryId||busy} variant="outline" onClick={()=>void send("preview")}><Upload className="size-4 mr-2"/>{busy&&!preview?"Dosya kontrol ediliyor…":"Alanları eşleştir ve önizle"}</Button>}
        {(result||preview)&&(()=>{
          const summary=result||preview!;
          return <div className="space-y-3">
            <h3 className="font-semibold text-sm">{result?"Aktarım tamamlandı":"Önizleme"} · {summary.categoryName} · {fmt(summary.total)} satır</h3>
            <ImportCounts result={summary} finished={!!result}/>
            <SkippedExamples rows={summary.examples}/>
            <details open={!result} className="border rounded-md p-3 text-sm">
              <summary className="font-medium cursor-pointer">Alan eşlemesi</summary>
              <div className="grid grid-cols-2 gap-2 mt-3 text-xs">{summary.mapping.map(field=><div key={field.field} className="contents"><span className="text-slate-600">{field.field}{field.required?" *":""}</span><span>{field.source||"Opsiyonel sütun yok"}</span></div>)}</div>
            </details>
            {summary.sample.length>0&&<div className="max-h-48 overflow-auto border rounded-md">
              <table className="w-full text-xs"><thead className="sticky top-0 bg-slate-50 text-left"><tr><th className="p-2">Satır</th><th className="p-2">İşletme</th><th className="p-2">Sonuç</th></tr></thead><tbody>{summary.sample.map(row=><tr key={row.rowNumber} className="border-t"><td className="p-2">{row.rowNumber}</td><td className="p-2 break-words">{row.name||"—"}</td><td className="p-2">{result&&row.result==="linked"?"Kategoriye eklendi":importLabels[row.result]}{row.reason&&<span className="block text-slate-500">{row.reason}</span>}</td></tr>)}</tbody></table>
            </div>}
            {summary.issues.length>0&&<div className="rounded-md bg-red-50 p-3 text-xs text-red-900 max-h-40 overflow-auto"><strong>Atlanacak / hatalı satırlar ({fmt(summary.issues.length)})</strong><ul className="mt-2 space-y-1">{summary.issues.map(issue=><li key={issue.rowNumber}>Satır {issue.rowNumber}: {issue.reason}</li>)}</ul></div>}
            {result&&<Notice ok message={fmt(result.created)+" kategori ilişkisi eklendi. "+fmt(result.skipped)+" satır atlandı."}/>}
          </div>;
        })()}
        <div className="flex justify-end gap-2 border-t pt-3">
          <Button variant="outline" onClick={onClose} disabled={busy}>{result?"Kapat":"Vazgeç"}</Button>
          {!result&&preview&&<Button className="bg-blue-600 hover:bg-blue-700" disabled={busy||!preview.created} onClick={()=>void send("commit")}>{busy?"Aktarılıyor…":fmt(preview.created)+" kaydı aktar"}</Button>}
        </div>
      </div>
    </DialogContent>
  </Dialog>;
}

export function TemplateDialog({categories,initialCategoryId,onClose}:{categories:WorkspaceCategory[];initialCategoryId:string;onClose:()=>void}){
  const [categoryId,setCategory]=useState(initialCategoryId==="all"?"":initialCategoryId);
  return <Dialog open onOpenChange={open=>{if(!open)onClose();}}><DialogContent>
    <DialogHeader><DialogTitle>Örnek Excel şablonu</DialogTitle><DialogDescription>Dosya, seçili kategorinin form tipine göre hazırlanır.</DialogDescription></DialogHeader>
    <CategoryField categories={categories} value={categoryId} onChange={setCategory}/>
    {categoryId?<Button asChild className="bg-blue-600 hover:bg-blue-700"><a href={"/api/agencies/import/template?categoryId="+encodeURIComponent(categoryId)}><Download className="size-4 mr-2"/>Şablonu indir</a></Button>:<Button disabled>Şablonu indir</Button>}
  </DialogContent></Dialog>;
}

export function ExportDialog({categoryId,categoryName,query,total,selected,preferSelected,onClose}:{categoryId:string;categoryName:string;query:string;total:number;selected:SelectionTarget|null;preferSelected:boolean;onClose:()=>void}){
  const [scope,setScope]=useState<"filtered"|"selected">(preferSelected&&selected?"selected":"filtered");
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const [error,setError]=useState("");
  const [success,setSuccess]=useState("");
  async function run(){
    if(lock.current)return;lock.current=true;setBusy(true);setError("");setSuccess("");
    try{
      const selection:AgencySelection=scope==="selected"?selected!.selection:{mode:"filtered",query};
      const response=await fetch("/api/agencies/export",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({categoryId,query,selection})});
      if(!response.ok)await readResponse(response);
      const blob=await response.blob();
      const file=response.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1]||"isletmeler.xlsx";
      const url=URL.createObjectURL(blob),link=document.createElement("a");link.href=url;link.download=file;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
      setSuccess((response.headers.get("X-Export-Row-Count")||"")+" kayıt Excel dosyası olarak hazırlandı.");
    }catch(e){setError(errorText(e));}finally{lock.current=false;setBusy(false);}
  }
  return <Dialog open onOpenChange={open=>{if(!open&&!busy)onClose();}}><DialogContent>
    <DialogHeader><DialogTitle>Excel ile dışa aktar</DialogTitle><DialogDescription>{categoryName} · Aktif filtreler korunur.</DialogDescription></DialogHeader>
    <fieldset className="space-y-3 text-sm">
      {selected&&<label className="flex gap-2 items-center border rounded-md p-3"><input type="radio" name="export-scope" value="selected" checked={scope==="selected"} disabled={busy} onChange={()=>setScope("selected")}/>Seçili kayıtlar ({fmt(selected.count)})</label>}
      <label className="flex gap-2 items-center border rounded-md p-3"><input type="radio" name="export-scope" value="filtered" checked={scope==="filtered"} disabled={busy} onChange={()=>setScope("filtered")}/>Filtreye uyan tüm kayıtlar ({fmt(total)})</label>
    </fieldset>
    <Notice message={error}/><Notice message={success} ok/>
    <Button disabled={busy||(scope==="selected"?!selected?.count:!total)} onClick={()=>void run()} className="bg-blue-600 hover:bg-blue-700"><Download className="size-4 mr-2"/>{busy?"Excel hazırlanıyor…":"Excel indir"}</Button>
  </DialogContent></Dialog>;
}

type IssueSummary={protectedCount:number;missingCount:number;reasons:Record<string,number>;examples:{id:string;name:string;reasons:string[]}[]};
type Preview=IssueSummary&{signature:string;count:number;eligible:number};
type Outcome=IssueSummary&{completed:number};
export function BulkDialog({kind,categoryId,categoryName,target,users,onClose,onDone}:{kind:BulkKind;categoryId:string;categoryName:string;target:SelectionTarget;users:WorkspaceUser[];onClose:()=>void;onDone:()=>void}){
  const [value,setValue]=useState<string|undefined>(undefined);
  const [preview,setPreview]=useState<Preview|null>(null);
  const [outcome,setOutcome]=useState<Outcome|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const lock=useRef(false);
  const destructive=kind==="remove"||kind==="delete";
  async function run(apply:boolean){
    if(lock.current)return;lock.current=true;setBusy(true);setError("");
    try{
      const body={action:apply?"bulkApply":"bulkPreview",categoryId,kind,value:value||null,selection:target.selection,...(apply?{signature:preview!.signature}:{})};
      if(apply){setOutcome(await workspaceRequest<Outcome>(body));onDone();}else setPreview(await workspaceRequest<Preview>(body));
    }catch(e){setError(errorText(e));setPreview(null);}finally{lock.current=false;setBusy(false);}
  }
  return <Dialog open onOpenChange={open=>{if(!open&&!busy)onClose();}}><DialogContent className="max-h-[90dvh] overflow-auto sm:max-w-lg">
    <DialogHeader><DialogTitle>{bulkLabels[kind]}</DialogTitle><DialogDescription>{categoryName} · {fmt(target.count)} seçili kayıt</DialogDescription></DialogHeader>
    {destructive&&<p className="text-sm text-slate-700">{kind==="remove"?"Yalnızca bu kategori ilişkisi kaldırılır. Ortak işletme ve diğer kategoriler korunur.":"Ortak işletme kalıcı olarak silinir. Diğer kategori ilişkisi veya korunması gereken geçmiş olan kayıtlar silinmez."}</p>}
    {kind==="assign"&&<label className="grid gap-1 text-sm font-medium">Temsilci<select aria-label="Temsilci" className={selectClass} disabled={busy||!!outcome} value={value===undefined?"__choose__":value} onChange={e=>{setValue(e.target.value==="__choose__"?undefined:e.target.value);setPreview(null);}}><option value="__choose__">Temsilci seçin</option><option value="">Atanmamış</option>{users.map(user=><option key={user.id} value={user.id}>{user.name}</option>)}</select></label>}
    {kind==="stage"&&<label className="grid gap-1 text-sm font-medium">Satış aşaması<select aria-label="Satış aşaması" className={selectClass} disabled={busy||!!outcome} value={value===undefined?"__choose__":value} onChange={e=>{setValue(e.target.value==="__choose__"?undefined:e.target.value);setPreview(null);}}><option value="__choose__">Aşama seçin</option><option value="">Belirlenmedi</option>{Object.entries(stageLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>}
    <Notice message={error}/>
    {(outcome||preview)&&(()=>{
      const summary=outcome||preview!;
      return <div className="space-y-2 rounded-md border p-3 text-sm">
        <p className="font-semibold">{outcome?"İşlem sonucu":"İşlem önizlemesi"}</p>
        <div className="grid grid-cols-2 gap-2">
          <span className={outcome&&outcome.completed===0?"text-slate-600":"text-emerald-700"}>{outcome?"Tamamlanan":"Uygun"}: {fmt(outcome?outcome.completed:preview!.eligible)}</span>
          <span className="text-red-700">{outcome?"Tamamlanamayan":"Uygun olmayan"}: {fmt(summary.protectedCount+summary.missingCount)}</span>
        </div>
        {summary.missingCount>0&&<p>{fmt(summary.missingCount)} kayıt artık seçim kapsamına girmiyor.</p>}
        {Object.entries(summary.reasons).map(([reason,count])=><p key={reason} className="text-xs text-slate-700">{reason} · {fmt(count)} kayıt</p>)}
        {summary.examples.length>0&&<ul className="max-h-36 overflow-auto space-y-2 border-t pt-2 text-xs">{summary.examples.map(issue=><li key={issue.id}><strong>{issue.name}</strong><br/>{issue.reasons.join(" · ")}</li>)}</ul>}
        {summary.protectedCount>summary.examples.length&&<p className="text-xs text-slate-500">İlk {summary.examples.length} kayıt gösteriliyor; yukarıdaki neden sayıları toplamı yansıtır.</p>}
      </div>;
    })()}
    <div className="flex justify-end gap-2">
      <Button variant="outline" onClick={onClose} disabled={busy}>{outcome?"Kapat":"Vazgeç"}</Button>
      {!outcome&&(!preview?<Button disabled={busy||(!destructive&&value===undefined)} onClick={()=>void run(false)}>{busy?"Kontrol ediliyor…":"Kontrol et"}</Button>:<Button variant={destructive?"destructive":"default"} disabled={busy||!preview.eligible} onClick={()=>void run(true)}>{busy?"İşleniyor…":fmt(preview.eligible)+" kayıt için onayla"}</Button>)}
    </div>
  </DialogContent></Dialog>;
}
