BEGIN;
CREATE TABLE IF NOT EXISTS public.business_discovery_sources (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE ON UPDATE CASCADE,
    data JSONB NOT NULL,
    observed_at TIMESTAMP(3) NOT NULL
);
CREATE INDEX IF NOT EXISTS business_discovery_sources_business_idx ON public.business_discovery_sources(business_id);
COMMIT;
