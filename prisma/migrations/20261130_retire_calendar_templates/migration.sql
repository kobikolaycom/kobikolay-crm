BEGIN;
SET LOCAL lock_timeout = '15s';

DO $migration$
DECLARE
  existing_constraint oid;
  valid_marker boolean;
  required_default CONSTANT text := '''offer_intro''::text';
  actual_default text;
BEGIN
  -- Serialize two builds (or a rollback) without locking application tables on retries.
  PERFORM pg_advisory_xact_lock(20261130, 1);
  SELECT oid, contype = 'c' AND convalidated
         AND obj_description(oid, 'pg_constraint') = 'crm:20261130:template-categories:v1'
    INTO existing_constraint, valid_marker
    FROM pg_constraint
   WHERE conrelid = 'public.email_templates'::regclass
     AND conname = 'email_templates_categories_20261130';

  IF existing_constraint IS NOT NULL THEN
    IF valid_marker IS NOT TRUE THEN
      RAISE EXCEPTION 'Unexpected constraint on email_templates; transaction cancelled';
    END IF;
    SELECT column_default INTO actual_default FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'email_templates' AND column_name = 'category';
    IF actual_default IS DISTINCT FROM required_default THEN
      ALTER TABLE public.email_templates ALTER COLUMN category SET DEFAULT 'offer_intro';
    END IF;
    RETURN;
  END IF;

  LOCK TABLE public.email_templates IN ACCESS EXCLUSIVE MODE;
  LOCK TABLE public.offers IN SHARE ROW EXCLUSIVE MODE;

  IF EXISTS (SELECT 1 FROM public.email_templates
             WHERE category NOT IN ('offer_intro', 'promotion_intro', 'special')) THEN
    RAISE EXCEPTION 'Unrecognized email template category; transaction cancelled';
  END IF;

  -- Keep the offer and every unrelated metadata key, even on a historical offer.
  UPDATE public.offers AS o
     SET metadata = o.metadata - 'templateId'
    FROM public.email_templates AS t
   WHERE t.category = 'special'
     AND jsonb_typeof(o.metadata -> 'templateId') = 'string'
     AND o.metadata ->> 'templateId' = t.id;
  DELETE FROM public.email_templates WHERE category = 'special';

  ALTER TABLE public.email_templates
    ALTER COLUMN category SET DEFAULT 'offer_intro',
    ADD CONSTRAINT email_templates_categories_20261130
      CHECK (category IN ('offer_intro', 'promotion_intro'));
  COMMENT ON CONSTRAINT email_templates_categories_20261130 ON public.email_templates
    IS 'crm:20261130:template-categories:v1';

  SELECT column_default INTO actual_default FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'email_templates' AND column_name = 'category';
  IF actual_default IS DISTINCT FROM required_default OR
     EXISTS (SELECT 1 FROM public.email_templates WHERE category = 'special') THEN
    RAISE EXCEPTION 'Template migration verification failed; transaction cancelled';
  END IF;
END
$migration$;

COMMIT;
