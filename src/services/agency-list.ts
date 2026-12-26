import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import type { SharedContact } from "@/services/BusinessIdentityService";
import { agencyPageSizes, isAgencyFocus, type AgencyListParams } from "@/lib/agency-list-params";
import { categoryFocusCtes, focusPredicate } from "@/services/agency-focus";
import { visibleActivitySql, ownedTaskSql } from "@/lib/task-scope";
import { demoTrackingIdPattern } from "@/lib/demo-link";

export type AgencyListFilters = Partial<AgencyListParams> & {
  categoryId: string;
  // An omitted role restriction still requires a selected category.
  allowedCategoryIds?: string[];
  taskOwnerId?: string;
  personalTaskOwnerId?: string;
};
type ListParams = AgencyListFilters & { skip?: number };
const { sql, empty } = Prisma;
const selected = (value?: string) => Boolean(value && value !== "all");
const fold = (value: Prisma.Sql) =>
  sql`lower(translate(normalize(${value}, NFC), 'ÇĞİIÖŞÜçğıöşüÂÎÛâîû', 'cgiiosucgiosuaiuaiu'))`;
const document = (value: Prisma.Sql) => sql`CASE WHEN ${value} ~* '^(AUTO|MANUAL)-' THEN NULL ELSE ${value} END`;
const common = (field: string) => {
  const col = Prisma.raw(field);
  return sql`CASE WHEN m.id IS NULL THEN a.${col} ELSE m.${col} END`;
};

function categoryScope(filters: AgencyListFilters) {
  if (!filters.categoryId?.trim() || filters.categoryId === "all") throw new Error("Bir işletme kategorisi seçin.");
  const allowed = filters.allowedCategoryIds;
  return sql`
    SELECT a.id AS membership_id, COALESCE(a.business_id, a.id) AS identity_id, a.category_id,
      ${common("company_name")} AS company_name, ${document(common("document_no"))} AS document_no,
      ${common("authorized_person")} AS authorized_person, ${common("website")} AS website,
      m.instagram_url, ${common("btk_zone")} AS btk_zone, ${common("sector")} AS sector,
      COALESCE(m.contacts, c.contacts, '[]'::jsonb) AS contacts,
      a.created_at, a.last_interaction_at, a.last_call_at, a.representative_id,
      a.sales_stage::text, a.status::text AS status, a.is_unsubscribed
    FROM agencies a LEFT JOIN businesses m ON m.id = a.business_id
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('phone', phone, 'email', email, 'address', address,
        'province', province, 'district', district) ORDER BY created_at, id) AS contacts
      FROM contacts WHERE agency_id=a.id AND a.business_id IS NULL
    ) c ON TRUE
    WHERE a.status <> 'DELETED' AND a.category_id = ${filters.categoryId}
      ${allowed === undefined ? empty : sql`AND a.category_id = ANY(${allowed}::text[])`}
      ${isAgencyFocus(filters.focus) ? sql`AND EXISTS (SELECT 1 FROM category_focus f WHERE f.id=a.id AND ${focusPredicate(filters.focus)})` : empty}
  `;
}

