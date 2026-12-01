BEGIN;

-- Additive migration: leave all original business/category IDs and history
-- unchanged. Old nullable/ambiguous fields and existing sales stages stay as-is.
DO $$ BEGIN
  CREATE TYPE public."SalesStage" AS ENUM ('NEW','CONTACTED','INTERESTED','DEMO_PLANNED','OFFERED','CUSTOMER','NEGATIVE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.businesses (
  id TEXT PRIMARY KEY,
  company_name TEXT NOT NULL,
  document_no TEXT,
  authorized_person TEXT,
  website TEXT,
  btk_zone TEXT,
  sector TEXT,
  contacts JSONB NOT NULL DEFAULT '[]'::jsonb,
  match_key TEXT,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.agencies ADD COLUMN IF NOT EXISTS business_id TEXT;
ALTER TABLE public.agencies ADD COLUMN IF NOT EXISTS sales_stage public."SalesStage";
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS agency_list_preferences JSONB;

-- Match only a real document number or exact name + valid primary email +
-- telephone digits. Identical common fields and distinct categories are
-- required for merging legacy identities. A conflict leaves individual
-- identities intact. No inferred sales stages or category moves.
WITH contact_data AS MATERIALIZED (
  SELECT agency_id, jsonb_agg(jsonb_build_object(
    'phone', phone, 'email', email, 'address', address,
    'province', province, 'district', district
  ) ORDER BY created_at, id) AS contacts
  FROM public.contacts GROUP BY agency_id
), source AS MATERIALIZED (
  SELECT a.*, CASE WHEN a.document_no ~* '^(AUTO|MANUAL)-' THEN NULL ELSE NULLIF(trim(a.document_no), '') END AS real_doc,
    COALESCE(c.contacts,'[]'::jsonb) AS common_contacts,
    CASE WHEN trim(a.company_name) <> '' AND trim(c.contacts->0->>'email') ~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+\.[^[:space:]@,;<>]+$'
         AND length(regexp_replace(COALESCE(c.contacts->0->>'phone',''), '[^0-9]', '', 'g')) >= 7
         AND strpos(a.company_name, chr(31)) = 0
         THEN normalize(trim(a.company_name), NFC) || chr(31) || lower(trim(c.contacts->0->>'email')) || chr(31) ||
              regexp_replace(COALESCE(c.contacts->0->>'phone',''), '[^0-9]', '', 'g')
    END AS match_key
  FROM public.agencies a LEFT JOIN contact_data c ON c.agency_id=a.id
  WHERE a.business_id IS NULL
), candidates AS MATERIALIZED (
  SELECT s.*, COALESCE('contact:' || match_key, 'doc:' || real_doc, 'record:' || id) AS group_key,
    jsonb_build_array(company_name, authorized_person, website, btk_zone, sector, common_contacts) AS common_fields
  FROM source s
), groups AS (
  SELECT group_key, min(id) AS first_id, max(real_doc) AS group_doc,
    count(*) = count(DISTINCT category_id) AND count(DISTINCT common_fields) = 1
      AND count(DISTINCT real_doc) <= 1 AND bool_and(status <> 'DELETED') AS can_link
  FROM candidates GROUP BY group_key
), links AS MATERIALIZED (
  SELECT c.*, CASE WHEN g.can_link THEN g.first_id ELSE c.id END AS first_id,
    CASE WHEN g.can_link THEN g.group_doc ELSE c.real_doc END AS shared_doc
  FROM candidates c JOIN groups g USING (group_key)
), inserted AS (
  INSERT INTO public.businesses (id, company_name, document_no, authorized_person, website, btk_zone, sector, contacts, match_key, created_at, updated_at)
  SELECT 'legacy:' || id, company_name, shared_doc, authorized_person, website, btk_zone, sector, common_contacts, match_key, created_at, updated_at
  FROM links WHERE id=first_id
  ON CONFLICT (id) DO NOTHING
  RETURNING id
)
UPDATE public.agencies a SET business_id='legacy:' || l.first_id
FROM links l WHERE a.id=l.id AND a.business_id IS NULL;

CREATE INDEX IF NOT EXISTS businesses_document_idx ON public.businesses(document_no);
CREATE INDEX IF NOT EXISTS businesses_match_idx ON public.businesses(match_key);
CREATE UNIQUE INDEX IF NOT EXISTS agencies_business_category_key ON public.agencies(business_id, category_id);
DO $$ BEGIN
  ALTER TABLE public.agencies ADD CONSTRAINT agencies_business_id_fkey
    FOREIGN KEY (business_id) REFERENCES public.businesses(id) ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

COMMIT;
