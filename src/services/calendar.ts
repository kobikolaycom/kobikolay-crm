import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { requireCategoryParameter, type OperationKind, type OperationType } from "@/lib/report-params";
import { CALENDAR_DAY_SIZE, CALENDAR_PREVIEW_SIZE } from "@/lib/calendar-params";
import { isDayKey, shiftDay } from "@/lib/turkey-date";
import { ownedTaskSql } from "@/lib/task-scope";

type ReadDb = Pick<Prisma.TransactionClient, "$queryRaw">;
const { sql, empty } = Prisma;

export type CalendarEntry = {
  id: string; source: "activity" | "note" | "mail" | "campaign"; kind: OperationType;
  agencyId: string; companyName: string; day: string; occurredAt: string;
  allDay: boolean; undated: boolean; personName: string | null; content: string; status: string; callStatus: string | null;
};
export type CalendarCount = { day: string; total: number };

// Use the CRM's current membership and Turkish day boundaries. A dated task is
// displayed on its due day, while a call, note or mail is displayed on its recorded day.
function eventKeys(categoryId: string, from: string, until: string, kind: OperationKind, ownerId?: string) {
  requireCategoryParameter(categoryId);
  if (!isDayKey(from) || !isDayKey(until) || from >= until || until > shiftDay(from, 42)) throw new Error("Geçersiz takvim aralığı.");
  const range = (column: Prisma.Sql) => sql`${column} >= (${from}::date::timestamp AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'UTC'
    AND ${column} < (${until}::date::timestamp AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'UTC'`;
  const branches: Prisma.Sql[] = [];
  if (kind === "all" || kind === "CALL_LOG") {
    branches.push(sql`SELECT v.id, 'activity'::text, v.type::text, v.agency_id, v.created_at, false, false
      FROM public.activities v JOIN scoped b ON b.id=v.agency_id WHERE v.type='CALL_LOG' AND ${range(sql`v.created_at`)}`);
  }
  if (kind === "all" || kind === "TASK_ASSIGNMENT" || kind === "SELF_REMINDER") {
    branches.push(sql`SELECT v.id, 'activity'::text, v.type::text, v.agency_id, COALESCE(v.due_date,v.created_at), v.due_date IS NOT NULL, v.due_date IS NULL
      FROM public.activities v JOIN scoped b ON b.id=v.agency_id WHERE v.type IN ('TASK_ASSIGNMENT','SELF_REMINDER')
      ${ownedTaskSql(ownerId)}
      ${kind !== "all" ? sql`AND v.type=${kind}::"ActivityType"` : empty}
      AND ((v.due_date IS NOT NULL AND ${range(sql`v.due_date`)}) OR (v.due_date IS NULL AND ${range(sql`v.created_at`)}))`);
  }
  if (kind === "all" || kind === "MANUAL_NOTE") {
    branches.push(sql`SELECT n.id, 'note'::text, 'MANUAL_NOTE'::text, n.agency_id, n.created_at, false, false
      FROM public.conversations n JOIN scoped b ON b.id=n.agency_id WHERE n.channel_type='MANUAL_NOTE' AND ${range(sql`n.created_at`)}`);
  }
  if (kind === "all" || kind === "EMAIL") {
    branches.push(sql`SELECT m.id, 'mail'::text, 'EMAIL'::text, m.agency_id, m.created_at, false, false
      FROM public.mail_logs m JOIN scoped b ON b.id=m.agency_id WHERE ${range(sql`m.created_at`)}`);
    branches.push(sql`SELECT l.id, 'campaign'::text, 'EMAIL'::text, l.agency_id, l.created_at, false, false
      FROM public.campaign_logs l JOIN scoped b ON b.id=l.agency_id WHERE ${range(sql`l.created_at`)}`);
  }
  if (!branches.length) throw new Error("Geçersiz takvim türü.");
  return sql`WITH scoped AS MATERIALIZED (
      SELECT a.id, a.company_name FROM public.agencies a
      JOIN public.business_categories c ON c.id=a.category_id
      WHERE a.category_id=${categoryId} AND a.status<>'DELETED'
    ), event_keys(id, source, kind, agency_id, event_at, all_day, undated) AS (
      ${Prisma.join(branches, " UNION ALL ")}
    ), candidates AS MATERIALIZED (
      SELECT *, to_char((event_at AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Istanbul','YYYY-MM-DD') AS day FROM event_keys
    )`;
}

