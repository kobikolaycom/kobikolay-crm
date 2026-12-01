"use client";

import { useRef,useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2,Layers,Loader2,Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { ResponsiveSelect } from "@/components/ui/responsive-select";
import { assignMailingTemplateAction } from "@/app/(authenticated)/mail-sablonlari/actions";

type Candidate={id:string;name:string;sourceCategory:string|null};
export function MailingTemplateAssignment({categoryId,categoryName,candidates}:{
  categoryId:string;categoryName:string;candidates:Candidate[];
}){
  const router=useRouter();
  const [open,setOpen]=useState(true);
  const [selectedId,setSelected]=useState("");
  const [busy,setBusy]=useState(false);
  const [complete,setComplete]=useState(false);
  const [error,setError]=useState("");
  const lock=useRef(false);
  const selected=candidates.find(template=>template.id===selectedId);
  const createUrl="/mail-sablonlari?"+new URLSearchParams({categoryId,mailingSetup:"create"});

  async function assign(){
    if(!selected||lock.current)return;
    lock.current=true;setBusy(true);setError("");
    try{
      const result=await assignMailingTemplateAction(selected.id,categoryId);
      if(!result.success)throw new Error(result.error);
      setComplete(true);router.refresh();
    }catch(e){setError(e instanceof Error?e.message:"Şablon atanamadı.");}
    finally{lock.current=false;setBusy(false);}
  }
  return <Dialog open={open} onOpenChange={value=>{if(!lock.current)setOpen(value);}}>
    <DialogContent className="max-h-[calc(100dvh-32px)] overflow-y-auto sm:max-w-md rounded-2xl">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2"><Layers className="size-5 text-primary"/>Mevcut şablonu ata</DialogTitle>
        <DialogDescription>Hedef kategori: {categoryName}</DialogDescription>
      </DialogHeader>
      {complete?<div className="space-y-4">
        <p role="status" className="flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"><CheckCircle2 className="size-5 shrink-0"/>Şablon kategoriye eklendi. Mailing penceresine dönebilirsiniz; şablon listesi otomatik güncellenecek.</p>
        <Button className="w-full" onClick={()=>setOpen(false)}>Tamam</Button>
      </div>:<>
        {candidates.length>0?<div className="space-y-3">
          <Label htmlFor="mailing-assignment-template">Mevcut şablon</Label>
          <ResponsiveSelect id="mailing-assignment-template" label="Mevcut şablon" value={selectedId} disabled={busy} onChange={value=>{setSelected(value);setError("");}} className="h-12 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            choices={[{value:"",label:"Şablon seçin"},...candidates.map(template=>({value:template.id,label:template.name+" · "+(template.sourceCategory||"Kategori atanmamış")}))]}/>
          <p className="text-sm text-slate-600">{selected?.sourceCategory?"Başka bir kategoriye bağlı şablonun kopyası oluşturulur. Orijinal şablon ve geçmişi korunur.":"Kategori atanmamış bir şablonu doğrudan bu kategoriye bağlayabilirsiniz."}</p>
          <Button className="w-full" disabled={!selected||busy} onClick={()=>void assign()}>{busy&&<Loader2 className="size-4 mr-2 animate-spin"/>}{selected?.sourceCategory?"Kopyasını ata":"Şablonu ata"}</Button>
        </div>:<div className="space-y-3"><p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Atanabilecek mevcut şablon bulunmuyor.</p><Button asChild><Link href={createUrl}><Plus className="size-4 mr-2"/>Şablon oluştur</Link></Button></div>}
        {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
      </>}
    </DialogContent>
  </Dialog>;
}
