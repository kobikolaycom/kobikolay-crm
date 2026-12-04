import Link from "next/link";
import {
  AlertCircle, ArrowRight, ArrowUpRight, Building2, CalendarDays, CheckCircle2,
  ChevronRight, ClipboardList, Clock3, Mail, PhoneCall, Send, StickyNote,
  Target, TrendingUp, UserRound, Users, type LucideIcon,
} from "lucide-react";
import { agencyFocusLabels, type AgencyFocus } from "@/lib/agency-list-params";
import { callLabels, mailStateLabels, turkeyDate } from "@/lib/agency-labels";
import { calendarDayLabel, calendarHref } from "@/lib/calendar-params";
import { reportHref, statusLabels, typeLabels } from "@/lib/report-params";
import type { OperationRow } from "@/services/category-report";
import { AGENDA_PREVIEW_SIZE, dashboardStageLabels, dashboardStages, type DashboardStage, type DashboardStaff, type DashboardSummary, type DashboardTask, type DashboardTeamTask } from "@/services/dashboard-operations";

const fmt = (n:number) => n.toLocaleString("tr-TR");
const percent = (n:number,total:number) => total ? n / total * 100 : 0;
const percentText = (n:number,total:number) => "%" + percent(n,total).toLocaleString("tr-TR",{maximumFractionDigits:1});
const panel = "min-w-0 rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden";
const linkStyle = "inline-flex min-h-11 shrink-0 items-center gap-1.5 text-sm font-semibold text-blue-700 hover:underline focus-visible:ring-2 focus-visible:ring-blue-400 rounded-lg";
const stagesColor:Record<DashboardStage,string> = {
  NEW:"bg-slate-400",CONTACTED:"bg-sky-500",INTERESTED:"bg-blue-500",DEMO_PLANNED:"bg-violet-500",OFFERED:"bg-amber-500",
  CUSTOMER:"bg-emerald-500",NEGATIVE:"bg-rose-400",unset:"bg-slate-300",
};
const focusHref = (categoryId:string,focus:AgencyFocus) => "/agents?"+new URLSearchParams({categoryId,focus,view:"sales"});
const stageHref = (categoryId:string,stage:DashboardStage) => "/agents?"+new URLSearchParams({categoryId,salesStage:stage,view:"sales"});
const agencyHref = (id:string) => "/agents/"+encodeURIComponent(id);

