import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";

export interface AgencyListFilters {
  categoryId: string;
  search?: string;
  pitchStatus?: string;
  campaignFilter?: string;
  dateFrom?: string;
  dateTo?: string;
  mailInteraction?: string;
  representativeId?: string;
  callStatusFilter?: string;
  btkZone?: string;
  province?: string;
  district?: string;
  sector?: string;
  sortBy?: string;
  sortOrder?: string;
}

type ListParams = AgencyListFilters & { page?: number; skip?: number; take?: number };
const selected = (value?: string) => Boolean(value && value !== "all");
const { sql, empty } = Prisma;

function categoryScope(categoryId: string) {
  if (!categoryId?.trim() || categoryId === "all") throw new Error("Bir kategori seçin.");
  return sql`SELECT id, company_name, document_no, created_at, authorized_person,
             representative_id, is_unsubscribed, btk_zone, sector FROM agencies
             WHERE category_id = ${categoryId} AND status <> 'DELETED'`;
}

// The three DISTINCT ON projections each produce at most one row per business.
// A tie in timestamp resolves in the same order as the detail-fetch queries below.
function projections(categoryId: string) {
  return sql`
    WITH scoped AS (${categoryScope(categoryId)}),
    primary_contact AS (
      SELECT DISTINCT ON (c.agency_id) c.agency_id, c.province, c.district
      FROM contacts c JOIN scoped a ON a.id = c.agency_id
      ORDER BY c.agency_id, c.created_at, c.id
    ), latest_mail AS (
      SELECT DISTINCT ON (m.agency_id) m.agency_id, m.status, m.clicked_at, m.opened_at
      FROM mail_logs m JOIN scoped a ON a.id = m.agency_id
      ORDER BY m.agency_id, m.created_at DESC, m.id DESC
    ), latest_call AS (
      SELECT DISTINCT ON (v.agency_id) v.agency_id, v.call_status
      FROM activities v JOIN scoped a ON a.id = v.agency_id
      WHERE v.type = 'CALL_LOG'
      ORDER BY v.agency_id, v.created_at DESC, v.id DESC
    ), businesses AS (
      SELECT a.id, a.company_name, a.document_no, a.created_at, a.authorized_person,
             a.representative_id, a.is_unsubscribed, NULLIF(trim(a.btk_zone),'') AS zone,
             NULLIF(trim(c.province),'') AS province, NULLIF(trim(c.district),'') AS district,
             NULLIF(trim(a.sector),'') AS sector,
             CASE WHEN v.agency_id IS NULL THEN 'none'
                  ELSE COALESCE(v.call_status::text, 'unknown') END AS call_result,
             CASE WHEN m.agency_id IS NULL THEN 'no_mail'
                  WHEN m.status = 'FAILED' THEN 'failed'
                  WHEN m.status = 'PENDING' THEN 'pending'
                  WHEN m.clicked_at IS NOT NULL THEN 'clicked'
                  WHEN m.opened_at IS NOT NULL THEN 'opened'
                  ELSE 'sent_only' END AS engagement
      FROM scoped a LEFT JOIN primary_contact c ON c.agency_id = a.id
      LEFT JOIN latest_mail m ON m.agency_id = a.id
      LEFT JOIN latest_call v ON v.agency_id = a.id
    )`;
}

const fold = (value: Prisma.Sql) =>
  sql`lower(translate(normalize(${value}, NFC), 'ÇĞİIÖŞÜçğıöşüÂÎÛâîû', 'cgiiosucgiosuaiuaiu'))`;

const istanbulDay = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit",
});

function sentPeriod(filters: AgencyListFilters): Prisma.Sql | undefined {
  let from = filters.dateFrom || undefined;
  let through = filters.dateTo || undefined;
  const preset = filters.campaignFilter;
  if (!from && !through && selected(preset) && preset !== "never") {
    through = istanbulDay.format(new Date());
    const today = new Date(through + "T00:00:00Z");
    if (preset === "week") today.setUTCDate(today.getUTCDate() - (today.getUTCDay() + 6) % 7);
    else if (preset === "month") today.setUTCDate(1);
    else if (preset === "last_6_months" || preset === "last_12_months" || preset === "last_16_months") {
      const days = today.getUTCDate();
      today.setUTCDate(1);
      today.setUTCMonth(today.getUTCMonth() - Number(preset.split("_")[1]));
      const monthEnd = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0));
      today.setUTCDate(Math.min(days, monthEnd.getUTCDate()));
    } else if (preset !== "today") {
      return undefined;
    }
    from = today.toISOString().slice(0, 10);
  } else if (!from && !through && preset !== "never") {
    return undefined;
  }

  const sent = sentMail(from, through);
  return preset === "never" && !from && !through ? sql`NOT (${sent})` : sent;
}

