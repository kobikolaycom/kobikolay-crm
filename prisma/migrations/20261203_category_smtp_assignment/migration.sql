-- Add only nullable assignments; no existing credentials, logs or data are changed.
BEGIN;
ALTER TABLE "business_categories" ADD COLUMN IF NOT EXISTS "smtp_account_id" TEXT;
ALTER TABLE "smtp_accounts" ADD COLUMN IF NOT EXISTS "system_role" TEXT;
-- The later shared-sender migration removes the old unique index. Never recreate it on subsequent releases.
CREATE INDEX IF NOT EXISTS "business_categories_smtp_account_id_idx" ON "business_categories"("smtp_account_id");
CREATE UNIQUE INDEX IF NOT EXISTS "smtp_accounts_system_role_key" ON "smtp_accounts"("system_role");
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.business_categories'::regclass AND conname='business_categories_smtp_account_id_fkey') THEN
    ALTER TABLE "business_categories" ADD CONSTRAINT "business_categories_smtp_account_id_fkey"
      FOREIGN KEY ("smtp_account_id") REFERENCES "smtp_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.smtp_accounts'::regclass AND conname='smtp_accounts_system_role_check') THEN
    ALTER TABLE "smtp_accounts" ADD CONSTRAINT "smtp_accounts_system_role_check"
      CHECK ("system_role" IS NULL OR "system_role" = 'NOTIFICATIONS');
  END IF;
END $$;
COMMIT;
