import { Prisma } from "@prisma/client";
import { type AgencyFocus } from "@/lib/agency-list-params";
import { istanbulDayKey, shiftDay } from "@/lib/turkey-date";
import { requireCategoryParameter } from "@/lib/report-params";
import { visibleActivitySql, ownedTaskSql } from "@/lib/task-scope";

const { sql } = Prisma;

export function localDayBounds(now = new Date()) {
  const today = istanbulDayKey(now);
  const utc = (day: string) => sql`((${day}::date::timestamp AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'UTC')`;
  return { today, from: utc(today), until: utc(shiftDay(today, 1)) };
}

// Only current memberships in this category contribute. Each member appears
// exactly once, so several tasks/calls on one firm never inflate firm counters.
export function categoryFocusCtes(categoryId: string, now = new Date(), ownerId?: string, personalOwnerId = ownerId) {
  requireCategoryParameter(categoryId);
  const { from, until } = localDayBounds(now);
  return sql`
    focus_members AS MATERIALIZED (
      SELECT id, sales_stage::text AS stage, created_at, last_call_at, last_interaction_at
      FROM public.agencies WHERE category_id=${categoryId} AND status<>'DELETED'
    ), focus_activities AS (
      SELECT v.agency_id, count(*)::int AS activity_count,
        count(*) FILTER (WHERE v.type='CALL_LOG')::int AS calls,
        COALESCE(bool_or(v.call_status IN ('REACHED','GOOD','BAD')) FILTER (WHERE v.type='CALL_LOG'),false) AS reached,
        (array_agg(v.call_status::text ORDER BY v.created_at DESC,v.id DESC) FILTER (WHERE v.type='CALL_LOG'))[1] AS latest_call,
        count(*) FILTER (WHERE v.type='CALL_LOG' AND v.created_at>=${from} AND v.created_at<${until})::int AS calls_today,
        count(*) FILTER (WHERE v.type='CALL_LOG' AND v.call_status='GOOD' AND v.created_at>=${from} AND v.created_at<${until})::int AS positive_today,
        count(*) FILTER (WHERE v.type IN ('TASK_ASSIGNMENT','SELF_REMINDER') AND v.status='PENDING' ${ownedTaskSql(personalOwnerId)})::int AS pending,
        count(*) FILTER (WHERE v.type IN ('TASK_ASSIGNMENT','SELF_REMINDER') AND v.status='PENDING' AND v.due_date<${from} ${ownedTaskSql(personalOwnerId)})::int AS overdue,
        count(*) FILTER (WHERE v.type IN ('TASK_ASSIGNMENT','SELF_REMINDER') AND v.status='PENDING' AND v.due_date>=${from} AND v.due_date<${until} ${ownedTaskSql(personalOwnerId)})::int AS due_today,
        count(*) FILTER (WHERE v.type IN ('TASK_ASSIGNMENT','SELF_REMINDER') AND v.status='COMPLETED' AND v.due_date>=${from} AND v.due_date<${until} ${ownedTaskSql(personalOwnerId)})::int AS completed_today,
        count(*) FILTER (WHERE v.type IN ('TASK_ASSIGNMENT','SELF_REMINDER') AND v.status='CANCELLED' AND v.due_date>=${from} AND v.due_date<${until} ${ownedTaskSql(personalOwnerId)})::int AS cancelled_today
      FROM public.activities v JOIN focus_members a ON a.id=v.agency_id WHERE TRUE ${visibleActivitySql(ownerId)} GROUP BY v.agency_id
    ), focus_mail_events AS (
      SELECT m.agency_id,m.status::text AS state,COALESCE(m.sent_at,m.created_at) AS event_at
      FROM public.mail_logs m JOIN focus_members a ON a.id=m.agency_id
      UNION ALL
      SELECT l.agency_id,l.status::text,COALESCE(l.sent_at,l.created_at)
      FROM public.campaign_logs l JOIN focus_members a ON a.id=l.agency_id
    ), focus_mail AS (
      SELECT agency_id,count(*)::int AS events,bool_or(state='SENT') AS accepted,
        count(*) FILTER (WHERE state='SENT' AND event_at>=${from} AND event_at<${until})::int AS sent_today
      FROM focus_mail_events GROUP BY agency_id
    ), focus_bulk AS (
      -- A current bulk dispatch also writes a mail log. Use the bulk job only
      -- for contact/processing flags, never add its SENT to today's mail total.
      SELECT j."agencyId" AS agency_id,bool_or(j.state='SENT') AS accepted,
        bool_or(j."attemptedAt" IS NOT NULL OR j.state='SENT') AS attempted
      FROM public.bulk_jobs j JOIN focus_members a ON a.id=j."agencyId"
      WHERE j."categoryId"=${categoryId} GROUP BY j."agencyId"
    ), focus_notes AS (
      SELECT DISTINCT n.agency_id FROM public.conversations n JOIN focus_members a ON a.id=n.agency_id
      WHERE n.channel_type='MANUAL_NOTE'
    ), category_focus AS (
      SELECT a.id,a.stage,a.created_at,
        (COALESCE(v.activity_count,0)>0 OR n.agency_id IS NOT NULL OR COALESCE(m.events,0)>0
          OR COALESCE(j.attempted,false) OR a.last_interaction_at IS NOT NULL OR a.last_call_at IS NOT NULL
          OR COALESCE(a.stage<>'NEW',false)) AS worked,
        (COALESCE(v.calls,0)>0 OR a.last_call_at IS NOT NULL OR COALESCE(m.accepted,false) OR COALESCE(j.accepted,false)) AS contacted,
        COALESCE(v.reached,false) AS reached,
        COALESCE(v.latest_call='GOOD',false) AND COALESCE(v.pending,0)>0 AS positive_followup,
        COALESCE(v.calls_today,0) AS calls_today, COALESCE(v.positive_today,0) AS positive_today,
        COALESCE(m.sent_today,0) AS sent_today,
        COALESCE(v.pending,0) AS pending,COALESCE(v.overdue,0) AS overdue,COALESCE(v.due_today,0) AS due_today,
        COALESCE(v.completed_today,0) AS completed_today,COALESCE(v.cancelled_today,0) AS cancelled_today
      FROM focus_members a LEFT JOIN focus_activities v ON v.agency_id=a.id
      LEFT JOIN focus_mail m ON m.agency_id=a.id LEFT JOIN focus_bulk j ON j.agency_id=a.id
      LEFT JOIN focus_notes n ON n.agency_id=a.id
    )`;
}

export function focusPredicate(focus: AgencyFocus) {
  switch (focus) {
    case "overdue": return sql`f.overdue>0`;
    case "today": return sql`f.due_today>0`;
    case "positive": return sql`f.positive_followup`;
    case "uncontacted": return sql`NOT f.contacted`;
    case "worked": return sql`f.worked`;
    case "untouched": return sql`NOT f.worked`;
    case "reached": return sql`f.reached`;
    case "openTasks": return sql`f.pending>0`;
  }
}
