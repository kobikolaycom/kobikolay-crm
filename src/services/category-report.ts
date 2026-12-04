import { messagingEnabled } from "@/lib/messaging";
import { visibleActivitySql, ownedTaskSql } from "@/lib/task-scope";
import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { emptyReportFilters, REPORT_PAGE_SIZE, reportPeriodStart, istanbulToday, requireCategoryParameter, type ReportFilters, type HistoryParams, type OperationType } from "@/lib/report-params";

type ReadDb = Pick<Prisma.TransactionClient, "$queryRaw">;
const { sql, empty } = Prisma;

export type OperationRow = {
  id: string; source: "activity" | "note" | "mail" | "campaign"; type: OperationType;
  createdAt: string; agencyId: string; companyName: string; categoryId: string; categoryName: string;
  province: string | null; representativeId: string | null; representativeName: string | null;
  actorName: string | null; assignedName: string | null; content: string; status: string; callStatus: string | null;
  completionNote: string | null; sender: string | null; recipient: string | null;
};

export type DashboardStats = {
  totalAgencies: number; activeConversations?: number; pendingTasks: number; sentPromotions: number; totalCalls: number;
};

function scope(categoryId: string, representativeId = "all") {
  requireCategoryParameter(categoryId);
  const representative = representativeId === "all" ? empty : representativeId === "unassigned"
    ? sql`AND a.representative_id IS NULL` : sql`AND a.representative_id = ${representativeId}`;
  // Use the same live business membership as the Businesses screen. No orphan/unassigned-category records.
  return sql`scoped AS MATERIALIZED (
    SELECT a.id, a.company_name, a.category_id, a.representative_id, c.name AS category_name
    FROM public.agencies a JOIN public.business_categories c ON c.id = a.category_id
    WHERE a.category_id = ${categoryId} AND a.status <> 'DELETED' ${representative}
  )`;
}

function eventKeys(categoryId: string, filters: ReportFilters, now: Date, ownerId?: string) {
  const since = reportPeriodStart(filters.period, now);
  const until = new Date(istanbulToday(now).getTime() + 86400000);
  // Prisma sends Date parameters as timestamptz; CRM event columns store UTC timestamps without a time zone.
  const time = (alias: "v" | "n" | "m" | "l") => since ? sql`
    AND ${Prisma.raw(alias + ".created_at")} >= (${since}::timestamptz AT TIME ZONE 'UTC')
    AND ${Prisma.raw(alias + ".created_at")} < (${until}::timestamptz AT TIME ZONE 'UTC')` : empty;
  const branches: Prisma.Sql[] = [];
  if (filters.type === "all" || ["CALL_LOG", "TASK_ASSIGNMENT", "SELF_REMINDER"].includes(filters.type)) {
    branches.push(sql`SELECT v.id, 'activity'::text AS source, v.type::text AS kind, v.agency_id, v.created_at
      FROM public.activities v JOIN scoped b ON b.id = v.agency_id WHERE TRUE
      ${filters.type === "all" ? empty : sql`AND v.type = ${filters.type}::"ActivityType"`} ${visibleActivitySql(ownerId)} ${time("v")}`);
  }
  if (filters.type === "all" || filters.type === "MANUAL_NOTE") {
    branches.push(sql`SELECT n.id, 'note'::text, 'MANUAL_NOTE'::text, n.agency_id, n.created_at
      FROM public.conversations n JOIN scoped b ON b.id = n.agency_id WHERE n.channel_type = 'MANUAL_NOTE' ${time("n")}`);
  }
  if (filters.type === "all" || filters.type === "EMAIL") {
    branches.push(sql`SELECT m.id, 'mail'::text, 'EMAIL'::text, m.agency_id, m.created_at
      FROM public.mail_logs m JOIN scoped b ON b.id = m.agency_id WHERE TRUE ${time("m")}`);
    branches.push(sql`SELECT l.id, 'campaign'::text, 'EMAIL'::text, l.agency_id, l.created_at
      FROM public.campaign_logs l JOIN scoped b ON b.id = l.agency_id WHERE TRUE ${time("l")}`);
  }
  if (!branches.length) throw new Error("Geçersiz işlem türü.");
  // A filtered report may omit the activity branch entirely. Name the CTE
  // columns explicitly so note-only and email-only queries share the same
  // projection and sorting contract as the combined history.
  return sql`WITH ${scope(categoryId, filters.representativeId)}, event_keys(id, source, kind, agency_id, created_at) AS MATERIALIZED (${Prisma.join(branches, " UNION ALL ")})`;
}

