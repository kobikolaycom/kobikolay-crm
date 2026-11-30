-- Structural rollback for an application rollback. It cannot recreate deleted
-- templates or removed offer metadata keys because no data backup is retained.
BEGIN;
SET LOCAL lock_timeout = '15s';

DO $rollback$
DECLARE
  existing_constraint oid;
  owned_constraint boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(20261130, 1);
  SELECT oid, contype = 'c' AND obj_description(oid, 'pg_constraint') = 'crm:20261130:template-categories:v1'
    INTO existing_constraint, owned_constraint
    FROM pg_constraint
   WHERE conrelid = 'public.email_templates'::regclass
     AND conname = 'email_templates_categories_20261130';

  IF existing_constraint IS NULL THEN RETURN; END IF;
  IF owned_constraint IS NOT TRUE THEN
    RAISE EXCEPTION 'Unexpected constraint on email_templates; transaction cancelled';
  END IF;

  ALTER TABLE public.email_templates
    DROP CONSTRAINT email_templates_categories_20261130,
    ALTER COLUMN category SET DEFAULT 'special';
END
$rollback$;

COMMIT;
