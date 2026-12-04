"use client";

import { useId } from "react";
import { CheckCircle2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { completionNoteLimit, completionNoteRequired, completionNoteSchema } from "@/lib/task-completion";

export function TaskCompletionForm({note,onChange,onComplete,onCancel,busy}:{
  note:string;onChange:(note:string)=>void;onComplete:(note:string)=>void;onCancel:()=>void;busy:boolean;
}){
  const id=useId();
  const parsed=completionNoteSchema.safeParse(note);
  return <form className="space-y-3" onSubmit={event=>{event.preventDefault();if(!busy&&parsed.success)onComplete(parsed.data);}}>
    <label htmlFor={id} className="block text-sm font-medium">Tamamlama açıklaması <span className="text-red-600">*</span></label>
    <Textarea id={id} required maxLength={completionNoteLimit} value={note} onChange={event=>onChange(event.target.value)}
      disabled={busy} aria-describedby={id+"-hint"} placeholder="Ne yapıldı? Görevin sonucunu açıklayın." className="min-h-[100px] rounded-xl text-base"/>
    <p id={id+"-hint"} className="text-xs text-slate-600">{parsed.success?"Açıklama işlem geçmişine kaydedilir.":completionNoteRequired}</p>
    <div className="flex flex-wrap justify-end gap-2">
      <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>İptal</Button>
      <Button type="submit" disabled={busy||!parsed.success} className="gap-2 bg-emerald-600 hover:bg-emerald-700">
        {busy?<RefreshCw size={16} className="animate-spin"/>:<CheckCircle2 size={16}/>} Görevi tamamla
      </Button>
    </div>
  </form>;
}
