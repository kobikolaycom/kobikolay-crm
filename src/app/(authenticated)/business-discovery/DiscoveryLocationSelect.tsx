"use client";

import { useEffect,useId,useMemo,useRef,useState,type KeyboardEvent,type ReactNode } from "react";
import { Check,ChevronDown,Loader2,MapPin,Plus,Search,X } from "lucide-react";
import { foldDiscovery } from "@/lib/discovery-data";
import { useCompactLayout } from "@/components/layout/MobileViewport";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type LocationOption={value:string;label:string};

/** A local, searchable picker with a separate clear button. The draft search
 * never changes the selected geography until an option is explicitly chosen. */
export function DiscoveryLocationSelect({label,clearLabel,placeholder,value,options,onChange,disabled=false,loading=false,manual=false,error,retry,optional=false,icon}: {
  label:string;clearLabel:string;placeholder:string;value:string;options:LocationOption[];
  onChange:(value:string)=>void;disabled?:boolean;loading?:boolean;manual?:boolean;error?:string;retry?:()=>void;optional?:boolean;icon?:ReactNode;
}) {
  const id=useId(),listId=id+"-options",fieldId=id+"-field";
  const compact=useCompactLayout();
  const root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),input=useRef<HTMLInputElement>(null),list=useRef<HTMLDivElement>(null);
  const [open,setOpen]=useState(false),[filter,setFilter]=useState(""),[highlight,setHighlight]=useState(0);
  const expanded=open&&!disabled;
  const selected=options.find(option=>option.value===value);
  const matches=useMemo(()=>options.filter(option=>foldDiscovery(option.label).includes(foldDiscovery(filter))),[options,filter]);
  const typed=filter.trim();
  // Free text is an explicit option for overseas locations or an unavailable /
  // incomplete administrative list. It never silently alters the search scope.
  const custom=manual&&!loading&&typed.length>0&&!options.some(option=>foldDiscovery(option.label)===foldDiscovery(typed))?{value:typed,label:typed}:null;
  const choices=custom?[...matches,custom]:matches;
  const active=Math.max(0,Math.min(highlight,choices.length-1));

  useEffect(()=>{
    if(!expanded||compact)return;
    input.current?.focus();
    const outside=(event:Event)=>{if(root.current&&!root.current.contains(event.target as Node))setOpen(false);};
    document.addEventListener("pointerdown",outside);
    document.addEventListener("focusin",outside);
    return()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener("focusin",outside);};
  },[expanded,compact]);
  useEffect(()=>{
    if(!expanded)return;
    const element=list.current?.querySelector<HTMLElement>(`[data-choice-index="${active}"]`);
    if(element&&list.current){
      const optionRect=element.getBoundingClientRect(),listRect=list.current.getBoundingClientRect();
      if(optionRect.top<listRect.top)list.current.scrollTop+=optionRect.top-listRect.top;
      else if(optionRect.bottom>listRect.bottom)list.current.scrollTop+=optionRect.bottom-listRect.bottom;
    }
  },[expanded,active]);

  function show(){if(disabled)return;setFilter("");setHighlight(Math.max(0,options.findIndex(option=>option.value===value)));setOpen(true);}
  function close(restoreFocus=false){setOpen(false);if(restoreFocus)trigger.current?.focus();}
  function choose(option:LocationOption){close(true);if(option.value!==value)onChange(option.value);}
  function clear(){close();setFilter("");onChange("");trigger.current?.focus();}
  function key(event:KeyboardEvent){
    if(event.key==="Escape"){event.preventDefault();event.stopPropagation();close(true);}
    if(event.key==="ArrowDown"){event.preventDefault();setHighlight(Math.max(0,Math.min(active+1,choices.length-1)));}
    if(event.key==="ArrowUp"){event.preventDefault();setHighlight(Math.max(0,active-1));}
    if(event.key==="Enter"){
      event.preventDefault();event.stopPropagation();
      if(choices[active])choose(choices[active]);
    }
  }

  const choicesPanel=<>
      <div className="p-2.5 border-b border-slate-100">
        <div className="flex items-center gap-2 rounded-lg border border-slate-200 focus-within:border-blue-400 bg-slate-50 px-2.5 min-h-11 xl:min-h-9">
          <Search className="size-4 shrink-0 text-slate-400" aria-hidden="true"/>
          <input ref={input} aria-label={label+" ara"} aria-controls={listId} aria-activedescendant={choices.length?id+"-option-"+active:undefined} className="w-full min-w-0 text-sm outline-none bg-transparent text-slate-900 placeholder:text-slate-400" value={filter} maxLength={120} placeholder={label+" ara…"} autoComplete="off" onChange={event=>{setFilter(event.target.value);setHighlight(0);}} onKeyDown={key}/>
          {!!filter&&<button type="button" aria-label="Arama metnini temizle" onClick={()=>{setFilter("");setHighlight(0);input.current?.focus();}} className="shrink-0 size-6 grid place-items-center rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200"><X className="size-3.5"/></button>}
        </div>
      </div>
      {loading?<div className="p-4 text-xs text-slate-500 flex items-center gap-2"><Loader2 className="size-4 animate-spin text-blue-500"/>Bölge listesi yükleniyor…</div>:<>
        <div className="flex items-center justify-between px-3.5 pt-2.5 pb-1.5 text-[11px] font-medium text-slate-400"><span>{matches.length?`${matches.length} sonuç`:"Seçenekler"}</span>{value&&<span className="text-blue-600">1 seçili</span>}</div>
        <div ref={list} id={listId} role="listbox" aria-label={label+" seçenekleri"} className="max-h-[45dvh] overflow-y-auto overscroll-contain p-1.5 pt-0 xl:max-h-[min(15rem,40vh)]">
          {choices.map((option,index)=>{
            const checked=option.value===value,isCustom=option===custom;
            return <button key={(isCustom?"manual-":"option-")+option.value} id={id+"-option-"+index} role="option" aria-selected={checked} data-choice-index={index} type="button" tabIndex={-1} onMouseEnter={()=>setHighlight(index)} onClick={()=>choose(option)} className={"flex items-center justify-between gap-2 w-full min-w-0 px-3 py-2.5 rounded-lg text-left text-sm leading-5 "+(checked?"bg-blue-50 text-blue-700 font-medium":index===active?"bg-slate-100 text-slate-900":"text-slate-700 hover:bg-slate-50")}>
              <span className="flex items-center min-w-0 gap-2">{isCustom&&<Plus className="size-4 shrink-0 text-blue-600"/>}<span className="break-words">{isCustom?`“${option.label}” olarak kullan`:option.label}</span></span>{checked&&<Check className="size-4 shrink-0 text-blue-600" aria-hidden="true"/>}
            </button>;
          })}
          {!choices.length&&<p role="status" className="px-3 py-3 text-xs leading-5 text-slate-500">{manual&&!typed?"Bölge adını yazarak devam edebilirsiniz.":"Eşleşen bölge bulunamadı."}</p>}
        </div>
        {error&&<div className="border-t border-slate-100 px-3 py-2.5 text-xs text-amber-700 flex flex-wrap items-center gap-2"><span className="flex-1 min-w-0">{error}</span>{retry&&<button type="button" onClick={retry} className="font-medium text-blue-700 hover:underline">Tekrar yükle</button>}</div>}
      </>}
  </>;

  return <div ref={root} className="relative min-w-0 grid gap-1.5">
    <label id={id+"-label"} htmlFor={fieldId} className="text-sm font-medium text-slate-700 leading-5">{label}{optional&&<span className="ml-1.5 text-xs font-normal text-slate-400">(isteğe bağlı)</span>}</label>
    <div className={"flex min-w-0 items-center min-h-12 xl:h-11 xl:min-h-11 rounded-xl border bg-white transition-colors focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-100 "+(disabled?"bg-slate-50 border-slate-200 opacity-60 cursor-not-allowed":expanded?"border-blue-400 ring-2 ring-blue-100":"border-slate-200 hover:border-slate-300") }>
      <button ref={trigger} id={fieldId} type="button" role="combobox" aria-labelledby={id+"-label"} aria-expanded={expanded} aria-controls={expanded?listId:undefined} aria-haspopup={compact?"dialog":"listbox"} aria-disabled={disabled} disabled={disabled}
        onClick={()=>expanded?close():show()} onKeyDown={event=>{if(event.key==="ArrowDown"||event.key==="ArrowUp"){event.preventDefault();show();}else if(event.key==="Escape"&&expanded){event.preventDefault();close();}}}
        className="flex flex-1 min-w-0 h-full items-center gap-2.5 rounded-l-xl px-3 text-left text-sm outline-none disabled:cursor-not-allowed">
        <span aria-hidden="true" className={"shrink-0 "+(value?"text-blue-600":"text-slate-400")}>{icon||<MapPin className="size-4"/>}</span>
        <span className={"flex-1 truncate "+(value?"font-medium text-slate-900":"font-normal text-slate-400")}>{selected?.label||value||(loading?"Yükleniyor…":placeholder)}</span>
        <ChevronDown className="size-4 shrink-0 text-slate-500 xl:hidden" aria-hidden="true"/>
      </button>
      {value&&<button type="button" disabled={disabled} onClick={clear} aria-label={clearLabel} title={clearLabel} className="shrink-0 grid place-items-center size-11 xl:size-7 xl:mx-0.5 rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:cursor-not-allowed"><X className="size-4 xl:size-3.5" aria-hidden="true"/></button>}
      <button type="button" tabIndex={-1} disabled={disabled} onClick={()=>expanded?close():show()} aria-label={label+" listesini "+(expanded?"kapat":"aç")} className="hidden xl:grid h-6 w-9 shrink-0 border-l border-slate-100 text-slate-400 hover:text-slate-700 place-items-center disabled:cursor-not-allowed"><ChevronDown className={"size-4 transition-transform "+(expanded?"rotate-180 text-blue-600":"")} aria-hidden="true"/></button>
    </div>
    {compact?<Dialog open={expanded} onOpenChange={next=>{if(next)show();else close();}}>
      <DialogContent onOpenAutoFocus={event=>{event.preventDefault();(event.currentTarget as HTMLElement|null)?.focus();}} onCloseAutoFocus={event=>{event.preventDefault();trigger.current?.focus();}}>
        <DialogHeader><DialogTitle>{label}</DialogTitle><DialogDescription>Bölgeyi arayın veya listeden seçin.</DialogDescription></DialogHeader>
        {choicesPanel}
      </DialogContent>
    </Dialog>:expanded&&<div className="absolute top-full inset-x-0 z-40 mt-1.5 rounded-xl border border-slate-200 bg-white shadow-lg shadow-slate-900/10 overflow-hidden">{choicesPanel}</div>}
  </div>;
}
