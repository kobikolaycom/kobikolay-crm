"use client";
import type { ReactNode } from "react";
import { ArrowDown,ArrowUp,ArrowUpDown,ChevronLeft,ChevronRight,Ellipsis,Mail,PanelRightOpen,Trash2,Unlink,UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu,DropdownMenuContent,DropdownMenuItem,DropdownMenuSeparator,DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { agencyPageSizes,stageLabels,type AgencyListParams } from "@/lib/agency-list-params";
import { columnLabels,type AgencyColumn } from "@/lib/agency-workspace-preferences";
import { agencyStatusLabels,callLabels,engagementLabels,mailStateLabels,turkeyDate } from "@/lib/agency-labels";
import type { AgencyListRow } from "@/services/agency-list";
import { cn } from "@/lib/utils";
import { focusClass,fmt,selectClass,type WorkspacePermissions,type BulkKind } from "./workspace-types";

const widths:Record<AgencyColumn,number>={business:250,contact:215,email:220,phone:150,mail:135,campaign:185,mailDate:130,delivery:140,opened:126,clicked:126,call:142,callDate:128,representative:130,stage:148,followUp:168,authorized:142,sector:135,activity:130,categories:245,status:110};
const sortKeys:Partial<Record<AgencyColumn,string>>={business:"name",mailDate:"mailDate",callDate:"callDate",representative:"representative",stage:"stage",followUp:"followUp"};
export function StageLabel({value}:{value:string|null|undefined}){
  const tone=value==="CUSTOMER"?"green":value==="NEGATIVE"?"red":value==="OFFERED"||value==="DEMO_PLANNED"?"orange":value==="INTERESTED"||value==="CONTACTED"?"blue":"gray";
  return <StateBadge tone={tone}>{value?stageLabels[value as keyof typeof stageLabels]||"Belirlenmedi":"Belirlenmedi"}</StateBadge>;
}
export function StateBadge({children,tone="gray"}:{children:ReactNode;tone?:"green"|"red"|"orange"|"blue"|"gray"}){
  return <span title={typeof children==="string"?children:undefined} className={cn("inline-block shrink-0 max-w-full truncate rounded-md px-2 py-0.5 text-xs font-medium align-middle",{
    green:"bg-emerald-50 text-emerald-700",red:"bg-red-50 text-red-700",orange:"bg-amber-50 text-amber-800",blue:"bg-blue-50 text-blue-700",gray:"bg-slate-100 text-slate-600",
  }[tone])}>{children}</span>;
}
function Line({value,className}:{value?:string|null;className?:string}){
  return <span className={cn("block truncate",value?"":"text-slate-400",className)} title={value||undefined}>{value||"—"}</span>;
}
function SmallDate({value}:{value?:string|null}){return value?<span className="block truncate text-xs text-slate-500">{turkeyDate(value)}</span>:null;}
function ContactLink({value,type}:{value?:string|null;type:"mailto"|"tel"}){
  return value?<a href={type+":"+(type==="tel"?value.replace(/[^\d+]/g,""):value)} className={cn("block max-w-full truncate rounded text-slate-700 hover:text-blue-700 hover:underline",focusClass)} title={value}>{value}</a>:<span className="text-slate-400">—</span>;
}
function MailBadge({row,delivery=false}:{row:AgencyListRow;delivery?:boolean}){
  const state=row.mailStatus||"none";
  const label=delivery?(mailStateLabels[state]||"Bilinmiyor"):(engagementLabels[row.mailInteraction||"no_mail"]||mailStateLabels[state]||"Bilinmiyor");
  const tone=row.isUnsubscribed||["FAILED","ERROR","REJECTED","BOUNCED","COMPLAINT"].includes(state)?"red":state==="SENT"?"green":["PENDING","QUEUED","DISPATCHING"].includes(state)?"orange":"gray";
  return <StateBadge tone={tone}>{label}</StateBadge>;
}
function CallBadge({status}:{status:string|null}){
  return <StateBadge tone={status==="REACHED"||status==="GOOD"?"green":status==="NO_ANSWER"||status==="BUSY"||status==="NORMAL"?"orange":status==="WRONG_NUMBER"||status==="BAD"?"red":"gray"}>{callLabels[status||"none"]||"Sonuç kaydedilmedi"}</StateBadge>;
}

export function AgencyTable({rows,columns,density,filters,total,page,pending,permissions,isSelected,onToggle,onPageToggle,onOpen,onBulk,onMail,onSort,onPage,onSize,onClearFilters,hasFilters}:
  {rows:AgencyListRow[];columns:AgencyColumn[];density:"normal"|"compact";filters:AgencyListParams;total:number;page:number;pending:boolean;permissions:WorkspacePermissions;
    isSelected:(id:string)=>boolean;onToggle:(id:string)=>void;onPageToggle:()=>void;onOpen:(row:AgencyListRow,element?:HTMLElement)=>void;
    onBulk:(kind:BulkKind,row:AgencyListRow)=>void;onMail:(row:AgencyListRow)=>void;onSort:(key:string)=>void;onPage:(page:number)=>void;onSize:(size:number)=>void;onClearFilters:()=>void;hasFilters:boolean}) {
  const all=filters.categoryId==="all";
  const canSelect=Object.values(permissions).some(Boolean);
  const pageSelected=rows.filter(row=>isSelected(row.id)).length;
  const pageChecked=rows.length>0&&pageSelected===rows.length?true:pageSelected>0?"indeterminate":false;
  const pageCount=Math.max(1,Math.ceil(total/filters.take));
  const totalWidth=88+columns.reduce((sum,key)=>sum+widths[key],0);
  function content(key:AgencyColumn,row:AgencyListRow) {
    const contact=row.contacts[0];
    switch(key){
      case "business":return <div className="min-w-0">
        <button className={cn("block max-w-full truncate rounded font-semibold text-slate-900 text-left hover:text-blue-700 hover:underline",focusClass)} title={row.companyName} onClick={e=>onOpen(row,e.currentTarget)}>{row.companyName}</button>
        <span className="block truncate text-xs text-slate-500" title={[row.documentNo,row.province].filter(Boolean).join(" · ")}>{[row.documentNo,row.province].filter(Boolean).join(" · ")||"—"}</span>
      </div>;
      case "contact":return <div className="space-y-0.5"><ContactLink value={contact?.email} type="mailto"/><ContactLink value={contact?.phone} type="tel"/></div>;
      case "email":return <ContactLink value={contact?.email} type="mailto"/>;
      case "phone":return <ContactLink value={contact?.phone} type="tel"/>;
      case "mail":return <div><MailBadge row={row}/><SmallDate value={row.mailDate}/></div>;
      case "delivery":return <MailBadge row={row} delivery/>;
      case "campaign":return <Line value={row.campaignName}/>;
      case "mailDate":return <Line value={row.mailDate?turkeyDate(row.mailDate,true):null}/>;
      case "opened":return <Line value={row.openedAt?turkeyDate(row.openedAt,true):null}/>;
      case "clicked":return <Line value={row.clickedAt?turkeyDate(row.clickedAt,true):null}/>;
      case "call":return <div title={row.callContent||undefined}><CallBadge status={row.callStatus}/><SmallDate value={row.callDate}/></div>;
      case "callDate":return <Line value={row.callDate?turkeyDate(row.callDate,true):null}/>;
      case "representative":return <Line value={row.representativeName||"Atanmamış"} className={!row.representativeName?"text-slate-500":undefined}/>;
      case "stage":return <StageLabel value={row.salesStage}/>;
      case "followUp":return <div><Line value={row.followUp?turkeyDate(row.followUp):null} className={row.followUp?"text-amber-800 font-medium":undefined}/>{row.nextAction&&<Line value={row.nextAction} className="text-xs text-slate-500"/>}</div>;
      case "authorized":return <Line value={row.authorizedPerson}/>;
      case "sector":return <Line value={row.sector}/>;
      case "activity":return <Line value={row.lastActivity?turkeyDate(row.lastActivity,true):null}/>;
      case "status":return <StateBadge tone={row.status==="ACTIVE"?"green":"gray"}>{agencyStatusLabels[row.status||""]||"—"}</StateBadge>;
      case "categories":{
        const names=row.memberships.map(m=>m.name);
        return <div className="flex gap-1 items-center min-w-0" title={names.join(", ")}>{names.length?<><span className="truncate text-xs rounded px-2 py-1 bg-slate-100 text-slate-700">{names[0]}</span>{names.length>1&&<span className="text-xs shrink-0 text-slate-500">+{names.length-1}</span>}</>:<span className="text-slate-400">Kategori yok</span>}</div>;
      }
    }
  }
  return <section aria-label="İşletme listesi" className="min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm md:flex md:h-full md:min-h-0 md:flex-col">
    <div className="relative min-h-[180px] md:flex md:min-h-0 md:flex-1 md:flex-col">
      {pending&&<div className="absolute top-0 left-0 z-40 h-0.5 bg-blue-500 w-full animate-pulse" role="status" aria-label="Liste güncelleniyor"/>}
      <div data-testid="agency-table-scroll" className="overflow-auto max-h-[max(280px,calc(100dvh-235px))] md:max-h-none md:min-h-0 md:flex-1" aria-busy={pending}>
        <table className="w-full border-separate border-spacing-0 text-[13px] leading-5 table-fixed" style={{minWidth:totalWidth}}>
          <colgroup><col style={{width:40}}/>{columns.map(key=><col key={key} style={{width:widths[key]}}/>)}<col style={{width:48}}/></colgroup>
          <thead className="sticky top-0 z-30 bg-slate-50 text-xs font-semibold text-slate-600">
            <tr>
              <th scope="col" className="sticky left-0 z-40 bg-slate-50 border-b border-slate-200 h-10 text-center">
                <Checkbox aria-label="Bu sayfadaki işletmeleri seç" checked={pageChecked} disabled={!rows.length||pending||!canSelect} onCheckedChange={onPageToggle}/>
              </th>
              {columns.map(key=>{
                const sort=sortKeys[key];const current=sort===filters.sortBy;
                return <th scope="col" key={key} aria-sort={sort?(current?(filters.sortOrder==="asc"?"ascending":"descending"):"none"):undefined}
                  className={cn("h-10 border-b border-slate-200 px-3 text-left whitespace-nowrap",key==="business"&&"sm:sticky sm:left-10 sm:z-40 bg-slate-50 border-r border-r-slate-100")}>
                  {sort?<button className={cn("flex items-center gap-1 rounded hover:text-blue-700",focusClass)} onClick={()=>onSort(sort)} disabled={pending}>{columnLabels[key]}{current?(filters.sortOrder==="asc"?<ArrowUp className="size-3"/>:<ArrowDown className="size-3"/>):<ArrowUpDown className="size-3 text-slate-400"/>}</button>:columnLabels[key]}
                </th>;
              })}
              <th scope="col" className="h-10 border-b border-slate-200 px-1 text-center sm:sticky sm:right-0 sm:z-40 bg-slate-50 border-l border-l-slate-100"><span className="sr-only">İşlemler</span><Ellipsis className="size-4 mx-auto"/></th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row=>{
              const checked=isSelected(row.id);
              const sticky=checked?"bg-blue-50 group-hover:bg-blue-100":"bg-white group-hover:bg-slate-50";
              return <tr key={row.id} data-row-id={row.id} data-selected={checked} className={cn("group",checked?"bg-blue-50 hover:bg-blue-100":"hover:bg-slate-50")}>
                <td className={cn("sticky left-0 z-10 border-b border-slate-100 text-center",sticky)}><Checkbox aria-label={row.companyName+" seç"} checked={checked} onCheckedChange={()=>onToggle(row.id)} disabled={pending||!canSelect}/></td>
                {columns.map(key=><td key={key} className={cn("border-b border-slate-100 px-3 align-middle overflow-hidden",density==="compact"?"h-12 py-1":"h-[58px] py-2",
                  key==="business"&&"sm:sticky sm:left-10 sm:z-10 border-r border-r-slate-100",key==="business"&&sticky)}>{content(key,row)}</td>)}
                <td className={cn("border-b border-slate-100 text-center sm:sticky sm:right-0 sm:z-10 border-l border-l-slate-100",sticky)}>
                  <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8 text-slate-600" aria-label={row.companyName+" işlemleri"}><Ellipsis className="size-4"/></Button></DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-48">
                      <DropdownMenuItem onSelect={()=>onOpen(row)}><PanelRightOpen className="mr-2 size-4"/>Detayı aç</DropdownMenuItem>
                      {!all&&permissions.canMail&&<DropdownMenuItem onSelect={()=>onMail(row)}><Mail className="mr-2 size-4"/>Mail gönder</DropdownMenuItem>}
                      {!all&&permissions.canEdit&&<DropdownMenuItem onSelect={()=>onBulk("assign",row)}><UsersRound className="mr-2 size-4"/>Temsilci ata</DropdownMenuItem>}
                      {permissions.canDelete&&<><DropdownMenuSeparator/>{!all&&<DropdownMenuItem onSelect={()=>onBulk("remove",row)}><Unlink className="mr-2 size-4"/>Kategoriden çıkar</DropdownMenuItem>}
                        <DropdownMenuItem className="text-red-700" onSelect={()=>onBulk("delete",row)}><Trash2 className="mr-2 size-4"/>İşletmeyi tamamen sil</DropdownMenuItem></>}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </td>
              </tr>;
            })}
          </tbody>
        </table>
        {!rows.length&&<div className="flex flex-col items-center justify-center px-4 py-16 text-center text-sm">
          <p className="font-medium text-slate-800">{hasFilters?"Bu filtrede kayıt bulunamadı":"Henüz işletme kaydı yok."}</p>
          <p className="mt-1 text-slate-500">{hasFilters?"Aramanızı veya filtreleri değiştirebilirsiniz.":"Yeni işletme ekleyebilir veya Excel içe aktarımı yapabilirsiniz."}</p>
          {hasFilters&&<Button className="mt-3" variant="outline" onClick={onClearFilters}>Filtreleri temizle</Button>}
        </div>}
      </div>
    </div>
    <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-3 sm:px-4 py-2.5 text-xs text-slate-500">
      <span aria-live="polite" data-testid="record-range">{total?fmt((page-1)*filters.take+1)+"–"+fmt(Math.min(page*filters.take,total)):"0"} / {fmt(total)} kayıt</span>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 whitespace-nowrap">Sayfa başına <select className={cn(selectClass,"h-8 w-auto")} value={filters.take} disabled={pending} onChange={e=>onSize(Number(e.target.value))}>{agencyPageSizes.map(size=><option key={size} value={size}>{size}</option>)}</select></label>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" className="size-8" aria-label="Önceki sayfa" disabled={page===1||pending} onClick={()=>onPage(page-1)}><ChevronLeft className="size-4"/></Button>
          <label className="sr-only" htmlFor="page-jump">Sayfa</label>
          <select id="page-jump" className={cn(selectClass,"h-8 w-auto max-w-[105px]")} value={page} disabled={pending} onChange={e=>onPage(Number(e.target.value))}>
            {Array.from({length:pageCount},(_,i)=><option key={i+1} value={i+1}>{i+1} / {pageCount}</option>)}
          </select>
          <Button variant="outline" size="icon" className="size-8" aria-label="Sonraki sayfa" disabled={page>=pageCount||pending} onClick={()=>onPage(page+1)}><ChevronRight className="size-4"/></Button>
        </div>
      </div>
    </footer>
  </section>;
}
