import { Prisma } from "@prisma/client";
import { demoTrackingIdPattern } from "@/lib/demo-link";

// Shared by daily and periodic reports. Agency.id is the category membership
// identity: do not merge categories by company name, Business.id or email.
// clicked_at is the first observed HTTP hit per message, not a submitted form.
// Filtering by the upper bound is safe; never filter by the period start before MIN.
export function firstDemoClicks(until: Prisma.Sql) {
  return Prisma.sql`
    SELECT a.id AS agency_id, a.category_id, min(m.clicked_at) AS first_clicked_at
    FROM mail_logs m
    JOIN agencies a ON a.id = m.agency_id
    WHERE m.status = 'SENT' AND m.tracking_id ~ ${demoTrackingIdPattern.source}
      AND m.clicked_at < ${until}
      AND a.status <> 'DELETED' AND a.document_no !~* '^TEST-AM(-|$)'
    GROUP BY a.id, a.category_id`;
}