function projections(filters: AgencyListFilters) {
  if (filters.focus && !isAgencyFocus(filters.focus)) throw new Error("Geçersiz öncelik filtresi.");
  return sql`
    WITH ${filters.focus ? sql`${categoryFocusCtes(filters.categoryId, undefined, filters.taskOwnerId, filters.personalTaskOwnerId)},` : empty} scoped AS MATERIALIZED (${categoryScope(filters)}),
    membership_choices AS (
      SELECT a.identity_id, jsonb_agg(jsonb_build_object('id',a.membership_id,'categoryId',cat.id,
        'name',cat.name,'formType',cat.form_type) ORDER BY cat.sort_order,cat.name) AS memberships
      FROM scoped a JOIN business_categories cat ON cat.id=a.category_id GROUP BY a.identity_id
    ), mail_events AS (
      SELECT m.agency_id, m.id, m.status::text AS state, m.created_at, m.sent_at,
        m.opened_at, m.clicked_at
      FROM mail_logs m JOIN scoped a ON a.membership_id=m.agency_id
      UNION ALL
      SELECT l.agency_id, l.id, l.status::text, l.created_at, l.sent_at,
        NULL::timestamp, NULL::timestamp
      FROM campaign_logs l JOIN scoped a ON a.membership_id=l.agency_id
    ), latest_mail AS (
      SELECT DISTINCT ON (agency_id) * FROM mail_events ORDER BY agency_id, created_at DESC, id DESC
    ), demo_history AS (
      -- Demo-only tracking tokens have existed since the original Acente Muhasebe mailer.
      -- Aggregate the full membership history, not just the latest message: a later
      -- campaign or queued job must not hide a previously recorded demo visit.
      SELECT m.agency_id, max(m.clicked_at) AS demo_clicked_at
      FROM mail_logs m JOIN scoped a ON a.membership_id=m.agency_id
      WHERE m.status='SENT' AND m.tracking_id ~ ${demoTrackingIdPattern.source}
      GROUP BY m.agency_id
    ), bulk_events AS (
      SELECT j."agencyId" AS agency_id, j.id, j.state, j."runId" AS campaign_id,
        r."templateName" AS campaign_name, COALESCE(j."attemptedAt",r."createdAt") AS event_at,
        j."finishedAt" AS finished_at, j."attemptedAt" AS attempted_at
      FROM bulk_jobs j JOIN scoped a ON a.membership_id=j."agencyId"
      JOIN bulk_runs r ON r.id=j."runId"
    ), latest_bulk AS (
      SELECT DISTINCT ON (agency_id) * FROM bulk_events ORDER BY agency_id, event_at DESC, id DESC
    ), campaign_events AS (
      SELECT l.agency_id, c.id, c.name, l.created_at AS event_at
      FROM campaign_logs l JOIN scoped a ON a.membership_id=l.agency_id JOIN campaigns c ON c.id=l.campaign_id
      UNION ALL
      SELECT agency_id, campaign_id, campaign_name, event_at FROM bulk_events
    ), latest_campaign AS (
      SELECT DISTINCT ON (agency_id) * FROM campaign_events ORDER BY agency_id,event_at DESC,id DESC
    ), latest_call AS (
      SELECT DISTINCT ON (v.agency_id) v.agency_id, v.created_at, v.call_status, v.content
      FROM activities v JOIN scoped a ON a.membership_id=v.agency_id
      WHERE v.type='CALL_LOG' ORDER BY v.agency_id, v.created_at DESC,v.id DESC
    ), last_activity_event AS (
      SELECT v.agency_id,max(v.created_at) AS event_at
      FROM activities v JOIN scoped a ON a.membership_id=v.agency_id WHERE TRUE ${visibleActivitySql(filters.taskOwnerId)} GROUP BY v.agency_id
    ), last_note AS (
      SELECT n.agency_id,max(n.updated_at) AS event_at
      FROM conversations n JOIN scoped a ON a.membership_id=n.agency_id
      WHERE n.channel_type='MANUAL_NOTE' GROUP BY n.agency_id
    ), next_task AS (
      SELECT DISTINCT ON (v.agency_id) v.agency_id,v.id,v.due_date,v.content,v.created_at
      FROM activities v JOIN scoped a ON a.membership_id=v.agency_id
      WHERE v.status='PENDING' AND v.type IN ('TASK_ASSIGNMENT','SELF_REMINDER') ${ownedTaskSql(filters.personalTaskOwnerId ?? filters.taskOwnerId)}
      ORDER BY v.agency_id,v.due_date ASC NULLS LAST,v.created_at,v.id
    ), joined AS (
      SELECT a.*,
        CASE WHEN latest.use_bulk THEN CASE WHEN b.state='SENT' THEN b.finished_at END ELSE m.sent_at END AS sent_at,
        CASE WHEN NOT latest.use_bulk THEN m.opened_at END AS opened_at,
        CASE WHEN NOT latest.use_bulk THEN m.clicked_at END AS clicked_at,
        m.created_at AS mail_created_at,
        d.demo_clicked_at, (d.agency_id IS NOT NULL) AS demo_tracked,
        CASE WHEN latest.use_bulk THEN b.state ELSE m.state END AS mail_state,
        c.id AS campaign_id,c.name AS campaign_name,
        COALESCE(v.created_at,a.last_call_at) AS call_date,
        CASE WHEN v.agency_id IS NULL AND a.last_call_at IS NULL THEN 'none'
             ELSE COALESCE(v.call_status::text,'unknown') END AS call_result,
        v.content AS call_content,t.id AS task_id,t.due_date AS follow_up,t.content AS next_action,
        COALESCE(u.name,u.email) AS representative_name,
        GREATEST(a.last_interaction_at,a.last_call_at,m.created_at,t.created_at,v.created_at,act.event_at,note.event_at,b.finished_at,b.event_at) AS last_activity,
        NULLIF(trim(a.contacts->0->>'province'),'') AS province,
        NULLIF(trim(a.contacts->0->>'district'),'') AS district
      FROM scoped a LEFT JOIN latest_mail m ON m.agency_id=a.membership_id
      LEFT JOIN latest_bulk b ON b.agency_id=a.membership_id
      LEFT JOIN demo_history d ON d.agency_id=a.membership_id
      CROSS JOIN LATERAL (SELECT COALESCE(b.state IS NOT NULL AND (m.id IS NULL OR
        (b.state <> 'SENT' AND GREATEST(b.event_at,b.finished_at) >= m.created_at) OR
        (b.state = 'SENT' AND b.attempted_at > m.created_at)),false) AS use_bulk) latest
      LEFT JOIN latest_campaign c ON c.agency_id=a.membership_id
      LEFT JOIN latest_call v ON v.agency_id=a.membership_id
      LEFT JOIN last_activity_event act ON act.agency_id=a.membership_id
      LEFT JOIN last_note note ON note.agency_id=a.membership_id
      LEFT JOIN next_task t ON t.agency_id=a.membership_id
      LEFT JOIN users u ON u.id=a.representative_id
    ), businesses AS (
      SELECT j.*, CASE WHEN is_unsubscribed THEN 'unsubscribed'
        WHEN mail_state IS NULL THEN 'no_mail'
        WHEN mail_state IN ('FAILED','ERROR','REJECTED','BOUNCED','COMPLAINT','SKIPPED') THEN 'failed'
        WHEN mail_state IN ('QUEUED','PENDING','DISPATCHING') THEN 'pending'
        WHEN mail_state='SENT' AND clicked_at IS NOT NULL THEN 'clicked'
        WHEN mail_state='SENT' AND opened_at IS NOT NULL THEN 'opened'
        WHEN mail_state='SENT' THEN 'sent_only' ELSE 'unknown' END AS engagement
      FROM joined j
    )`;
}