function MetricCard({label,value,metric,icon:Icon,color,children,href}:{
  label:string;value:number;metric:string;icon:LucideIcon;color:string;children:React.ReactNode;href?:string;
}) {
  const card = <>
    <div className="flex min-w-0 items-start justify-between gap-2">
      <p className="min-w-0 text-sm font-semibold leading-snug text-slate-600 break-words">{label}</p>
      <span className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${color}`}><Icon size={18} aria-hidden="true" /></span>
    </div>
    <p data-testid={`stat-${metric}`} data-value={value} className="mt-2 text-2xl xl:text-3xl font-bold tracking-tight tabular-nums text-slate-900 break-words">{fmt(value)}</p>
    <div className="mt-2 space-y-1 text-xs leading-relaxed text-slate-500 break-words">{children}</div>
  </>;
  const className = "flex min-w-0 flex-col items-stretch rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-sm min-h-[136px] text-left";
  return href ? <Link href={href} prefetch={false} className={className+" hover:border-blue-300 hover:bg-blue-50/30 focus-visible:ring-2 focus-visible:ring-blue-400"}>{card}</Link> : <div className={className}>{card}</div>;
}

function SectionHeader({icon:Icon,title,description,children}: {icon:LucideIcon;title:string;description?:React.ReactNode;children?:React.ReactNode}) {
  return <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-slate-100 px-4 py-3 sm:px-5 sm:py-4">
    <div className="flex min-w-0 flex-1 items-start gap-2.5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600"><Icon size={18}/></span>
      <div className="min-w-0"><h3 className="text-base font-bold text-slate-900 break-words">{title}</h3>{description&&<p className="text-xs mt-0.5 leading-relaxed text-slate-500 break-words">{description}</p>}</div>
    </div>
    {children}
  </div>;
}

const priorities = [
  {key:"overdue",label:"Gecikmiş görevler",hint:"Süresi geçmiş açık görev bulunan firmalar.",icon:AlertCircle,color:"bg-rose-50 text-rose-700",countColor:"text-rose-700"},
  {key:"today",label:"Bugün takip edilecekler",hint:"Bugüne planlanmış açık görev veya hatırlatıcı.",icon:Clock3,color:"bg-amber-50 text-amber-700",countColor:"text-amber-700"},
  {key:"positive",label:"Olumlu, takip bekliyor",hint:"Son araması olumlu, açık görevi bulunan firmalar.",icon:CheckCircle2,color:"bg-emerald-50 text-emerald-700",countColor:"text-emerald-700"},
  {key:"uncontacted",label:"Arama / mail kaydı yok",hint:"Henüz arama veya kabul edilmiş e-posta kaydı yok.",icon:Target,color:"bg-blue-50 text-blue-700",countColor:"text-blue-700"},
] as const;

function PriorityPanel({categoryId,summary}:{categoryId:string;summary:DashboardSummary}) {
  return <section className={panel} data-testid="dashboard-priorities">
    <SectionHeader icon={Target} title="Öncelikli işler" description="Bugün hangi firmalara odaklanmalı?" />
    <div className="divide-y divide-slate-100">
      {priorities.map(({key,label,hint,icon:Icon,color,countColor})=><Link key={key} href={focusHref(categoryId,key)} prefetch={false}
        className="group flex min-w-0 items-center gap-3 px-4 py-4 sm:px-5 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-400"
        data-testid={`priority-${key}`} data-value={summary.priority[key]}>
        <div className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${color}`}><Icon size={19}/></div>
        <div className="min-w-0 flex-1"><h4 className="text-sm font-semibold leading-snug text-slate-800 break-words">{label}</h4><p className="mt-1 text-xs leading-relaxed text-slate-500 break-words">{hint}</p></div>
        <div className="shrink-0 text-right"><p className={`text-xl font-bold tabular-nums ${countColor}`}>{fmt(summary.priority[key])}</p><span className="text-[11px] text-slate-500">firma</span></div>
        <ChevronRight size={16} className="shrink-0 text-slate-400 group-hover:text-blue-700" aria-hidden="true" />
      </Link>)}
    </div>
    <p className="border-t border-slate-100 px-4 py-3 sm:px-5 text-xs leading-relaxed text-slate-500">Öncelikler firma bazındadır. Bir firma birden fazla öncelikte yer alabilir.</p>
  </section>;
}

