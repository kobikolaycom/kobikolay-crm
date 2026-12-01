CREATE INDEX IF NOT EXISTS businesses_identity_email_idx
ON public.businesses (split_part(match_key, chr(31), 2));
