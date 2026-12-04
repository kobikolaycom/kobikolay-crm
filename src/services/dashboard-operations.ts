import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { categoryLimit } from "@/lib/bulk/policy";
import { type AgencyFocus, stageLabels, type SalesStage } from "@/lib/agency-list-params";
import { requireCategoryParameter } from "@/lib/report-params";
import { categoryFocusCtes, localDayBounds } from "./agency-focus";
import { ownedTaskSql } from "@/lib/task-scope";

const { sql } = Prisma;
type ReadDb = Pick<Prisma.TransactionClient, "$queryRaw">;
export type DashboardStage = SalesStage | "unset";
export type DashboardTotals = {
  totalAgencies: number; worked: number; untouched: number; reached: number; uncontacted: number; customers: number;
  newToday: number; callsToday: number; positiveToday: number; sentToday: number;
  pendingTasks: number; overdueTasks: number; dueToday: number; completedToday: number; cancelledToday: number;
  categoryAttempts: number; priority: Record<AgencyFocus,number>; stages: Record<DashboardStage,number>;
};
export type DashboardSummary = DashboardTotals & { day: string; categoryLimit: number; categoryRemaining: number };
export type DashboardStaff = { id: string | null; name: string; calls: number; positive: number; sent: number; pending: number };
export type DashboardTask = {
  id: string; agencyId: string; companyName: string; type: "TASK_ASSIGNMENT" | "SELF_REMINDER";
  status: "PENDING" | "COMPLETED" | "CANCELLED"; content: string; assignedName: string | null; dueDate: string;
};
export type DashboardTeamTask = Omit<DashboardTask,"dueDate"> & {
  dueDate: string | null; creatorName: string | null; total: number;
};
export const dashboardStages = ["NEW","CONTACTED","INTERESTED","DEMO_PLANNED","OFFERED","CUSTOMER","NEGATIVE","unset"] as const satisfies readonly DashboardStage[];
export const dashboardStageLabels: Record<DashboardStage,string> = {...stageLabels,unset:"Belirlenmedi"};
export const AGENDA_PREVIEW_SIZE = 3;

// One member row per category and aggregate in Postgres; never fetch all firms.
export async function getDashboardSummary(categoryId: string, db: ReadDb = prisma, now = new Date(), ownerId?: string, personalOwnerId = ownerId): Promise<DashboardSummary> {
  const { today, from, until } = localDayBounds(now);
  const [row] = await db.$queryRaw<DashboardTotals[]>(sql`
    WITH ${categoryFocusCtes(categoryId, now, ownerId, personalOwnerId)}, totals AS (
      SELECT count(*)::int AS "totalAgencies",
        count(*) FILTER (WHERE worked)::int AS worked,
        count(*) FILTER (WHERE NOT worked)::int AS untouched,
        count(*) FILTER (WHERE reached)::int AS reached,
        count(*) FILTER (WHERE NOT contacted)::int AS uncontacted,
        count(*) FILTER (WHERE stage='CUSTOMER')::int AS customers,
        count(*) FILTER (WHERE created_at>=${from} AND created_at<${until})::int AS "newToday",
        COALESCE(sum(calls_today),0)::int AS "callsToday",COALESCE(sum(positive_today),0)::int AS "positiveToday",
        COALESCE(sum(sent_today),0)::int AS "sentToday",
        COALESCE(sum(pending),0)::int AS "pendingTasks",COALESCE(sum(overdue),0)::int AS "overdueTasks",
        COALESCE(sum(due_today),0)::int AS "dueToday",COALESCE(sum(completed_today),0)::int AS "completedToday",
        COALESCE(sum(cancelled_today),0)::int AS "cancelledToday",
        jsonb_build_object(
          'overdue',count(*) FILTER (WHERE overdue>0),'today',count(*) FILTER (WHERE due_today>0),
          'positive',count(*) FILTER (WHERE positive_followup),'uncontacted',count(*) FILTER (WHERE NOT contacted),
          'worked',count(*) FILTER (WHERE worked),'untouched',count(*) FILTER (WHERE NOT worked),
          'reached',count(*) FILTER (WHERE reached),'openTasks',count(*) FILTER (WHERE pending>0)
        ) AS priority
      FROM category_focus
    ), stages AS (
      SELECT COALESCE(stage,'unset') AS stage,count(*)::int AS total FROM category_focus GROUP BY COALESCE(stage,'unset')
    ) SELECT t.*,
      COALESCE((SELECT jsonb_object_agg(stage,total) FROM stages),'{}'::jsonb) AS stages,
      (SELECT count(*)::int FROM public.bulk_jobs j WHERE j."categoryId"=${categoryId} AND j."attemptedAt">=${from} AND j."attemptedAt"<${until}) AS "categoryAttempts"
    FROM totals t`);
  // Return all existing stage keys even when a category has no records.
  const stages = Object.fromEntries(dashboardStages.map(stage=>[stage,row.stages[stage] ?? 0])) as DashboardTotals["stages"];
  return {...row,stages,day:today,categoryLimit,categoryRemaining:Math.max(0,categoryLimit-row.categoryAttempts)};
}

