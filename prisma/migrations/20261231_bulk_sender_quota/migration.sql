BEGIN;
ALTER TABLE "bulk_jobs" ADD COLUMN IF NOT EXISTS "quota_attempt" TEXT NOT NULL DEFAULT '' CONSTRAINT "bulk_quota_only_negative" CHECK ("quota_attempt" = '' OR ("quota_attempt" = "id" AND "state" IN ('REJECTED','BOUNCED','COMPLAINT')));
CREATE UNIQUE INDEX IF NOT EXISTS "bulk_jobs_dedup_key" ON "bulk_jobs" ("agencyId", "templateId", "quota_attempt");
DROP INDEX IF EXISTS "bulk_jobs_agencyId_templateId_key";
COMMIT;