function ProgressPanel({categoryId,summary}:{categoryId:string;summary:DashboardSummary}) {
  const progress = percent(summary.worked,summary.totalAgencies);
  const details = [
    {label:agencyFocusLabels.worked,count:summary.worked,href:focusHref(categoryId,"worked"),color:"text-blue-700"},
    {label:agencyFocusLabels.reached,count:summary.reached,href:focusHref(categoryId,"reached"),color:"text-emerald-700"},
    {label:agencyFocusLabels.untouched,count:summary.untouched,href:focusHref(categoryId,"untouched"),color:"text-slate-700"},
    {label:"Müşteri · "+percentText(summary.customers,summary.totalAgencies),count:summary.customers,href:stageHref(categoryId,"CUSTOMER"),color:"text-emerald-700"},
  ];
  return <section className={panel} data-testid="dashboard-progress">
    <SectionHeader icon={TrendingUp} title="Kategori ilerlemesi" description="Bir firmanın kaydı, ilk işleminden müşteriye kadar." />
    <div className="px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div><p className="text-xs font-semibold text-slate-500">İşlem görmüş firma oranı</p><p data-testid="dashboard-processed-percentage" className="mt-1 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">{percentText(summary.worked,summary.totalAgencies)}</p></div>
        <p className="text-xs font-medium text-slate-500">{fmt(summary.worked)} / {fmt(summary.totalAgencies)} firma</p>
      </div>
      <div role="progressbar" aria-label="İşlem görmüş firma oranı" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress*10)/10}
        className="mt-3 h-2.5 rounded-full bg-slate-100 overflow-hidden">
        <div className="h-full rounded-full bg-blue-600" style={{width:`${progress}%`}}/>
      </div>
      <div className="mt-4 grid grid-cols-2 xl:grid-cols-4 gap-2">{details.map(item=><Link href={item.href} prefetch={false} key={item.label} className="group flex min-w-0 flex-col items-start rounded-xl bg-slate-50 border border-transparent px-2.5 py-2.5 hover:border-blue-200 focus-visible:ring-2 focus-visible:ring-blue-400">
        <p className={`text-lg font-bold tabular-nums ${item.color}`}>{fmt(item.count)}</p>
        <p className="text-xs text-slate-600 leading-snug break-words mt-0.5">{item.label} <ArrowUpRight size={11} className="inline-block text-slate-400 group-hover:text-blue-700"/></p>
      </Link>)}</div>
      <p className="mt-3 text-[11px] text-slate-500 leading-relaxed">İşlem: arama, görev, not, mail veya Yeni dışındaki bir satış aşaması. Telefonla ulaşılan: Ulaşıldı, İyi veya Olumsuz görüşme sonucu olan firma.</p>
    </div>
    <div className="border-t border-slate-100 px-4 py-4 sm:px-5">
      <div className="flex items-center justify-between gap-2 mb-3"><h4 className="text-sm font-bold text-slate-800">Satış aşamaları</h4><span className="text-xs text-slate-500">{fmt(summary.totalAgencies)} firma</span></div>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100 gap-px" aria-label="Satış aşamalarına göre firma dağılımı">
        {dashboardStages.map(stage=>summary.stages[stage]>0&&<div key={stage} className={stagesColor[stage]} style={{width:`${percent(summary.stages[stage],summary.totalAgencies)}%`}} title={`${dashboardStageLabels[stage]}: ${fmt(summary.stages[stage])}`}/>)}
      </div>
      <div className="mt-3 grid gap-0.5 sm:grid-cols-2 sm:gap-x-4">
        {dashboardStages.map(stage=><Link prefetch={false} key={stage} href={stageHref(categoryId,stage)}
          data-testid={`dashboard-stage-${stage}`} data-value={summary.stages[stage]}
          className="group flex min-h-11 xl:min-h-9 min-w-0 items-center justify-between gap-1.5 rounded-lg px-1 py-1.5 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-blue-400">
          <span className="flex min-w-0 items-center gap-2 text-xs sm:text-[13px] text-slate-600"><span className={`h-2.5 w-2.5 shrink-0 rounded-full ${stagesColor[stage]}`}/><span className="break-words">{dashboardStageLabels[stage]}</span></span>
          <span className="shrink-0 text-sm tabular-nums font-semibold text-slate-800">{fmt(summary.stages[stage])}<ChevronRight size={13} className="inline text-slate-400 group-hover:text-blue-600 ml-1"/></span>
        </Link>)}
      </div>
    </div>
  </section>;
}