const dayFormatter = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul" });
function dateBounds(col: Prisma.Sql, from?: string, to?: string) {
  return sql`
    ${from ? sql`AND ${col} >= ((${from}::date::timestamp AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'UTC')` : empty}
    ${to ? sql`AND ${col} < (((${to}::date + 1)::timestamp AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'UTC')` : empty}
  `;
}
function sentPeriod(filters: AgencyListFilters) {
  let from = filters.dateFrom, to = filters.dateTo;
  const preset = filters.campaignFilter;
  if (!from && !to && selected(preset) && preset !== "never") {
    to = dayFormatter.format(new Date());
    const date = new Date(to + "T00:00:00Z");
    if (preset === "week") date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
    else if (preset === "month") date.setUTCDate(1);
    else if (["last_6_months","last_12_months","last_16_months"].includes(preset!)) {
      const day = date.getUTCDate();
      date.setUTCDate(1);
      date.setUTCMonth(date.getUTCMonth() - Number(preset!.split("_")[1]));
      const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth()+1, 0)).getUTCDate();
      date.setUTCDate(Math.min(day,last));
    } else if (preset !== "today") return undefined;
    from = date.toISOString().slice(0,10);
  }
  if (!from && !to && preset !== "never" && !selected(filters.pitchStatus)) return undefined;
  const sent = sql`(EXISTS (SELECT 1 FROM mail_events l WHERE l.agency_id=b.membership_id
    AND l.state='SENT' AND l.sent_at IS NOT NULL ${dateBounds(sql`l.sent_at`,from,to)})
    OR EXISTS (SELECT 1 FROM bulk_events j WHERE j.agency_id=b.membership_id AND j.state='SENT'
      AND j.finished_at IS NOT NULL ${dateBounds(sql`j.finished_at`,from,to)}))`;
  return preset === "never" || filters.pitchStatus === "pending" ? sql`NOT (${sent})` : sent;
}