const dateString = (alias: Prisma.Sql) => sql`to_char(${alias}, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

// Only hydrate the rows on the requested page. The same projection is used for the workbook.
const hydrate = sql`SELECT k.id, k.source, k.kind AS type, ${dateString(sql`k.created_at`)} AS "createdAt",
    b.id AS "agencyId", b.company_name AS "companyName", b.category_id AS "categoryId", b.category_name AS "categoryName",
    primary_contact.province, b.representative_id AS "representativeId", rep.name AS "representativeName",
    actor.name AS "actorName", assignee.name AS "assignedName",
    COALESCE(v.content, note.content, m.subject, ca.subject, 'Not eklendi') AS content,
    COALESCE(v.status::text, m.status::text, cl.status::text, 'COMPLETED') AS status,
    v.call_status::text AS "callStatus", v.completion_note AS "completionNote",
    CASE WHEN d.id IS NOT NULL THEN d.account_name || ' · ' || d.from_email ELSE ca.sender_label END AS sender,
    d.recipient
  FROM selected k JOIN scoped b ON b.id = k.agency_id
  LEFT JOIN public.activities v ON k.source = 'activity' AND v.id = k.id
  LEFT JOIN public.conversations n ON k.source = 'note' AND n.id = k.id
  LEFT JOIN LATERAL (SELECT content FROM public.conversation_messages WHERE conversation_id = n.id ORDER BY created_at DESC, id DESC LIMIT 1) note ON TRUE
  LEFT JOIN public.mail_logs m ON k.source = 'mail' AND m.id = k.id
  LEFT JOIN public.smtp_deliveries d ON d.mail_log_id = m.id
  LEFT JOIN public.campaign_logs cl ON k.source = 'campaign' AND cl.id = k.id
  LEFT JOIN public.campaigns ca ON ca.id = cl.campaign_id
  LEFT JOIN public.users actor ON actor.id = COALESCE(v.creator_id, n.created_by_user_id, m.sent_by_id, ca.owner_id)
  LEFT JOIN public.users assignee ON assignee.id = v.assigned_to_id
  LEFT JOIN public.users rep ON rep.id = b.representative_id
  LEFT JOIN LATERAL (SELECT province FROM public.contacts WHERE agency_id = b.id ORDER BY created_at, id LIMIT 1) primary_contact ON TRUE`;

export async function getOperationPage(categoryId: string, filters: HistoryParams, db: ReadDb = prisma, take = REPORT_PAGE_SIZE, now = new Date(), ownerId?: string) {
  const requested = Math.min(Math.max(1, filters.page), 1_000_000_000);
  const limit = Math.min(Math.max(1, take), 2000);
  const [result] = await db.$queryRaw<{ total: number; page: number; rows: OperationRow[] }[]>(sql`
    ${eventKeys(categoryId, filters, now, ownerId)}, totals AS (SELECT count(*)::int AS total FROM event_keys),
    paging AS (SELECT total, CASE WHEN ${requested}::bigint <= GREATEST(1, ceil(total::numeric / ${limit}::int)) THEN ${requested}::int ELSE 1 END AS page FROM totals),
    selected AS (SELECT * FROM event_keys ORDER BY created_at DESC, source DESC, id DESC LIMIT ${limit}::int OFFSET ((SELECT page FROM paging)::bigint - 1) * ${limit}::int),
    hydrated AS (${hydrate})
    SELECT p.total, p.page, COALESCE((SELECT jsonb_agg(to_jsonb(h) ORDER BY h."createdAt" DESC, h.source DESC, h.id DESC) FROM hydrated h), '[]'::jsonb) AS rows FROM paging p
  `);
  return { ...result, totalPages: Math.max(1, Math.ceil(result.total / limit)) };
}

export async function getRepresentativeOptions(categoryId: string, db: ReadDb = prisma) {
  return db.$queryRaw<{ id: string; name: string; firms: number }[]>(sql`
    WITH ${scope(categoryId)} SELECT u.id, COALESCE(u.name, 'İsimsiz temsilci') AS name, count(*)::int AS firms
    FROM scoped b JOIN public.users u ON u.id = b.representative_id GROUP BY u.id, u.name ORDER BY name, u.id
  `);
}

export async function getDashboardStats(categoryId: string, db: ReadDb = prisma, ownerId?: string): Promise<DashboardStats> {
  const [stats] = await db.$queryRaw<DashboardStats[]>(sql`WITH ${scope(categoryId)} SELECT
    (SELECT count(*)::int FROM scoped) AS "totalAgencies",
    ${messagingEnabled ? sql`(SELECT count(*)::int FROM public.conversations c JOIN scoped b ON b.id = c.agency_id WHERE c.status = 'OPEN' AND c.channel_type <> 'MANUAL_NOTE' AND EXISTS (SELECT 1 FROM public.conversation_messages m WHERE m.conversation_id = c.id)) AS "activeConversations",` : empty}
    (SELECT count(*)::int FROM public.activities v JOIN scoped b ON b.id = v.agency_id WHERE v.status = 'PENDING' AND v.type IN ('TASK_ASSIGNMENT','SELF_REMINDER') ${ownedTaskSql(ownerId)}) AS "pendingTasks",
    ((SELECT count(*)::int FROM public.mail_logs m JOIN scoped b ON b.id = m.agency_id WHERE m.status = 'SENT') +
      (SELECT count(*)::int FROM public.campaign_logs l JOIN scoped b ON b.id = l.agency_id WHERE l.status = 'SENT')) AS "sentPromotions",
    (SELECT count(*)::int FROM public.activities v JOIN scoped b ON b.id = v.agency_id WHERE v.type = 'CALL_LOG') AS "totalCalls"
  `);
  return stats;
}

export interface ReportConversation { id: string; agencyId: string; companyName: string; contactName: string | null; channelType: string; status: string; updatedAt: string; lastMessage: string | null }
async function recentConversations(categoryId: string, db: ReadDb) {
  return db.$queryRaw<ReportConversation[]>(sql`WITH ${scope(categoryId)}, selected AS (
    SELECT c.id, c.agency_id, c.contact_name, c.channel_type, c.status, c.updated_at
    FROM public.conversations c JOIN scoped b ON b.id = c.agency_id
    WHERE c.channel_type <> 'MANUAL_NOTE' AND EXISTS (SELECT 1 FROM public.conversation_messages m WHERE m.conversation_id = c.id)
    ORDER BY c.updated_at DESC, c.id DESC LIMIT 6
  ) SELECT c.id, b.id AS "agencyId", b.company_name AS "companyName", c.contact_name AS "contactName",
    c.channel_type::text AS "channelType", c.status::text AS status, ${dateString(sql`c.updated_at`)} AS "updatedAt", last_message.content AS "lastMessage"
    FROM selected c JOIN scoped b ON b.id = c.agency_id
    LEFT JOIN LATERAL (SELECT content FROM public.conversation_messages WHERE conversation_id = c.id ORDER BY created_at DESC, id DESC LIMIT 1) last_message ON TRUE
    ORDER BY c.updated_at DESC, c.id DESC`);
}

export interface ReportTask { id: string; agencyId: string; companyName: string; type: string; content: string; dueDate: string | null; assignedName: string | null }
async function pendingTasks(categoryId: string, db: ReadDb, ownerId?: string) {
  return db.$queryRaw<ReportTask[]>(sql`WITH ${scope(categoryId)} SELECT v.id, b.id AS "agencyId", b.company_name AS "companyName",
    v.type::text AS type, v.content, ${dateString(sql`v.due_date`)} AS "dueDate", u.name AS "assignedName"
    FROM public.activities v JOIN scoped b ON b.id = v.agency_id JOIN public.users u ON u.id = v.assigned_to_id
    WHERE v.status = 'PENDING' AND v.type IN ('TASK_ASSIGNMENT','SELF_REMINDER') ${ownedTaskSql(ownerId)}
    ORDER BY v.due_date ASC NULLS LAST, v.created_at DESC, v.id DESC LIMIT 30`);
}

export async function getDashboardReport(categoryId: string, db: ReadDb = prisma, ownerId?: string, personalOwnerId = ownerId) {
  // Each query is independently category-bound. Bounded lists never affect the exact counters.
  const [stats, recentOperations, conversations, tasks] = await Promise.all([
    getDashboardStats(categoryId, db, personalOwnerId),
    getOperationPage(categoryId, { ...emptyReportFilters, page: 1 }, db, 10, undefined, ownerId),
    messagingEnabled ? recentConversations(categoryId, db) : undefined, pendingTasks(categoryId, db, personalOwnerId),
  ]);
  return { stats, recentOperations: recentOperations.rows, totalOperations: recentOperations.total, conversations, tasks };
}