const hydrate = sql`SELECT k.id, k.source, k.kind, b.id AS "agencyId", b.company_name AS "companyName", k.day,
    to_char(k.event_at,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "occurredAt", k.all_day AS "allDay", k.undated,
    u.name AS "personName", left(COALESCE(v.content,note.content,m.subject,ca.subject,'Not eklendi'), 300) AS content,
    COALESCE(v.status::text,m.status::text,cl.status::text,'COMPLETED') AS status, v.call_status::text AS "callStatus"
  FROM selected k JOIN scoped b ON b.id=k.agency_id
  LEFT JOIN public.activities v ON k.source='activity' AND v.id=k.id
  LEFT JOIN public.conversations n ON k.source='note' AND n.id=k.id
  LEFT JOIN LATERAL (SELECT content FROM public.conversation_messages WHERE conversation_id=n.id ORDER BY created_at DESC,id DESC LIMIT 1) note ON TRUE
  LEFT JOIN public.mail_logs m ON k.source='mail' AND m.id=k.id
  LEFT JOIN public.campaign_logs cl ON k.source='campaign' AND cl.id=k.id
  LEFT JOIN public.campaigns ca ON ca.id=cl.campaign_id
  LEFT JOIN public.users u ON u.id=COALESCE(CASE WHEN v.type='CALL_LOG' THEN v.creator_id ELSE v.assigned_to_id END,n.created_by_user_id,m.sent_by_id,ca.owner_id)`;

export async function getCalendarMonth(categoryId: string, from: string, until: string, kind: OperationKind, db: ReadDb = prisma, ownerId?: string) {
  const [result] = await db.$queryRaw<{ counts: CalendarCount[]; entries: CalendarEntry[] }[]>(sql`
    ${eventKeys(categoryId, from, until, kind, ownerId)},
    totals AS (SELECT day,count(*)::int AS total FROM candidates GROUP BY day),
    ranked AS (SELECT *,row_number() OVER(PARTITION BY day ORDER BY all_day DESC,event_at,source,id) AS rn FROM candidates),
    selected AS (SELECT * FROM ranked WHERE rn<=${CALENDAR_PREVIEW_SIZE}::int),
    hydrated AS (${hydrate})
    SELECT COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY day) FROM totals t),'[]'::jsonb) AS counts,
      COALESCE((SELECT jsonb_agg(to_jsonb(h) ORDER BY day,"allDay" DESC,"occurredAt",source,id) FROM hydrated h),'[]'::jsonb) AS entries`);
  return result;
}

export async function getCalendarDay(categoryId: string, day: string, kind: OperationKind, requestedPage: number, db: ReadDb = prisma, ownerId?: string) {
  const limit = CALENDAR_DAY_SIZE;
  const requested = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage,1_000_000_000) : 1;
  const [result] = await db.$queryRaw<{ total: number; page: number; entries: CalendarEntry[] }[]>(sql`
    ${eventKeys(categoryId, day, shiftDay(day,1), kind, ownerId)},
    totals AS (SELECT count(*)::int AS total FROM candidates),
    paging AS (SELECT total, CASE WHEN ${requested}::bigint<=GREATEST(1,ceil(total::numeric/${limit}::int)) THEN ${requested}::int ELSE 1 END AS page FROM totals),
    selected AS (SELECT * FROM candidates ORDER BY all_day DESC,event_at,source,id LIMIT ${limit}::int OFFSET ((SELECT page FROM paging)::bigint-1)*${limit}::int),
    hydrated AS (${hydrate})
    SELECT p.total,p.page,COALESCE((SELECT jsonb_agg(to_jsonb(h) ORDER BY "allDay" DESC,"occurredAt",source,id) FROM hydrated h),'[]'::jsonb) AS entries FROM paging p`);
  return { ...result, totalPages: Math.max(1,Math.ceil(result.total/limit)) };
}