function filtered(filters: AgencyListFilters) {
  const predicates: Prisma.Sql[] = [];
  const term = filters.search?.trim();
  if (term) {
    const search = fold(sql`${term}::text`);
    const digits = term.replace(/[^0-9]/g,"");
    predicates.push(sql`(
      strpos(${fold(sql`b.company_name`)},${search}) > 0
      OR strpos(${fold(sql`COALESCE(b.document_no,'')`)},${search}) > 0
      OR strpos(${fold(sql`COALESCE(b.authorized_person,'')`)},${search}) > 0
      OR EXISTS (SELECT 1 FROM jsonb_array_elements(b.contacts) contact WHERE
        strpos(${fold(sql`COALESCE(contact->>'email','')`)},${search}) > 0
        OR strpos(${fold(sql`COALESCE(contact->>'phone','')`)},${search}) > 0
        ${digits.length >= 3 && /^[0-9+() .-]+$/.test(term) ? sql`OR strpos(regexp_replace(COALESCE(contact->>'phone',''),'[^0-9]','','g'),${digits}) > 0` : empty})
      )`);
  }
  for (const [value,col] of [[filters.province,"province"],[filters.district,"district"],[filters.sector,"sector"],[filters.btkZone,"btk_zone"]] as const)
    if (col === "sector" ? Boolean(value) : selected(value)) predicates.push(sql`${fold(sql`COALESCE(trim(b.${Prisma.raw(col)}),'')`)} = ${fold(sql`${value}::text`)}`);
  if (selected(filters.representativeId)) predicates.push(filters.representativeId === "unassigned"
    ? sql`b.membership_id IS NOT NULL AND b.representative_id IS NULL` : sql`b.representative_id=${filters.representativeId}`);
  if (selected(filters.salesStage)) predicates.push(filters.salesStage === "unset"
    ? sql`b.membership_id IS NOT NULL AND b.sales_stage IS NULL` : sql`b.sales_stage=${filters.salesStage}`);
  if (selected(filters.callStatusFilter)) predicates.push(sql`b.membership_id IS NOT NULL AND b.call_result=${filters.callStatusFilter}`);
  if (selected(filters.mailStatus)) predicates.push(sql`b.membership_id IS NOT NULL AND COALESCE(b.mail_state,'none')=${filters.mailStatus}`);
  if (selected(filters.mailInteraction)) predicates.push(filters.mailInteraction === "unsubscribed"
    ? sql`b.is_unsubscribed` : filters.mailInteraction === "demo_clicked"
      ? sql`b.demo_clicked_at IS NOT NULL`
      : filters.mailInteraction === "demo_no_click"
        ? sql`b.demo_tracked AND b.demo_clicked_at IS NULL`
        : sql`b.membership_id IS NOT NULL AND b.engagement=${filters.mailInteraction}`);
  if (selected(filters.campaignId)) predicates.push(sql`EXISTS(SELECT 1 FROM campaign_events c WHERE c.agency_id=b.membership_id AND c.id=${filters.campaignId})`);
  if (filters.callFrom || filters.callTo) predicates.push(sql`b.call_date IS NOT NULL ${dateBounds(sql`b.call_date`,filters.callFrom,filters.callTo)}`);
  if (filters.followFrom || filters.followTo) predicates.push(sql`b.follow_up IS NOT NULL ${dateBounds(sql`b.follow_up`,filters.followFrom,filters.followTo)}`);
  const sent = sentPeriod(filters);
  if (sent) predicates.push(sent);
  const trimmedDocument = sql`btrim(b.document_no, E' \\t\\r\\n')`;
  const documentSort = filters.sortBy === "documentNo" ? sql`,
    CASE WHEN ${trimmedDocument} ~ '^[0-9]+$' THEN ltrim(${trimmedDocument},'0') END AS document_digits,
    NULLIF(${trimmedDocument},'') AS document_text` : empty;
  return sql`${projections(filters)}, result_rows AS (
    SELECT b.*, membership_id AS row_id ${documentSort} FROM businesses b
    ${predicates.length ? sql`WHERE ${Prisma.join(predicates," AND ")}` : empty}
  )`;
}

function order(filters: AgencyListFilters) {
  const direction = filters.sortOrder === "desc" ? sql`DESC` : sql`ASC`;
  if (filters.sortBy === "documentNo") {
    // Significant digit count followed by bytewise digits compares any length
    // numerically, including imported numbers outside PostgreSQL integer ranges.
    return sql`length(r.document_digits) ${direction} NULLS LAST,
      r.document_digits COLLATE "C" ${direction} NULLS LAST,
      (CASE WHEN r.document_digits IS NULL THEN r.document_text END) COLLATE "C" ${direction} NULLS LAST,
      r.row_id ASC`;
  }
  const cols: Record<string,string> = {
    name:"company_name", createdAt:"created_at", mailDate:"sent_at", demoClickDate:"demo_clicked_at",
    callDate:"call_date", followUp:"follow_up", stage:"sales_stage", representative:"representative_name",
  };
  const key = filters.sortBy || "name";
  const col = Object.hasOwn(cols,key) ? cols[key] : "company_name";
  return sql`r.${Prisma.raw(col)} ${direction} NULLS LAST, r.row_id ASC`;
}