function scope(categoryId: string) {
  requireCategoryParameter(categoryId);
  return sql`scoped AS MATERIALIZED (
    SELECT id,company_name FROM public.agencies WHERE category_id=${categoryId} AND status<>'DELETED'
  )`;
}

export async function getDashboardStaff(categoryId: string, db: ReadDb = prisma, now = new Date(), ownerId?: string) {
  const {from,until}=localDayBounds(now);
  return db.$queryRaw<DashboardStaff[]>(sql`
    WITH ${scope(categoryId)}, calls AS (
      SELECT v.creator_id AS person,count(*)::int AS calls,count(*) FILTER(WHERE v.call_status='GOOD')::int AS positive
      FROM public.activities v JOIN scoped a ON a.id=v.agency_id
      WHERE v.type='CALL_LOG' AND v.created_at>=${from} AND v.created_at<${until} GROUP BY v.creator_id
    ), sends AS (
      SELECT m.sent_by_id AS person FROM public.mail_logs m JOIN scoped a ON a.id=m.agency_id WHERE m.status='SENT'
        AND COALESCE(m.sent_at,m.created_at)>=${from} AND COALESCE(m.sent_at,m.created_at)<${until}
      UNION ALL
      SELECT c.owner_id AS person FROM public.campaign_logs l JOIN scoped a ON a.id=l.agency_id JOIN public.campaigns c ON c.id=l.campaign_id
        WHERE l.status='SENT' AND COALESCE(l.sent_at,l.created_at)>=${from} AND COALESCE(l.sent_at,l.created_at)<${until}
    ), mail_totals AS (SELECT person,count(*)::int AS sent FROM sends GROUP BY person),
    pending AS (
      SELECT v.assigned_to_id AS person,count(*)::int AS pending FROM public.activities v JOIN scoped a ON a.id=v.agency_id
      WHERE v.type IN ('TASK_ASSIGNMENT','SELF_REMINDER') AND v.status='PENDING' ${ownedTaskSql(ownerId)} GROUP BY v.assigned_to_id
    ), people AS (
      -- No ranking: even an authorized active person with zero operations is included.
      -- Historical authors and assignees of this category are included, not unrelated users.
      SELECT u.id AS person FROM public.users u JOIN public.roles r ON r.id=u.role_id
      WHERE u.is_active AND (r.name='Super Admin' OR r.report_all_categories OR ${categoryId}=ANY(r.report_category_ids))
        AND (r.name='Super Admin' OR u.category_all_categories OR ${categoryId}=ANY(u.category_ids))
        AND (r.name='Super Admin' OR '*'=ANY(r.permissions) OR 'agents:view'=ANY(r.permissions) OR 'agents:edit'=ANY(r.permissions))
      UNION SELECT person FROM calls UNION SELECT person FROM mail_totals UNION SELECT person FROM pending
    )
    SELECT p.person AS id,COALESCE(NULLIF(trim(u.name),''),'Personel adı yok') AS name,
      COALESCE(c.calls,0) AS calls,COALESCE(c.positive,0) AS positive,COALESCE(m.sent,0) AS sent,COALESCE(t.pending,0) AS pending
    FROM people p LEFT JOIN public.users u ON u.id=p.person
    LEFT JOIN calls c ON c.person IS NOT DISTINCT FROM p.person
    LEFT JOIN mail_totals m ON m.person IS NOT DISTINCT FROM p.person
    LEFT JOIN pending t ON t.person IS NOT DISTINCT FROM p.person
    ${ownerId === undefined ? Prisma.empty : sql`WHERE p.person=${ownerId}`}
    ORDER BY name,p.person NULLS LAST`);
}

