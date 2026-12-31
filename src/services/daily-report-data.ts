import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { callLabels } from "@/lib/agency-labels";
import { accountLimit, categoryLimit } from "@/lib/bulk/policy";
import type { DailyReportCategory } from "@/lib/daily-report";
import { businessCategoryOrder } from "./BusinessCategoryService";
import { firstDemoClicks } from "./demo-report-data";

type Tx = Prisma.TransactionClient;
type StaffRow = {
  categoryId: string;
  name: string;
  calls: number;
  sent: number;
  positive: number;
  contacts: { company: string; status: string | null; note: string | null }[];
};
type Period = { from: Prisma.Sql; until: Prisma.Sql };
type AttentionRow = { categoryId: string; kind: "waiting" | "bounced"; label: string };

async function dayStaff(tx: Tx, { from, until }: Period) {
  return tx.$queryRaw<StaffRow[]>`
    WITH calls AS (
      SELECT a.category_id, v.creator_id AS person, a.company_name, v.call_status::text AS result,
        left(trim(regexp_replace(v.content,'[[:space:]]+',' ','g')),90) AS content,
        row_number() OVER (PARTITION BY a.category_id,v.creator_id ORDER BY v.created_at DESC,v.id DESC) AS rank
      FROM activities v JOIN agencies a ON a.id=v.agency_id
      WHERE a.category_id IS NOT NULL AND a.status<>'DELETED' AND v.type='CALL_LOG'
        AND v.created_at >= ${from} AND v.created_at < ${until}
    ), call_totals AS (
      SELECT category_id, person, count(*)::int AS calls, count(*) FILTER (WHERE result='GOOD')::int AS positive,
        jsonb_agg(jsonb_build_object('company',company_name,'status',result,'note',nullif(trim(content),''))
          ORDER BY rank) FILTER (WHERE rank<=10) AS contacts
      FROM calls GROUP BY category_id, person
    ), sends AS (
      -- Current bulk dispatch also creates one mail_log. Its bulk job and SMTP receipt are not extra messages.
      SELECT a.category_id,m.sent_by_id AS person FROM mail_logs m JOIN agencies a ON a.id=m.agency_id
      WHERE a.category_id IS NOT NULL AND a.status<>'DELETED' AND m.status='SENT'
        AND coalesce(m.sent_at,m.created_at)>=${from} AND coalesce(m.sent_at,m.created_at)<${until}
      UNION ALL
      SELECT a.category_id,c.owner_id FROM campaign_logs l JOIN campaigns c ON c.id=l.campaign_id JOIN agencies a ON a.id=l.agency_id
      WHERE a.category_id IS NOT NULL AND a.status<>'DELETED' AND l.status='SENT'
        AND coalesce(l.sent_at,l.created_at)>=${from} AND coalesce(l.sent_at,l.created_at)<${until}
    ), mail_totals AS (
      SELECT category_id,person,count(*)::int AS sent FROM sends GROUP BY category_id,person
    ), people AS (
      -- Include authorized active staff with zero activity, plus actual authors of historical events.
      SELECT c.id AS category_id,u.id AS person FROM users u JOIN roles r ON r.id=u.role_id JOIN business_categories c
        ON (r.name='Super Admin' OR ((r.report_all_categories OR c.id=ANY(r.report_category_ids))
          AND (u.category_all_categories OR c.id=ANY(u.category_ids))))
      WHERE u.is_active
      UNION SELECT category_id,person FROM mail_totals
      UNION SELECT category_id,person FROM call_totals
    )
    SELECT p.category_id AS "categoryId",coalesce(nullif(trim(u.name),''),u.email,'Personel kaydedilmemiş') AS name,
      coalesce(t.calls,0) AS calls,coalesce(m.sent,0) AS sent,coalesce(t.positive,0) AS positive,
      coalesce(t.contacts,'[]'::jsonb) AS contacts
    FROM people p LEFT JOIN users u ON u.id=p.person
    LEFT JOIN call_totals t ON t.category_id=p.category_id AND t.person IS NOT DISTINCT FROM p.person
    LEFT JOIN mail_totals m ON m.category_id=p.category_id AND m.person IS NOT DISTINCT FROM p.person
    ORDER BY name,p.person NULLS LAST`;
}