function StaffPanel({staff}:{staff:DashboardStaff[]}) {
  return <section className={panel} data-testid="dashboard-staff">
    <SectionHeader icon={Users} title="Bugünkü ekip faaliyetleri" description="Günlük işlemler ve açık görevler" />
    {!staff.length?<p className="p-6 text-sm text-slate-500 text-center">Bu kategori için personel bulunmuyor.</p>:<>
      <div className="hidden sm:block overflow-x-auto">
        <table className="w-full min-w-[380px] border-collapse text-xs" aria-label="Bugünkü ekip faaliyetleri">
          <thead className="bg-slate-50 text-slate-500"><tr><th scope="col" className="text-left px-4 py-3 font-medium">Personel</th>{["Arama","Mail","Olumlu","Açık görev"].map(label=><th key={label} scope="col" className="text-right px-2 py-3 font-medium last:pr-4">{label}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">{staff.map(person=><tr key={person.id??"unknown"} data-testid="dashboard-staff-row" className="text-slate-700">
            <th scope="row" className="max-w-[180px] px-4 py-3 font-semibold text-left break-words"><span className="inline-flex gap-2 items-start"><UserRound size={15} className="mt-0.5 text-slate-400 shrink-0"/><span>{person.name}</span></span></th>
            {[person.calls,person.sent,person.positive,person.pending].map((n,i)=><td key={i} className={`text-right px-2 py-3 tabular-nums last:pr-4 ${i===2&&n>0?"font-semibold text-emerald-700":""}`}>{fmt(n)}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
      <div className="sm:hidden divide-y divide-slate-100">{staff.map(person=><div key={person.id??"unknown"} data-testid="dashboard-staff-row-mobile" className="p-4">
        <p className="flex gap-2 items-center text-sm font-semibold text-slate-800 break-words"><UserRound size={16} className="text-slate-400 shrink-0"/>{person.name}</p>
        <div className="grid grid-cols-4 gap-1 mt-3">{[["Arama",person.calls],["Mail",person.sent],["Olumlu",person.positive],["Açık görev",person.pending]].map(([label,n])=><div key={label} className="min-w-0 rounded-lg bg-slate-50 px-1.5 py-2 text-center"><p className="text-sm font-bold tabular-nums text-slate-800">{fmt(Number(n))}</p><p className="text-[10px] leading-snug break-words text-slate-500">{label}</p></div>)}</div>
      </div>)}</div>
    </>}
    <p className="border-t border-slate-100 px-4 sm:px-5 py-3 text-xs leading-relaxed text-slate-500">Arama, mail ve olumlu görüşme bugüne aittir. Açık görev, personele atanmış tüm bekleyen görevleri kapsar.</p>
  </section>;
}

function TodayAgenda({categoryId,summary,agenda}:{categoryId:string;summary:DashboardSummary;agenda:DashboardTask[]}) {
  const groups = [
    {status:"PENDING",label:"Bekleyen",total:summary.dueToday,color:"bg-amber-50 text-amber-800",icon:Clock3},
    {status:"COMPLETED",label:"Tamamlanan",total:summary.completedToday,color:"bg-emerald-50 text-emerald-700",icon:CheckCircle2},
    {status:"CANCELLED",label:"İptal edilen",total:summary.cancelledToday,color:"bg-slate-100 text-slate-600",icon:AlertCircle},
  ] as const;
  const calendar = calendarHref(categoryId,{month:summary.day.slice(0,7),day:summary.day,kind:"all",page:1});
  return <section className={panel} data-testid="dashboard-agenda">
    <SectionHeader icon={CalendarDays} title="Bugünkü görevlerim" description={calendarDayLabel(summary.day)}>
      <Link href={calendar} prefetch={false} className={linkStyle}>Takvim <ArrowRight size={14}/></Link>
    </SectionHeader>
    {summary.dueToday+summary.completedToday+summary.cancelledToday===0?<div className="px-5 py-8 text-center"><CalendarDays size={25} className="mx-auto text-slate-400 mb-2"/><p className="text-sm font-semibold text-slate-600">Bugün için planlanmış görev yok</p><p className="text-xs text-slate-500 mt-1">Diğer günleri takvimden görebilirsin.</p></div>:
      <div className="divide-y divide-slate-100">{groups.filter(group=>group.status!=="CANCELLED"||group.total>0).map(group=>{
        const entries=agenda.filter(task=>task.status===group.status);
        return <div key={group.status} className="px-4 py-3 sm:px-5" data-testid={`dashboard-agenda-${group.status}`} data-total={group.total}>
          <div className="flex items-center gap-2 text-xs font-semibold mb-1"><span className={`inline-flex gap-1.5 items-center rounded-full px-2 py-1 ${group.color}`}><group.icon size={13}/>{group.label}</span><span className="ml-auto tabular-nums text-slate-600">{fmt(group.total)} görev</span></div>
          {entries.map(task=><Link key={task.id} prefetch={false} href={agencyHref(task.agencyId)} data-testid="report-task" className="group flex min-w-0 items-start gap-2 py-2.5 min-h-11 rounded-lg hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-blue-400">
            <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-slate-800 break-words">{task.companyName}</p><p className="line-clamp-2 text-xs mt-0.5 leading-relaxed text-slate-600 break-words">{task.content}</p><p className="mt-1 text-[11px] text-slate-500 break-words">{typeLabels[task.type]} · {task.assignedName||"Personel adı yok"}</p></div><ArrowUpRight size={15} className="mt-0.5 shrink-0 text-slate-400 group-hover:text-blue-600"/>
          </Link>)}
          {!entries.length&&<p className="text-xs text-slate-500 py-2">Yok</p>}
          {group.total>AGENDA_PREVIEW_SIZE&&<Link href={calendar} prefetch={false} className="text-xs font-semibold text-blue-700 inline-flex min-h-11 items-center gap-1">+{fmt(group.total-entries.length)} diğer görev <ArrowRight size={13}/></Link>}
        </div>;
      })}</div>}
  </section>;
}

function TeamTasks({categoryId,tasks}:{categoryId:string;tasks:DashboardTeamTask[]}) {
  return <section className={panel} data-testid="dashboard-team-tasks">
    <SectionHeader icon={Users} title="Ekip görevleri" description="Diğer personele atanan görevler · yönetici görünümü">
      <Link href={reportHref("/activities",categoryId,{type:"TASK_ASSIGNMENT"})} prefetch={false} className={linkStyle}>Görev geçmişi <ArrowRight size={14}/></Link>
    </SectionHeader>
    {!tasks.length?<p className="p-6 text-center text-sm text-slate-500">Diğer personele atanmış görev yok.</p>:<div className="divide-y divide-slate-100">
      {tasks.map(task=><Link href={agencyHref(task.agencyId)} prefetch={false} key={task.id} data-testid="dashboard-team-task" className="flex items-start gap-3 px-4 py-3 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-400">
        <div className="min-w-0 flex-1"><div className="flex flex-wrap gap-2 items-center"><span className="font-semibold text-sm text-slate-800 break-words">{task.companyName}</span><span className={`rounded-md px-2 py-1 text-xs ${task.status==="PENDING"?"bg-amber-50 text-amber-700":task.status==="COMPLETED"?"bg-emerald-50 text-emerald-700":"bg-slate-100 text-slate-600"}`}>{statusLabels[task.status]}</span></div>
          <p className="mt-1 text-sm break-words text-slate-700">{task.content}</p>
          <p className="mt-1 text-xs break-words text-slate-500">Atayan: {task.creatorName||"—"} · Atanan: {task.assignedName||"—"}{task.dueDate?" · Son tarih: "+turkeyDate(task.dueDate):""}</p></div><ArrowUpRight size={15} className="mt-1 shrink-0 text-slate-400"/>
      </Link>)}
    </div>}
    {tasks.length>0&&<div className="border-t px-4 py-2 text-xs text-slate-500 flex flex-wrap justify-between items-center gap-2"><span>{fmt(tasks.length)} / {fmt(tasks[0].total)} görev ve hatırlatıcı</span><Link href={reportHref("/activities",categoryId,{type:"SELF_REMINDER"})} prefetch={false} className={linkStyle}>Hatırlatıcı geçmişi <ArrowRight size={14}/></Link></div>}
  </section>;
}

const operationIcons:Record<OperationRow["type"],{icon:LucideIcon;color:string}> = {
  CALL_LOG:{icon:PhoneCall,color:"bg-blue-50 text-blue-700"},TASK_ASSIGNMENT:{icon:ClipboardList,color:"bg-amber-50 text-amber-700"},
  SELF_REMINDER:{icon:Clock3,color:"bg-violet-50 text-violet-700"},MANUAL_NOTE:{icon:StickyNote,color:"bg-emerald-50 text-emerald-700"},EMAIL:{icon:Mail,color:"bg-slate-100 text-slate-600"},
};
function RecentOperations({categoryId,total,rows}:{categoryId:string;total:number;rows:OperationRow[]}) {
  return <section className={panel} data-testid="dashboard-recent">
    <SectionHeader icon={ClipboardList} title="Son işlemler" description={<span data-testid="report-total" data-total={total}>{fmt(total)} işlem · Son {rows.length} kayıt</span>}>
      <Link prefetch={false} href={reportHref("/activities",categoryId)} className={linkStyle}>Tüm işlemler <ArrowRight size={14}/></Link>
    </SectionHeader>
    {!rows.length?<p className="p-8 text-center text-sm text-slate-500">Bu kategori için henüz işlem kaydı yok.</p>:
      <div className="divide-y divide-slate-100">{rows.map(row=>{
        const {icon:Icon,color}=operationIcons[row.type];
        const outcome=row.type==="CALL_LOG"?callLabels[row.callStatus||"unknown"] || callLabels.unknown:row.type==="EMAIL"?(mailStateLabels[row.status]||statusLabels[row.status]||row.status):row.type==="MANUAL_NOTE"?null:statusLabels[row.status]||row.status;
        const time=new Date(row.createdAt).toLocaleTimeString("tr-TR",{timeZone:"Europe/Istanbul",hour:"2-digit",minute:"2-digit"});
        return <Link key={row.source+row.id} prefetch={false} href={agencyHref(row.agencyId)} data-testid="report-operation-row" data-category-id={row.categoryId}
          className="group grid grid-cols-[auto_minmax(0,1fr)_auto] gap-3 px-4 py-3 sm:px-5 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-400">
          <span className={`flex size-10 items-center justify-center rounded-xl ${color}`}><Icon size={18}/></span>
          <div className="min-w-0"><div className="flex flex-wrap gap-x-2 gap-y-1 items-center"><span className="font-semibold text-sm text-slate-800 break-words">{row.companyName}</span><span className="text-[11px] font-semibold text-slate-500">{row.type==="CALL_LOG"?"Arama":typeLabels[row.type]}</span>{outcome&&<span className="rounded-md px-1.5 py-0.5 bg-slate-100 text-[11px] text-slate-600 font-medium">{outcome}</span>}</div>
            <p className="text-xs sm:text-sm line-clamp-2 leading-relaxed mt-1 text-slate-600 break-words">{row.content}</p><p className="text-[11px] mt-1 text-slate-500 break-words">{row.actorName||"Personel kaydedilmemiş"}{(row.type==="TASK_ASSIGNMENT"||row.type==="SELF_REMINDER")&&" → "+(row.assignedName||"Atanmamış")}</p></div>
          <div className="text-right text-[11px] text-slate-500 tabular-nums shrink-0"><span className="block font-semibold text-xs text-slate-700">{time}</span><span>{turkeyDate(row.createdAt)}</span><ArrowUpRight size={14} className="ml-auto mt-1.5 text-slate-400 group-hover:text-blue-600"/></div>
        </Link>;
      })}</div>}
  </section>;
}

export function DashboardOverview({categoryId,summary,staff,agenda,teamTasks,totalOperations,recentOperations}:{
  categoryId:string;summary:DashboardSummary;staff:DashboardStaff[];agenda:DashboardTask[];teamTasks?:DashboardTeamTask[];totalOperations:number;recentOperations:OperationRow[];
}) {
  return <div className="min-w-0 space-y-4 xl:space-y-5">
    <section className="grid grid-cols-1 min-[375px]:grid-cols-2 xl:grid-cols-4 gap-3" data-testid="dashboard-stats" aria-label="Bugünkü kategori özeti">
      <MetricCard label="Toplam işletme" value={summary.totalAgencies} metric="totalAgencies" icon={Building2} color="bg-blue-50 text-blue-700" href={"/agents?"+new URLSearchParams({categoryId})}>
        <p><strong className="text-slate-700">{fmt(summary.worked)}</strong> işlem görmüş</p><p>Bugün <strong className="text-slate-700">{fmt(summary.newToday)}</strong> yeni kayıt</p>
      </MetricCard>
      <MetricCard label="Bugünkü aramalar" value={summary.callsToday} metric="callsToday" icon={PhoneCall} color="bg-indigo-50 text-indigo-700" href={reportHref("/activities",categoryId,{period:"today",type:"CALL_LOG"})}>
        <p><strong className="text-emerald-700">{fmt(summary.positiveToday)}</strong> olumlu görüşme</p><p>Bugün · tüm arama sonuçları</p>
      </MetricCard>
      <MetricCard label="Bugünkü e-posta" value={summary.sentToday} metric="sentToday" icon={Send} color="bg-emerald-50 text-emerald-700">
        <p>SMTP tarafından kabul edilen</p><p title="Kategori limitidir; genel ve hesap limitleri ile gönderim durumu ayrıca geçerlidir."><strong className="text-slate-700">{fmt(summary.categoryRemaining)}</strong> / {fmt(summary.categoryLimit)} kategori kotası kaldı</p>
      </MetricCard>
      <MetricCard label="Bekleyen görevlerim" value={summary.pendingTasks} metric="pendingTasks" icon={ClipboardList} color="bg-amber-50 text-amber-700" href={focusHref(categoryId,"openTasks")}>
        <p><strong className={summary.overdueTasks?"text-rose-700":"text-slate-700"}>{fmt(summary.overdueTasks)}</strong> gecikmiş · <strong className="text-amber-700">{fmt(summary.dueToday)}</strong> bugün</p><p>{fmt(summary.priority.openTasks)} firmada bana atanmış görev</p>
      </MetricCard>
    </section>
    <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <PriorityPanel categoryId={categoryId} summary={summary}/><ProgressPanel categoryId={categoryId} summary={summary}/>
    </div>
    <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2"><StaffPanel staff={staff}/><TodayAgenda categoryId={categoryId} summary={summary} agenda={agenda}/></div>
    {teamTasks&&<TeamTasks categoryId={categoryId} tasks={teamTasks}/>}
    <RecentOperations categoryId={categoryId} total={totalOperations} rows={recentOperations}/>
  </div>;
}
