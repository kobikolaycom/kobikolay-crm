BEGIN;
ALTER TABLE public.business_categories ADD COLUMN IF NOT EXISTS notification_email TEXT;
CREATE TABLE IF NOT EXISTS public.activity_notifications (
  id TEXT PRIMARY KEY,
  activity_id TEXT NOT NULL REFERENCES public.activities(id) ON DELETE CASCADE ON UPDATE CASCADE,
  category_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  recipient TEXT,
  state TEXT NOT NULL DEFAULT 'QUEUED',
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  claimed_at TIMESTAMP(3),
  last_error TEXT,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS activity_notifications_event_key ON public.activity_notifications(activity_id,kind);
CREATE INDEX IF NOT EXISTS activity_notifications_pending_idx ON public.activity_notifications(state,next_attempt_at);
COMMIT;