async function attentionRows(tx: Tx, { from, until }: Period) {
  return tx.$queryRaw<AttentionRow[]>`
    WITH repeat_calls AS (
      SELECT a.category_id,a.id AS agency_id,a.company_name,v.created_at,v.content AS note
      FROM activities v JOIN agencies a ON a.id=v.agency_id
      WHERE a.status<>'DELETED' AND a.category_id IS NOT NULL AND v.type='CALL_LOG' AND v.call_status='NORMAL'
        AND v.created_at<${until}
        AND NOT EXISTS (SELECT 1 FROM activities newer WHERE newer.agency_id=a.id AND newer.type='CALL_LOG'
          AND (newer.created_at,newer.id)>(v.created_at,v.id) AND newer.created_at<${until})
    ), followups AS (
      SELECT a.category_id,a.id AS agency_id,a.company_name,t.due_date AS created_at,t.content AS note
      FROM activities t JOIN agencies a ON a.id=t.agency_id
      WHERE a.status<>'DELETED' AND a.category_id IS NOT NULL AND t.type='SELF_REMINDER' AND t.due_date<${until}
        AND t.created_at<${until} AND (t.status='PENDING' OR t.updated_at>=${until})
    ), waiting AS (
      SELECT DISTINCT ON (category_id,agency_id) category_id,agency_id,company_name,created_at,
        trim(regexp_replace(note,'[[:space:]]+',' ','g')) AS short_note
      FROM (SELECT * FROM repeat_calls UNION ALL SELECT * FROM followups) q
      ORDER BY category_id,agency_id,created_at DESC,note
    ), feedback AS (
      SELECT j."categoryId" AS category_id,lower(trim(j.email)) AS email,j."finishedAt" AS at
      FROM bulk_jobs j WHERE j.quota_attempt='' AND j.state IN ('BOUNCED','REJECTED') AND j."finishedAt">=${from} AND j."finishedAt"<${until}
      UNION ALL
      SELECT j."categoryId",lower(trim(j.email)),h."createdAt" FROM bulk_audit h JOIN bulk_jobs j ON j.id=h.detail->>'jobId'
      WHERE h.action IN ('BOUNCED','REJECTED') AND h."createdAt">=${from} AND h."createdAt"<${until}
    ), items AS (
      SELECT category_id,'waiting' AS kind,company_name ||
        CASE WHEN nullif(short_note,'') IS NULL THEN '' WHEN length(short_note)>75 THEN ' — '||left(short_note,74)||'…'
          ELSE ' — '||short_note END AS label,created_at AS at,agency_id AS item
      FROM waiting UNION ALL
      SELECT category_id,'bounced',email,max(at),email FROM feedback WHERE email<>'' GROUP BY category_id,email
    ), ranked AS (
      SELECT *,row_number() OVER (PARTITION BY category_id,kind ORDER BY at DESC,item) AS rank FROM items
    )
    SELECT category_id AS "categoryId",kind,label FROM ranked WHERE rank<=5 ORDER BY category_id,kind,rank`;
}

