"use client";

import { AlertCircle,CalendarDays,CheckCircle2,ChevronDown,MailCheck,UsersRound } from "lucide-react";
import { mailingNumber,type MailingPreview } from "./mailing-composer-state";

function displayDate(value:string){
  const [year,month,day]=value.split("-");
  return year&&month&&day?day+"."+month+"."+year:value;
}

export function MailingRecipientPreview({preview}:{preview:MailingPreview}){
  const remaining=Math.max(0,preview.recipientCount-preview.today);
  return <section aria-label="Alıcı önizlemesi" className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><UsersRound className="size-4 text-blue-600" aria-hidden="true"/>Alıcı önizlemesi</h3>
      <span className="text-xs text-slate-500">{mailingNumber(preview.selectedCount)} seçili firma incelendi</span>
    </div>
    <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-3">
      {[
        {label:"Geçerli e-posta adresli firma",value:preview.validEmailCount,tone:"text-slate-900"},
        {label:"Gönderime uygun",value:preview.recipientCount,tone:"text-emerald-700"},
        {label:"Atlanacak",value:preview.warningCount,tone:preview.warningCount?"text-amber-800":"text-slate-900"},
      ].map(stat=><div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-3 min-[420px]:block" key={stat.label}>
        <p className="text-xs leading-snug text-slate-500">{stat.label}</p>
        <p className={"text-xl font-semibold tabular-nums min-[420px]:mt-2 "+stat.tone}>{mailingNumber(stat.value)}</p>
      </div>)}
    </div>
    <p className="text-xs leading-relaxed text-slate-500">E-posta adresinin biçimsel geçerliliği ve gönderim uygunluğu ayrı değerlendirilir. Ret, tekrar gönderim ve diğer kontroller uygulanır.</p>
    {preview.recipientCount>0&&<div className="rounded-lg border border-blue-100 bg-blue-50 p-3 sm:p-4">
      <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><CheckCircle2 className="size-4 text-blue-600" aria-hidden="true"/>Onaylanacak gönderim özeti</h4>
      <dl className="mt-3 grid grid-cols-[76px_minmax(0,1fr)] gap-x-2 gap-y-2.5 text-sm sm:grid-cols-[115px_minmax(0,1fr)]">
        {[
          ["Kategori",preview.categoryName],["Şablon",preview.templateName],["Gönderici",preview.senderLabel],["Alıcı sayısı",mailingNumber(preview.recipientCount)],
        ].map(([label,value])=><div className="contents" key={label}><dt className="text-slate-500">{label}</dt><dd className="min-w-0 break-words font-medium text-slate-800">{value}</dd></div>)}
      </dl>
    </div>}
    {preview.recipientCount>0&&<>
      <details className="rounded-lg border bg-white">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-3 text-sm font-medium text-slate-700 [&::-webkit-details-marker]:hidden">
          <span className="flex items-center gap-2"><MailCheck className="size-4 text-emerald-600" aria-hidden="true"/>Uygun alıcılar <span className="text-xs text-slate-500">({mailingNumber(preview.recipientCount)})</span></span><ChevronDown className="size-4 text-slate-400" aria-hidden="true"/>
        </summary>
        <div className="border-t px-3 pb-2">
          {preview.recipientCount>preview.recipients.length&&<p className="py-2 text-xs text-slate-500">İlk {preview.recipients.length} alıcı gösteriliyor.</p>}
          <ul className="max-h-44 divide-y divide-slate-100 overflow-y-auto">{preview.recipients.map(recipient=><li key={recipient.id} className="flex flex-col gap-0.5 py-2 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-3">
            <span className="min-w-0 break-words font-medium text-slate-800">{recipient.companyName}</span><span className="min-w-0 break-all text-xs text-slate-500">{recipient.email}</span>
          </li>)}</ul>
        </div>
      </details>
      <div className="rounded-lg border bg-white p-3 sm:p-4">
        <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><CalendarDays className="size-4 text-blue-600" aria-hidden="true"/>Gönderim planı</h4>
        <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
          <div><dt className="text-xs text-slate-500">Bugün planlanan</dt><dd className="mt-1 font-semibold tabular-nums text-slate-900">{mailingNumber(preview.today)}</dd></div>
          <div><dt className="text-xs text-slate-500">Sonraki günlere kalan</dt><dd className="mt-1 font-semibold tabular-nums text-slate-900">{mailingNumber(remaining)}</dd></div>
        </dl>
        <p className="mt-3 text-xs text-slate-500">Önceden kuyrukta bekleyen: {mailingNumber(preview.backlog)} alıcı.</p>
        {preview.limitReached&&remaining>0&&<p className="mt-2 rounded-md bg-amber-50 p-2.5 text-sm leading-relaxed text-amber-800">Bugünkü limit doldu. Kalan alıcılar uygun gönderim günlerine devredilecek.</p>}
        {preview.schedule.length>0&&<details className="mt-3 border-t pt-3">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium text-blue-700 [&::-webkit-details-marker]:hidden"><span>Tahmini günlük dağılım · {mailingNumber(preview.schedule.length)} gün</span><ChevronDown className="size-4 shrink-0" aria-hidden="true"/></summary>
          <ul className="mt-2 max-h-36 divide-y divide-slate-100 overflow-y-auto text-sm">{preview.schedule.map(day=><li key={day.date} className="flex justify-between gap-3 py-2"><span className="text-slate-600">{displayDate(day.date)}</span><span className="font-medium tabular-nums">{mailingNumber(day.count)} e-posta</span></li>)}</ul>
        </details>}
      </div>
    </>}
    {preview.warningCount>0&&<div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900 sm:p-4">
      <div className="flex items-start gap-2 text-sm font-medium"><AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true"/>{mailingNumber(preview.warningCount)} firma gönderim dışında bırakılacak.</div>
      <details className="ml-6 mt-2 space-y-2 text-xs">
        <summary className="flex cursor-pointer list-none items-center gap-1.5 font-medium underline underline-offset-4 [&::-webkit-details-marker]:hidden">Gerekçeleri göster{preview.warningCount>preview.warnings.length?" (ilk "+preview.warnings.length+")":""}<ChevronDown className="size-3.5 shrink-0" aria-hidden="true"/></summary>
        <ul className="max-h-36 divide-y divide-amber-200/70 overflow-y-auto text-sm">{preview.warnings.map((warning,index)=><li key={index} className="break-words py-2"><span className="font-medium">{warning.name}</span> — {warning.reason}</li>)}</ul>
      </details>
    </div>}
  </section>;
}
