BEGIN;

-- Keep all agency IDs, records and relations. Only constrain document numbers
-- within their own business category.
CREATE UNIQUE INDEX IF NOT EXISTS "agencies_category_id_document_no_key"
  ON public.agencies ("category_id", "document_no");

-- Older schemas may have a named unique constraint instead of a Prisma index.
ALTER TABLE public.agencies DROP CONSTRAINT IF EXISTS "agencies_document_no_key";
DROP INDEX IF EXISTS public.agencies_document_no_key;

COMMIT;
