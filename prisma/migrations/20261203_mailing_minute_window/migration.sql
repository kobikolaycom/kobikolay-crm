-- Keep the existing hours, limits, queue and pause state. Old values gain :00.
BEGIN;
ALTER TABLE "bulk_policy" ADD COLUMN IF NOT EXISTS "startMinute" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "bulk_policy" ADD COLUMN IF NOT EXISTS "endMinute" INTEGER NOT NULL DEFAULT 0;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.bulk_policy'::regclass AND conname='bulk_policy_mailing_window_check') THEN
    ALTER TABLE "bulk_policy" ADD CONSTRAINT "bulk_policy_mailing_window_check" CHECK (
      "startHour" BETWEEN 0 AND 23 AND "startMinute" BETWEEN 0 AND 59
      AND "endHour" BETWEEN 0 AND 24 AND "endMinute" BETWEEN 0 AND 59
      AND ("endHour" <> 24 OR "endMinute" = 0)
      AND "startHour" * 60 + "startMinute" < "endHour" * 60 + "endMinute"
    );
  END IF;
END $$;
COMMIT;
