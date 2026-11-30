BEGIN;
SET LOCAL lock_timeout = '15s';
SELECT pg_advisory_xact_lock(20261130, 44);

-- Existing roles keep their current module permissions and access to all categories.
ALTER TABLE public.roles ADD COLUMN IF NOT EXISTS report_all_categories boolean NOT NULL DEFAULT true;
ALTER TABLE public.roles ADD COLUMN IF NOT EXISTS report_category_ids text[] NOT NULL DEFAULT ARRAY[]::text[];

DO $$ BEGIN
  IF to_regtype('public."ReportExportKind"') IS NULL THEN
    CREATE TYPE public."ReportExportKind" AS ENUM ('DASHBOARD', 'ACTIVITIES');
  END IF;
  IF to_regtype('public."ReportExportStatus"') IS NULL THEN
    CREATE TYPE public."ReportExportStatus" AS ENUM ('QUEUED', 'RUNNING', 'READY', 'FAILED');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.report_exports (
  id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  category_id text NOT NULL REFERENCES public.business_categories(id) ON DELETE CASCADE ON UPDATE CASCADE,
  kind public."ReportExportKind" NOT NULL,
  status public."ReportExportStatus" NOT NULL DEFAULT 'QUEUED',
  filters jsonb NOT NULL,
  expected_rows integer NOT NULL CHECK (expected_rows >= 0),
  row_count integer CHECK (row_count >= 0),
  file bytea,
  error text,
  created_at timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  started_at timestamp(3),
  expires_at timestamp(3) NOT NULL,
  updated_at timestamp(3) NOT NULL
);

CREATE INDEX IF NOT EXISTS agencies_report_scope_idx ON public.agencies(category_id, status, representative_id);
CREATE INDEX IF NOT EXISTS contacts_report_primary_idx ON public.contacts(agency_id, created_at, id);
CREATE INDEX IF NOT EXISTS mail_logs_report_history_idx ON public.mail_logs(agency_id, created_at, id);
CREATE INDEX IF NOT EXISTS mail_logs_report_status_idx ON public.mail_logs(agency_id, status);
CREATE INDEX IF NOT EXISTS campaign_logs_report_history_idx ON public.campaign_logs(agency_id, created_at, id);
CREATE INDEX IF NOT EXISTS campaign_logs_report_status_idx ON public.campaign_logs(agency_id, status);
CREATE INDEX IF NOT EXISTS activities_report_history_idx ON public.activities(agency_id, created_at, id);
CREATE INDEX IF NOT EXISTS activities_report_tasks_idx ON public.activities(agency_id, type, status, due_date);
CREATE INDEX IF NOT EXISTS conversations_report_history_idx ON public.conversations(agency_id, channel_type, created_at, id);
CREATE INDEX IF NOT EXISTS conversations_report_recent_idx ON public.conversations(agency_id, updated_at, id);
CREATE INDEX IF NOT EXISTS conversation_messages_report_recent_idx ON public.conversation_messages(conversation_id, created_at, id);
CREATE INDEX IF NOT EXISTS report_exports_owner_expiry_idx ON public.report_exports(owner_id, expires_at);
CREATE INDEX IF NOT EXISTS report_exports_expiry_idx ON public.report_exports(expires_at);
COMMIT;
