-- Existing users retain their role's original category access. No data is deleted.
BEGIN;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS category_all_categories BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS category_ids TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
COMMIT;