export type MembershipChoice = { id: string; categoryId: string; name: string; formType: "SHORT" | "TRAVEL_AGENCY" };
export type AgencyListRow = {
  id: string; businessId: string; agencyId: string | null; companyName: string; documentNo: string | null;
  authorizedPerson: string | null; website: string | null; instagramUrl: string | null; btkZone: string | null; sector: string | null;
  contacts: SharedContact[]; province: string | null; district: string | null; memberships: MembershipChoice[];
  representativeId: string | null; representativeName: string | null; salesStage: string | null;
  status: string | null; isUnsubscribed: boolean; mailStatus: string | null; mailInteraction: string | null;
  mailDate: string | null; openedAt: string | null; clickedAt: string | null; campaignName: string | null;
  demoClickedAt: string | null; demoTracked: boolean;
  callDate: string | null; callStatus: string | null; callContent: string | null;
  followUp: string | null; nextAction: string | null; taskId: string | null; lastActivity: string | null;
};

function rowProjection() {
  const date = (col: Prisma.Sql) => sql`to_char(${col},'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
  return sql`r.row_id AS id,r.identity_id AS "businessId",r.membership_id AS "agencyId",
    r.company_name AS "companyName",r.document_no AS "documentNo",r.authorized_person AS "authorizedPerson",
    r.website,r.instagram_url AS "instagramUrl",r.btk_zone AS "btkZone",r.sector,r.contacts,r.province,r.district,
    COALESCE(mc.memberships,'[]'::jsonb) AS memberships,
    r.representative_id AS "representativeId",r.representative_name AS "representativeName",
    r.sales_stage AS "salesStage",r.status AS status,
    r.is_unsubscribed AS "isUnsubscribed",
    r.mail_state AS "mailStatus",CASE WHEN r.is_unsubscribed THEN 'unsubscribed' ELSE r.engagement END AS "mailInteraction",
    ${date(sql`CASE WHEN r.mail_state='SENT' THEN r.sent_at END`)} AS "mailDate",${date(sql`CASE WHEN r.mail_state='SENT' THEN r.opened_at END`)} AS "openedAt",
    ${date(sql`CASE WHEN r.mail_state='SENT' THEN r.clicked_at END`)} AS "clickedAt",r.campaign_name AS "campaignName",
    ${date(sql`r.demo_clicked_at`)} AS "demoClickedAt",r.demo_tracked AS "demoTracked",
    ${date(sql`r.call_date`)} AS "callDate",r.call_result AS "callStatus",r.call_content AS "callContent",
    ${date(sql`r.follow_up`)} AS "followUp",r.next_action AS "nextAction",r.task_id AS "taskId",
    ${date(sql`r.last_activity`)} AS "lastActivity"`;
}

export async function listCategoryAgencies(params: ListParams) {
  const size = agencyPageSizes.includes(params.take as typeof agencyPageSizes[number]) ? params.take! : 50;
  const page = params.page || 1;
  const [result] = await prisma.$queryRaw<{ total: number; currentPage: number; data: AgencyListRow[] }[]>(sql`
    ${filtered(params)}, totals AS (SELECT count(*)::int AS total FROM result_rows),
    paging AS (SELECT total, CASE WHEN ${(page-1)*size} < total THEN ${page}::int ELSE 1 END AS current_page FROM totals),
    page_items AS (SELECT r.* FROM result_rows r ORDER BY ${order(params)}
      LIMIT ${size} OFFSET (SELECT (current_page-1)::bigint*${size} FROM paging)),
    hydrated AS (SELECT ${rowProjection()}, row_number() OVER (ORDER BY ${order(params)}) AS ordinal
      FROM page_items r LEFT JOIN membership_choices mc ON mc.identity_id=r.identity_id)
    SELECT total,current_page AS "currentPage",
      COALESCE((SELECT jsonb_agg(to_jsonb(h)-'ordinal' ORDER BY h.ordinal) FROM hydrated h),'[]'::jsonb) AS data FROM paging
  `);
  return result;
}

export async function exportCategoryAgencies(filters: AgencyListFilters, db: Prisma.TransactionClient = prisma, ids?: string[]) {
  return db.$queryRaw<AgencyListRow[]>(sql`
    ${filtered(filters)} SELECT ${rowProjection()} FROM result_rows r
    LEFT JOIN membership_choices mc ON mc.identity_id=r.identity_id
    ${ids ? sql`WHERE r.row_id = ANY(${ids}::text[])` : empty} ORDER BY ${order(filters)}
  `);
}

export async function resolveAgencyIds(filters: AgencyListFilters, ids?: string[], excluded: string[] = [], db: Prisma.TransactionClient = prisma) {
  const rows = await db.$queryRaw<{ id: string }[]>(sql`
    ${filtered(filters)} SELECT r.row_id AS id FROM result_rows r
    WHERE ${ids ? sql`r.row_id=ANY(${ids}::text[])` : sql`TRUE`}
      AND NOT (r.row_id=ANY(${excluded}::text[])) ORDER BY r.row_id
  `);
  return rows.map(row => row.id);
}

export type AgencyFilterOptions = {
  btkZones: string[]; provinces: string[]; districts: string[]; sectors: string[];
  campaigns: { id: string; name: string }[]; representatives: { id: string; name: string | null }[];
  mailInteractions: string[]; callStatuses: string[]; mailStatuses: string[];
};
export async function categoryFilterOptions(categoryId: string, btkZone?: string, province?: string, allowedCategoryIds?: string[], taskOwnerId?: string, personalTaskOwnerId?: string) {
  const zoneCondition = selected(btkZone) ? sql`AND ${fold(sql`trim(btk_zone)`)} = ${fold(sql`${btkZone!.trim()}::text`)}` : empty;
  const provinceCondition = sql`AND ${fold(sql`trim(province)`)} = ${fold(sql`${province?.trim() || null}::text`)}`;
  const [options] = await prisma.$queryRaw<AgencyFilterOptions[]>(sql`
    ${projections({ categoryId,allowedCategoryIds,taskOwnerId,personalTaskOwnerId })}
    SELECT ARRAY(SELECT min(trim(btk_zone)) FROM businesses WHERE NULLIF(trim(btk_zone),'') IS NOT NULL GROUP BY ${fold(sql`trim(btk_zone)`)} ORDER BY 1) AS "btkZones",
      ARRAY(SELECT min(trim(province)) FROM businesses WHERE NULLIF(trim(province),'') IS NOT NULL ${zoneCondition} GROUP BY ${fold(sql`trim(province)`)} ORDER BY 1) AS provinces,
      ARRAY(SELECT min(trim(district)) FROM businesses WHERE NULLIF(trim(district),'') IS NOT NULL ${zoneCondition} ${provinceCondition} GROUP BY ${fold(sql`trim(district)`)} ORDER BY 1) AS districts,
      ARRAY(SELECT min(trim(sector)) FROM businesses WHERE NULLIF(trim(sector),'') IS NOT NULL GROUP BY ${fold(sql`trim(sector)`)} ORDER BY 1) AS sectors,
      ARRAY(SELECT DISTINCT engagement FROM businesses
        UNION SELECT 'unsubscribed' WHERE EXISTS(SELECT 1 FROM businesses WHERE is_unsubscribed)
        UNION SELECT 'demo_clicked' UNION SELECT 'demo_no_click' ORDER BY 1) AS "mailInteractions",
      ARRAY(SELECT DISTINCT call_result FROM businesses WHERE membership_id IS NOT NULL ORDER BY 1) AS "callStatuses",
      ARRAY(SELECT DISTINCT COALESCE(mail_state,'none') FROM businesses WHERE membership_id IS NOT NULL ORDER BY 1) AS "mailStatuses",
      (SELECT COALESCE(jsonb_agg(jsonb_build_object('id',u.id,'name',COALESCE(u.name,u.email)) ORDER BY u.name,u.id),'[]'::jsonb)
       FROM users u WHERE u.id IN (SELECT representative_id FROM scoped)) AS representatives,
      (SELECT COALESCE(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name) ORDER BY c.name,c.id),'[]'::jsonb)
       FROM (SELECT DISTINCT id,name FROM campaign_events) c) AS campaigns
  `);
  return options;
}
export async function categoryDistricts(province: string, categoryId: string, btkZone?: string) {
  return (await categoryFilterOptions(categoryId,btkZone,province)).districts;
}

