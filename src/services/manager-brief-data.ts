import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { demoDestination, demoTrackingIdPattern } from "@/lib/demo-link";
import type { ManagerBrief } from "@/lib/manager-brief";
import { firstDemoClicks } from "./demo-report-data";

type AssignmentRow = ManagerBrief["assignments"][number] & Pick<ManagerBrief, "total" | "completed" | "cancelled">;

// Use one snapshot. No message bodies, contact addresses or private reminders in the brief.
export async function collectManagerBrief(start: Date, end: Date): Promise<ManagerBrief> {
  if (!Number.isFinite(+start) || !Number.isFinite(+end) || start >= end)
    throw new RangeError("Rapor tarih aralığı geçersiz.");
  const from = Prisma.sql`(${start}::timestamptz AT TIME ZONE 'UTC')`;
  const until = Prisma.sql`(${end}::timestamptz AT TIME ZONE 'UTC')`;
  return prisma.$transaction(async tx => {
    // Count distinct agencies for the campaign. Failures are message counts.
    // Legacy jobs have no reliable link to a log, so never infer clicks from other messages.
    const [mail] = await tx.$queryRaw<ManagerBrief["mail"][]>`
      WITH sends AS (
        SELECT a.id, j.state, m.tracking_id,
          m.opened_at < ${until} AS opened, m.clicked_at < ${until} AS clicked
        FROM bulk_jobs j
        JOIN bulk_runs r ON r.id = j."runId"
        JOIN agencies a ON a.id = j."agencyId"
        LEFT JOIN mail_logs m ON m.id = 'bulk-' || j.id AND m.agency_id = a.id AND m.status = 'SENT'
        WHERE j."attemptedAt" >= ${from} AND j."attemptedAt" < ${until}
          AND j.state NOT IN ('QUEUED', 'SKIPPED')
          AND a.status <> 'DELETED' AND a.document_no !~* '^TEST-AM(-|$)'
          AND strpos(r.content, ${demoDestination}) > 0
      )
      SELECT count(DISTINCT id)::int AS attempted,
        (count(DISTINCT id) FILTER (WHERE state IN ('SENT', 'COMPLAINT')))::int AS accepted,
        (count(*) FILTER (WHERE state = 'BOUNCED'))::int AS bounced,
        (count(*) FILTER (WHERE state = 'REJECTED'))::int AS rejected,
        (count(*) FILTER (WHERE state NOT IN ('SENT', 'BOUNCED', 'COMPLAINT', 'REJECTED')))::int AS uncertain,
        (count(*) FILTER (WHERE state IN ('SENT', 'COMPLAINT')
          AND (tracking_id IS NULL OR tracking_id !~ ${demoTrackingIdPattern.source})))::int AS untracked,
        (count(DISTINCT id) FILTER (WHERE state IN ('SENT', 'COMPLAINT') AND (opened OR clicked)))::int AS opened
      FROM sends`;
    // Engagement is independent of today's send cohort and of later delivery feedback.
    const [{ newAgencies }] = await tx.$queryRaw<ManagerBrief["demo"][]>`
      WITH first_demo AS (${firstDemoClicks(until)})
      SELECT count(*)::int AS "newAgencies"
      FROM first_demo WHERE first_clicked_at >= ${from} AND first_clicked_at < ${until}`;
    const assignments = await tx.$queryRaw<AssignmentRow[]>`
      SELECT coalesce(nullif(trim(author.name), ''), 'Personel') AS creator,
        coalesce(nullif(trim(owner.name), ''), 'Personel') AS assignee,
        left(trim(regexp_replace(v.content, '[[:space:]]+', ' ', 'g')), 201) AS content,
        v.status::text AS status, count(*) OVER ()::int AS total,
        (count(*) FILTER (WHERE v.status = 'COMPLETED') OVER ())::int AS completed,
        (count(*) FILTER (WHERE v.status = 'CANCELLED') OVER ())::int AS cancelled
      FROM activities v
      JOIN agencies a ON a.id = v.agency_id
      JOIN users author ON author.id = v.creator_id
      JOIN users owner ON owner.id = v.assigned_to_id
      WHERE v.type = 'TASK_ASSIGNMENT' AND v.creator_id <> v.assigned_to_id
        AND a.status <> 'DELETED' AND a.document_no !~* '^TEST-AM(-|$)'
        AND v.created_at >= ${from} AND v.created_at < ${until}
      ORDER BY (v.status = 'PENDING') DESC, v.due_date ASC NULLS LAST, v.created_at, v.id
      LIMIT 8`;
    const backlog = await tx.$queryRaw<ManagerBrief["backlog"]>`
      SELECT coalesce(nullif(trim(owner.name), ''), 'Personel') AS assignee, count(*)::int AS pending,
        (count(*) FILTER (WHERE v.due_date < ${until}))::int AS overdue
      FROM activities v
      JOIN agencies a ON a.id = v.agency_id
      JOIN users owner ON owner.id = v.assigned_to_id
      WHERE v.type = 'TASK_ASSIGNMENT' AND v.creator_id <> v.assigned_to_id
        AND a.status <> 'DELETED' AND a.document_no !~* '^TEST-AM(-|$)'
        AND v.created_at < ${from} AND v.status = 'PENDING'
      GROUP BY owner.id, owner.name
      ORDER BY overdue DESC, pending DESC, assignee, owner.id`;
    const { total = 0, completed = 0, cancelled = 0 } = assignments[0] ?? {};
    return { mail, demo: { newAgencies }, total, completed, cancelled, assignments, backlog };
  }, { isolationLevel: "RepeatableRead", timeout: 30000 });
}
