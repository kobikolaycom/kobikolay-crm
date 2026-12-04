-- Each category still has one nullable SMTP foreign key. One account can serve several categories.
-- Preserve all existing accounts, assignments, credentials and delivery history.
BEGIN;
CREATE INDEX IF NOT EXISTS "business_categories_smtp_account_id_idx" ON "business_categories"("smtp_account_id");
DROP INDEX IF EXISTS "business_categories_smtp_account_id_key";
COMMIT;
