BEGIN;
SET LOCAL lock_timeout = '15s';
SELECT pg_advisory_xact_lock(20261130, 2);

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'business_categories' AND column_name = 'form_type'
  ) THEN
    CREATE TYPE "BusinessFormType" AS ENUM ('TRAVEL_AGENCY', 'SHORT');
    ALTER TABLE public.business_categories ADD COLUMN form_type "BusinessFormType";

    -- One-time compatibility backfill: persist the exact old create-form
    -- behavior for categories that existed before this change. New categories
    -- always require an explicitly selected form type.
    UPDATE public.business_categories
    SET form_type = CASE WHEN EXISTS (
      SELECT 1 FROM unnest(ARRAY[name, slug]) AS old_label(value)
      WHERE trim(both '-' FROM regexp_replace(lower(translate(value, 'Iİı', 'iii')), '[^a-z0-9]+', '-', 'g'))
        ~ '^(seyahat-)?(acente|acenta|acenteler|acentalar|acentesi|acentasi|acenteleri|acentalari)(-tr)?$'
    ) THEN 'TRAVEL_AGENCY'::"BusinessFormType" ELSE 'SHORT'::"BusinessFormType" END;
    ALTER TABLE public.business_categories ALTER COLUMN form_type SET NOT NULL;
  END IF;
END
$migration$;

CREATE OR REPLACE FUNCTION public.prevent_business_form_type_change()
RETURNS trigger LANGUAGE plpgsql AS $trigger$
BEGIN
  IF NEW.form_type IS DISTINCT FROM OLD.form_type THEN
    RAISE EXCEPTION 'The form type of an existing business category is immutable';
  END IF;
  RETURN NEW;
END
$trigger$;

DO $install$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.business_categories'::regclass AND tgname = 'business_category_form_type_immutable'
  ) THEN
    CREATE TRIGGER business_category_form_type_immutable
      BEFORE UPDATE OF form_type ON public.business_categories
      FOR EACH ROW EXECUTE FUNCTION public.prevent_business_form_type_change();
  END IF;
END
$install$;

COMMIT;