async function reachedLimits(tx: Tx, start: Date, end: Date) {
  const attempts = await tx.bulkJob.groupBy({
    by: ["categoryId", "accountId"],
    where: { attemptedAt: { gte: start, lt: end } },
    _count: true,
  });
  const limits = new Map<string, string[]>();
  if (!attempts.length) return limits;

  const byCategory = new Map<string, number>();
  const byAccount = new Map<string, number>();
  const accountsUsed = new Map<string, Set<string>>();
  let total = 0;
  for (const row of attempts) {
    total += row._count;
    byCategory.set(row.categoryId, (byCategory.get(row.categoryId) || 0) + row._count);
    if (row.accountId) {
      byAccount.set(row.accountId, (byAccount.get(row.accountId) || 0) + row._count);
      const ids = accountsUsed.get(row.categoryId) || new Set<string>();
      ids.add(row.accountId);
      accountsUsed.set(row.categoryId, ids);
    }
  }
  const [policy, accounts, queued] = await Promise.all([
    tx.bulkPolicy.findUnique({ where: { id: 1 }, select: { dailyLimit: true } }),
    tx.smtpAccount.findMany({
      where: { id: { in: [...byAccount.keys()] } },
      select: { id: true, name: true, dailyLimit: true, lastBulkAt: true, warmStarted: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    }),
    tx.bulkRun.findMany({
      where: { createdAt: { lt: end }, jobs: { some: { state: "QUEUED" } } },
      select: { categoryId: true, accountIds: true },
      distinct: ["categoryId", "accountIds"],
    }),
  ]);
  const pending = new Set<string>();
  for (const run of queued) {
    pending.add(run.categoryId);
    const ids = accountsUsed.get(run.categoryId) || new Set<string>();
    for (const id of run.accountIds) ids.add(id);
    accountsUsed.set(run.categoryId, ids);
  }
  const reference = new Date(Math.min(Date.now(), end.getTime() - 1));
  for (const id of new Set([...byCategory.keys(), ...pending])) {
    const lines: string[] = [];
    if ((byCategory.get(id) || 0) >= categoryLimit)
      lines.push(`Kategori günlük limiti doldu (${categoryLimit}).`);
    if (policy && total >= policy.dailyLimit && pending.has(id))
      lines.push("Bu kategorideki gönderimler genel günlük limit nedeniyle bekliyor.");
    for (const account of accounts) {
      if (!accountsUsed.get(id)?.has(account.id)) continue;
      const cap = accountLimit(account, reference);
      if ((byAccount.get(account.id) || 0) >= cap)
        lines.push(`${account.name} gönderici hesabının günlük limiti doldu (${cap}).`);
    }
    limits.set(id, lines.slice(0, 5));
  }
  return limits;
}

type PeriodicDetails = NonNullable<DailyReportCategory["periodic"]>;
type CountRow = { categoryId: string; metric: string; count: number };
type PeriodicAlert = { categoryId: string; kind: "hotLeads" | "overdue" | "limits"; label: string };

function emptyPeriodic(): PeriodicDetails {
  return { opened: 0, clicked: 0, demoClicked: 0, tasksCreated: 0, tasksCompleted: 0, notes: 0,
    previous: { calls: 0, sent: 0, newBusinesses: 0, tasksCompleted: 0, opened: 0, clicked: 0, demoClicked: 0 },
    hotLeads: [], overdue: [] };
}

async function periodicCounts(tx: Tx, {from, until}: Period, previous: Prisma.Sql) {
  return tx.$queryRaw<CountRow[]>`
    WITH eligible AS (
      SELECT id,category_id,created_at FROM agencies WHERE status<>'DELETED' AND category_id IS NOT NULL
    ), mail AS (
      SELECT a.category_id,coalesce(m.sent_at,m.created_at) AS sent_at,m.opened_at,m.clicked_at
      FROM mail_logs m JOIN eligible a ON a.id=m.agency_id WHERE m.status='SENT'
      UNION ALL
      SELECT a.category_id,coalesce(l.sent_at,l.created_at),NULL::timestamp,NULL::timestamp
      FROM campaign_logs l JOIN eligible a ON a.id=l.agency_id WHERE l.status='SENT'
    ), first_demo AS (
      ${firstDemoClicks(until)}
    ), metrics AS (
      SELECT category_id,'opened' AS metric,count(*)::int AS count FROM mail
        WHERE opened_at>=${from} AND opened_at<${until} GROUP BY category_id
      UNION ALL SELECT category_id,'clicked',count(*)::int FROM mail
        WHERE clicked_at>=${from} AND clicked_at<${until} GROUP BY category_id
      UNION ALL SELECT category_id,'demoClicked',count(*)::int FROM first_demo
        WHERE category_id IS NOT NULL AND first_clicked_at>=${from} AND first_clicked_at<${until} GROUP BY category_id
      UNION ALL SELECT a.category_id,'tasksCreated',count(*)::int FROM activities v JOIN eligible a ON a.id=v.agency_id
        WHERE v.type='TASK_ASSIGNMENT' AND v.created_at>=${from} AND v.created_at<${until} GROUP BY a.category_id
      UNION ALL SELECT a.category_id,'tasksCompleted',count(*)::int FROM activities v JOIN eligible a ON a.id=v.agency_id
        WHERE v.type='TASK_ASSIGNMENT' AND v.status='COMPLETED' AND v.updated_at>=${from} AND v.updated_at<${until} GROUP BY a.category_id
      UNION ALL SELECT a.category_id,'notes',count(*)::int FROM conversations c JOIN eligible a ON a.id=c.agency_id
        WHERE c.channel_type='MANUAL_NOTE' AND c.created_at>=${from} AND c.created_at<${until} GROUP BY a.category_id
      UNION ALL SELECT a.category_id,'previous.calls',count(*)::int FROM activities v JOIN eligible a ON a.id=v.agency_id
        WHERE v.type='CALL_LOG' AND v.created_at>=${previous} AND v.created_at<${from} GROUP BY a.category_id
      UNION ALL SELECT category_id,'previous.sent',count(*)::int FROM mail
        WHERE sent_at>=${previous} AND sent_at<${from} GROUP BY category_id
      UNION ALL SELECT category_id,'previous.opened',count(*)::int FROM mail
        WHERE opened_at>=${previous} AND opened_at<${from} GROUP BY category_id
      UNION ALL SELECT category_id,'previous.clicked',count(*)::int FROM mail
        WHERE clicked_at>=${previous} AND clicked_at<${from} GROUP BY category_id
      UNION ALL SELECT category_id,'previous.demoClicked',count(*)::int FROM first_demo
        WHERE category_id IS NOT NULL AND first_clicked_at>=${previous} AND first_clicked_at<${from} GROUP BY category_id
      UNION ALL SELECT category_id,'previous.newBusinesses',count(*)::int FROM eligible
        WHERE created_at>=${previous} AND created_at<${from} GROUP BY category_id
      UNION ALL SELECT a.category_id,'previous.tasksCompleted',count(*)::int FROM activities v JOIN eligible a ON a.id=v.agency_id
        WHERE v.type='TASK_ASSIGNMENT' AND v.status='COMPLETED' AND v.updated_at>=${previous} AND v.updated_at<${from} GROUP BY a.category_id
    ) SELECT category_id AS "categoryId",metric,count FROM metrics`;
}

async function periodicAlerts(tx: Tx, {from, until}: Period) {
  return tx.$queryRaw<PeriodicAlert[]>`
    WITH leads AS (
      SELECT a.category_id,a.id,a.company_name,max(m.clicked_at) AS clicked_at
      FROM mail_logs m JOIN agencies a ON a.id=m.agency_id
      WHERE a.status<>'DELETED' AND a.category_id IS NOT NULL AND m.status='SENT'
        AND m.clicked_at>=${from} AND m.clicked_at<${until}
      GROUP BY a.category_id,a.id,a.company_name
    ), days AS (
      SELECT "categoryId" AS category_id,("attemptedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Istanbul')::date AS day
      FROM bulk_jobs WHERE "attemptedAt">=${from} AND "attemptedAt"<${until}
      GROUP BY 1,2 HAVING count(*)>=${categoryLimit}
    ), items AS (
      SELECT category_id,'hotLeads' AS kind,company_name AS label,clicked_at AS at,id AS item FROM leads
      UNION ALL SELECT a.category_id,'overdue',a.company_name || ' — ' ||
        left(trim(regexp_replace(v.content,'[[:space:]]+',' ','g')),80) || ' (' || coalesce(u.name,'Atanmamış') || ')',
        v.due_date,v.id FROM activities v JOIN agencies a ON a.id=v.agency_id LEFT JOIN users u ON u.id=v.assigned_to_id
        WHERE a.status<>'DELETED' AND a.category_id IS NOT NULL AND v.type='TASK_ASSIGNMENT' AND v.status='PENDING'
          AND v.created_at<${until} AND v.due_date<${until}
      UNION ALL SELECT category_id,'limits',to_char(day,'DD.MM.YYYY'),day::timestamp,day::text FROM days
    ), ranked AS (
      SELECT *,row_number() OVER (PARTITION BY category_id,kind ORDER BY
        CASE WHEN kind='overdue' THEN at END ASC,at DESC,item) AS rank FROM items
    ) SELECT category_id AS "categoryId",kind,label FROM ranked WHERE rank<=5 ORDER BY category_id,kind,rank`;
}

export async function collectDailyCategories(start: Date, end: Date, previousStart?: Date): Promise<DailyReportCategory[]> {
  if (!Number.isFinite(+start) || !Number.isFinite(+end) || start >= end)
    throw new RangeError("Rapor tarih aralığı geçersiz.");
  if (previousStart && (!Number.isFinite(+previousStart) || previousStart >= start))
    throw new RangeError("Önceki rapor tarih aralığı geçersiz.");

  const period = {
    from: Prisma.sql`(${start}::timestamptz AT TIME ZONE 'UTC')`,
    until: Prisma.sql`(${end}::timestamptz AT TIME ZONE 'UTC')`,
  };
  return prisma.$transaction(async tx => {
    // Prisma maps DateTime to UTC timestamp columns. ORM date comparisons need the same session time zone.
    await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
    const categories = await tx.businessCategory.findMany({
      select: { id: true, name: true }, orderBy: businessCategoryOrder,
    });
    const byId = new Map<string, DailyReportCategory>(categories.map(({ id, name }) => [id, {
      name, calls: 0, newBusinesses: 0, sent: 0, positive: 0,
      staff: [], attention: { waiting: [], bounced: [], limits: [] },
      ...(previousStart ? { periodic: emptyPeriodic() } : {}),
    }]));
    if (!byId.size) return [];

    const [added, staff, alerts, limits, counts, periodAlerts] = await Promise.all([
      tx.agency.groupBy({
        by: ["categoryId"],
        where: { categoryId: { not: null }, status: { not: "DELETED" }, createdAt: { gte: start, lt: end } },
        _count: true,
      }),
      dayStaff(tx, period),
      attentionRows(tx, period),
      previousStart ? Promise.resolve(new Map<string, string[]>()) : reachedLimits(tx, start, end),
      previousStart ? periodicCounts(tx, period, Prisma.sql`(${previousStart}::timestamptz AT TIME ZONE 'UTC')`) : [],
      previousStart ? periodicAlerts(tx, period) : [],
    ]);
    for (const row of added) {
      const category = row.categoryId && byId.get(row.categoryId);
      if (category) category.newBusinesses = row._count;
    }
    for (const row of staff) {
      const category = byId.get(row.categoryId);
      if (!category) continue;
      category.calls += row.calls;
      category.positive += row.positive;
      category.sent += row.sent;
      category.staff.push({
        name: row.name, calls: row.calls, sent: row.sent,
        contacts: row.contacts.map(c => ({
          company: c.company,
          result: callLabels[c.status || "unknown"] || "Sonuç kaydedilmedi",
          ...(c.note ? { note: c.note } : {}),
        })),
      });
    }
    for (const { categoryId, kind, label } of alerts)
      byId.get(categoryId)?.attention[kind].push(label);
    for (const [categoryId, lines] of limits) {
      const category = byId.get(categoryId);
      if (category) category.attention.limits = lines;
    }
    for (const row of counts) {
      const p = byId.get(row.categoryId)?.periodic;
      if (!p) continue;
      if (row.metric.startsWith("previous.")) {
        const key = row.metric.slice(9) as keyof PeriodicDetails["previous"];
        if (Object.hasOwn(p.previous, key)) p.previous[key] = row.count;
      } else {
        const key = row.metric as "opened" | "clicked" | "demoClicked" | "tasksCreated" | "tasksCompleted" | "notes";
        if (typeof p[key] === "number") p[key] = row.count;
      }
    }
    for (const row of periodAlerts) {
      const category = byId.get(row.categoryId);
      if (row.kind === "limits") category?.attention.limits.push(row.label);
      else category?.periodic?.[row.kind].push(row.label);
    }
    return [...byId.values()];
  }, { isolationLevel: "RepeatableRead", timeout: 60000 });
}