export async function getDashboardAgenda(categoryId: string, db: ReadDb = prisma, now = new Date(), ownerId?: string) {
  const {from,until}=localDayBounds(now);
  return db.$queryRaw<DashboardTask[]>(sql`
    WITH ${scope(categoryId)}, ranked AS (
      SELECT v.id,a.id AS "agencyId",a.company_name AS "companyName",v.type::text AS type,v.status::text AS status,
        left(v.content,240) AS content,u.name AS "assignedName",
        to_char(v.due_date,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "dueDate",
        row_number() OVER (PARTITION BY v.status ORDER BY v.due_date,v.created_at,v.id) AS rn
      FROM public.activities v JOIN scoped a ON a.id=v.agency_id LEFT JOIN public.users u ON u.id=v.assigned_to_id
      WHERE v.type IN ('TASK_ASSIGNMENT','SELF_REMINDER') AND v.due_date>=${from} AND v.due_date<${until} ${ownedTaskSql(ownerId)}
    ) SELECT id,"agencyId","companyName",type,status,content,"assignedName","dueDate"
      FROM ranked WHERE rn<=${AGENDA_PREVIEW_SIZE}::int
      ORDER BY CASE status WHEN 'PENDING' THEN 0 WHEN 'COMPLETED' THEN 1 ELSE 2 END, rn`);
}

async function getDashboardTeamTasks(categoryId: string, personalOwnerId: string, db: ReadDb) {
  return db.$queryRaw<DashboardTeamTask[]>(sql`
    WITH ${scope(categoryId)}
    SELECT v.id,a.id AS "agencyId",a.company_name AS "companyName",v.type::text AS type,v.status::text AS status,
      left(v.content,240) AS content,u.name AS "assignedName",creator.name AS "creatorName",
      to_char(v.due_date,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "dueDate",count(*) OVER()::int AS total
    FROM public.activities v JOIN scoped a ON a.id=v.agency_id
    LEFT JOIN public.users u ON u.id=v.assigned_to_id LEFT JOIN public.users creator ON creator.id=v.creator_id
    WHERE v.type IN ('TASK_ASSIGNMENT','SELF_REMINDER') AND v.assigned_to_id IS DISTINCT FROM ${personalOwnerId}
    ORDER BY CASE v.status WHEN 'PENDING' THEN 0 ELSE 1 END,
      CASE WHEN v.status='PENDING' THEN v.due_date END ASC NULLS LAST,v.created_at DESC,v.id DESC LIMIT 12`);
}

export async function getDashboardOperations(categoryId: string, db: ReadDb = prisma, now = new Date(), ownerId?: string, personalOwnerId = ownerId) {
  const [summary,staff,agenda,teamTasks]=await Promise.all([
    getDashboardSummary(categoryId,db,now,ownerId,personalOwnerId),getDashboardStaff(categoryId,db,now,ownerId),getDashboardAgenda(categoryId,db,now,personalOwnerId),
    ownerId===undefined&&personalOwnerId ? getDashboardTeamTasks(categoryId,personalOwnerId,db) : Promise.resolve(undefined),
  ]);
  return {summary,staff,agenda,teamTasks};
}
