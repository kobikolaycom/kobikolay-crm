-- Add the optional shared field. Copy a unique, previously observed canonical
-- profile on first installation only, so later user edits and removals persist.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='businesses' AND column_name='instagram_url') THEN
    ALTER TABLE public.businesses ADD COLUMN instagram_url TEXT;
    UPDATE public.businesses b SET instagram_url = old.profile
    FROM (
      SELECT business_id, min(data->>'instagramUrl') AS profile FROM public.business_discovery_sources
      WHERE data->>'instagramUrl' ~ '^https://www[.]instagram[.]com/[a-z0-9_.]{1,30}/$'
      GROUP BY business_id HAVING count(DISTINCT data->>'instagramUrl')=1
    ) old WHERE old.business_id=b.id;
  END IF;
END $$;
