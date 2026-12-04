-- Only an optional category-specific brand override; existing assignments,
-- campaign history and SMTP accounts remain unchanged.
BEGIN;
ALTER TABLE public.business_categories ADD COLUMN IF NOT EXISTS mail_brand TEXT;
COMMIT;