// sent_at is a UTC timestamp without a time zone. Convert both local midnights in PostgreSQL.
function sentMail(from?: string, through?: string) {
  const bounds = sql`l.status = 'SENT' AND l.sent_at IS NOT NULL
    ${from ? sql`AND l.sent_at >= ((${from}::date::timestamp AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'UTC')` : empty}
    ${through ? sql`AND l.sent_at < (((${through}::date + 1)::timestamp AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'UTC')` : empty}`;
  const sentIds = sql`(
    SELECT l.agency_id FROM mail_logs l JOIN scoped a ON a.id = l.agency_id WHERE ${bounds}
    UNION ALL
    SELECT l.agency_id FROM campaign_logs l JOIN scoped a ON a.id = l.agency_id WHERE ${bounds}
  )`;
  return sql`b.id IN ${sentIds}`;
}

function filtered(filters: AgencyListFilters) {
  const predicates: Prisma.Sql[] = [];
  const term = filters.search?.trim();
  if (term) {
    const search = fold(sql`${term}::text`);
    predicates.push(sql`(strpos(${fold(sql`b.company_name`)}, ${search}) > 0 OR strpos(${fold(sql`b.document_no`)}, ${search}) > 0)`);
  }
  if (selected(filters.province)) predicates.push(sql`b.province = ${filters.province}`);
  if (selected(filters.district)) predicates.push(sql`b.district = ${filters.district}`);
  if (selected(filters.btkZone)) predicates.push(sql`b.zone = ${filters.btkZone}`);
  if (filters.sector) predicates.push(sql`${fold(sql`b.sector`)} = ${fold(sql`${filters.sector}::text`)}`);
  if (selected(filters.callStatusFilter)) predicates.push(sql`b.call_result = ${filters.callStatusFilter}`);
  if (selected(filters.representativeId)) {
    predicates.push(filters.representativeId === "unassigned" ? sql`b.representative_id IS NULL` : sql`b.representative_id = ${filters.representativeId}`);
  }
  if (selected(filters.mailInteraction)) {
    predicates.push(filters.mailInteraction === "unsubscribed" ? sql`b.is_unsubscribed` : sql`b.engagement = ${filters.mailInteraction}`);
  }
  if (filters.pitchStatus === "sent") predicates.push(sentMail());
  if (filters.pitchStatus === "pending") predicates.push(sql`NOT (${sentMail()})`);
  const period = sentPeriod(filters);
  if (period) predicates.push(period);
  return sql`${projections(filters.categoryId)}, matched AS (
    SELECT b.id, b.company_name, b.document_no, b.created_at, b.authorized_person, b.engagement
    FROM businesses b ${predicates.length ? sql`WHERE ${Prisma.join(predicates, " AND ")}` : empty}
  )`;
}

function order(filters: AgencyListFilters) {
  if (filters.sortBy === "documentNo") {
    return filters.sortOrder === "desc" ? sql`b.document_no DESC, b.id` : sql`b.document_no ASC, b.id`;
  }
  return sql`b.created_at DESC, b.id`;
}

const contactOrder = [{createdAt: "asc"}, {id: "asc"}] satisfies Prisma.ContactOrderByWithRelationInput[];
const latestFirst = [{createdAt: "desc"}, {id: "desc"}] as const;
const transactionOptions = {isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30000};

export async function listCategoryAgencies(params: ListParams) {
  const size = Math.max(1, Math.min(Number.isSafeInteger(params.take) ? params.take! : 50, 200));
  const requested = params.page ?? Math.floor((params.skip ?? 0) / size) + 1;
  const page = Number.isSafeInteger(requested) && requested > 0 && Number.isSafeInteger(requested * size) ? requested : 1;
  return prisma.$transaction(async tx => {
    const records = await tx.$queryRaw<{ id: string | null; engagement: string; total: number; currentPage: number }[]>(sql`
      ${filtered(params)}, totals AS (SELECT count(*)::int AS total FROM matched),
      paging AS (SELECT total, CASE WHEN ${(page - 1) * size} < total THEN ${page}::integer ELSE 1 END AS current_page FROM totals),
      page_items AS (SELECT id, engagement, created_at, document_no FROM matched b ORDER BY ${order(params)}
        LIMIT ${size} OFFSET (SELECT (current_page - 1)::bigint * ${size} FROM paging))
      SELECT pg.total, pg.current_page AS "currentPage", b.id, b.engagement
      FROM paging pg LEFT JOIN page_items b ON true ORDER BY ${order(params)}`);
    const ids = records.flatMap(row => row.id ? [row.id] : []);
    const items = ids.length ? await tx.agency.findMany({
      where: {categoryId: params.categoryId, id: {in: ids}},
      select: {
        id: true, companyName: true, documentNo: true, website: true, btkZone: true, sector: true,
        authorizedPerson: true, status: true, isUnsubscribed: true, lastInteractionAt: true,
        categoryId: true, category: {select: {id: true, name: true}},
        contacts: {orderBy: contactOrder, take: 1},
        representative: {select: {id: true, name: true}},
        activities: {where: {type: "CALL_LOG"}, orderBy: [...latestFirst], take: 1, select: {createdAt:true, callStatus:true, content:true}},
        mailLogs: {orderBy: [...latestFirst], take: 1, select: {
          id:true, status:true, sentAt:true, createdAt:true, openedAt:true, clickedAt:true, sentBy:{select:{name:true}},
        }},
      },
    }) : [];
    const byId = new Map(items.map(row => [row.id, row]));
    return {
      total: records[0].total, currentPage: records[0].currentPage,
      data: records.flatMap(row => {
        const agency = row.id && byId.get(row.id);
        return agency ? [{...agency, mailInteraction: row.engagement}] : [];
      }),
    };
  }, transactionOptions);
}

export async function exportCategoryAgencies(filters: AgencyListFilters, db: Prisma.TransactionClient = prisma) {
  type ExportContact = {phone: string | null; email: string | null; address: string | null; province: string | null; district: string | null};
  type ExportRow = {
    id: string; companyName: string; documentNo: string; authorizedPerson: string | null;
    website: string | null; btkZone: string | null; sector: string | null; category: {name: string; slug: string}; contacts: ExportContact[];
  };
  return db.$queryRaw<ExportRow[]>(sql`
    ${filtered(filters)}, addresses AS (
      SELECT c.agency_id, jsonb_agg(jsonb_build_object('phone', c.phone, 'email', c.email,
        'address', c.address, 'province', c.province, 'district', c.district)
        ORDER BY c.created_at, c.id) AS contacts
      FROM contacts c JOIN matched b ON b.id = c.agency_id GROUP BY c.agency_id
    )
    SELECT b.id, b.company_name AS "companyName", b.document_no AS "documentNo",
      b.authorized_person AS "authorizedPerson", a.website, a.btk_zone AS "btkZone", a.sector,
      jsonb_build_object('name', cat.name, 'slug', cat.slug) AS category, COALESCE(c.contacts, '[]'::jsonb) AS contacts
    FROM matched b
    JOIN agencies a ON a.id = b.id
    JOIN business_categories cat ON cat.id = ${filters.categoryId}
    LEFT JOIN addresses c ON c.agency_id = b.id
    ORDER BY ${order(filters)}`);
}

type QualityCounts = {
  uncategorized: number; missingProvince: number; missingAuthorizedPerson: number;
  missingCall: number; missingCallStatus: number;
};

const qualityCounts = sql`
  SELECT (SELECT count(*)::int FROM agencies WHERE status <> 'DELETED' AND category_id IS NULL) AS uncategorized,
    count(*) FILTER (WHERE province IS NULL)::int AS "missingProvince",
    count(*) FILTER (WHERE NULLIF(trim(authorized_person),'') IS NULL)::int AS "missingAuthorizedPerson",
    count(*) FILTER (WHERE call_result = 'none')::int AS "missingCall",
    count(*) FILTER (WHERE call_result = 'unknown')::int AS "missingCallStatus"
  FROM businesses`;

export async function categoryFilterOptions(categoryId: string, btkZone?: string, province?: string) {
  type Options = {
    btkZones: string[]; provinces: string[]; districts: string[]; mailInteractions: string[]; sectors: string[];
    callStatuses: string[]; representatives: {id: string; name: string | null}[]; quality: QualityCounts;
  };
  const zoneCondition = selected(btkZone) ? sql`AND zone = ${btkZone}` : empty;
  const options = await prisma.$queryRaw<Options[]>(sql`
    ${projections(categoryId)}
    SELECT ARRAY(SELECT DISTINCT zone FROM businesses WHERE zone IS NOT NULL ORDER BY 1) AS "btkZones",
      ARRAY(SELECT min(sector) FROM businesses WHERE sector IS NOT NULL GROUP BY ${fold(sql`sector`)} ORDER BY 1) AS sectors,
      ARRAY(SELECT DISTINCT province FROM businesses WHERE province IS NOT NULL ${zoneCondition} ORDER BY 1) AS provinces,
      ARRAY(SELECT DISTINCT district FROM businesses WHERE district IS NOT NULL ${zoneCondition}
        AND province = ${selected(province) ? province : null}::text ORDER BY 1) AS districts,
      ARRAY(SELECT DISTINCT engagement FROM businesses
        UNION SELECT 'unsubscribed' WHERE EXISTS(SELECT 1 FROM businesses WHERE is_unsubscribed)
        ORDER BY 1) AS "mailInteractions",
      ARRAY(SELECT DISTINCT call_result FROM businesses ORDER BY 1) AS "callStatuses",
      (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', u.id, 'name', COALESCE(NULLIF(u.name, ''), u.email))
        ORDER BY u.name, u.id), '[]'::jsonb) FROM users u
        WHERE u.id IN (SELECT representative_id FROM businesses)) AS representatives,
      (SELECT to_jsonb(q) FROM (${qualityCounts}) q) AS quality`);
  return options[0];
}

export async function categoryDistricts(province: string, categoryId: string, btkZone?: string) {
  const rows = await prisma.$queryRaw<{district:string}[]>(sql`${projections(categoryId)}
    SELECT DISTINCT district FROM businesses WHERE province = ${province} AND district IS NOT NULL
    ${selected(btkZone) ? sql`AND zone = ${btkZone}` : empty} ORDER BY district`);
  return rows.map(row => row.district);
}
