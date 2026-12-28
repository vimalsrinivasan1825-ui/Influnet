-- 238: creators who signed up while Instagram checks were down.
--
-- On 2026-12-28 the lookup provider ran out and no creator could sign up for 11
-- hours. Signup now lets them add the handle by hand in that case only. The
-- handle stays unproven (social_account_claims decides that, untouched here);
-- this table only remembers who to remind, and how often we already have.
CREATE TABLE IF NOT EXISTS public.instagram_verify_later (
  user_id      UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent         SMALLINT NOT NULL DEFAULT 0,
  last_sent_at TIMESTAMPTZ
);
-- Server only: no policy, no grant.
ALTER TABLE public.instagram_verify_later ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.instagram_verify_later FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.instagram_verify_later TO service_role;

-- Due: still unproven, reminders not switched off, under six sent, 3 days apart.
-- The daily job runs a few minutes early or late, so 3 days is read as 70 hours.
CREATE OR REPLACE FUNCTION public.instagram_verify_later_people()
RETURNS SETOF UUID
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT v.user_id
  FROM public.instagram_verify_later v
  JOIN public.profiles p ON p.id = v.user_id
  JOIN public.influencer_profiles ip ON ip.user_id = v.user_id
  WHERE p.role = 'influencer'
    AND p.nudges_opt_out = FALSE
    AND v.sent < 6
    AND (v.last_sent_at IS NULL OR v.last_sent_at < now() - INTERVAL '70 hours')
    AND coalesce(btrim(ip.instagram_handle), '') <> ''
    AND NOT public.social_account_proven(v.user_id, 'instagram', ip.instagram_handle);
$$;

CREATE OR REPLACE FUNCTION public.instagram_verify_later_due()
RETURNS INT
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT count(*)::INT FROM public.instagram_verify_later_people();
$$;

-- Counted in the same statement, so two runs cannot both send.
CREATE OR REPLACE FUNCTION public.claim_instagram_verify_later(p_limit INT DEFAULT 200)
RETURNS SETOF UUID
LANGUAGE sql
VOLATILE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  UPDATE public.instagram_verify_later v
  SET sent = v.sent + 1, last_sent_at = now()
  WHERE v.user_id IN (SELECT * FROM public.instagram_verify_later_people() LIMIT p_limit)
    AND v.sent < 6
    AND (v.last_sent_at IS NULL OR v.last_sent_at < now() - INTERVAL '70 hours')
  RETURNING v.user_id;
$$;

REVOKE ALL ON FUNCTION public.instagram_verify_later_people() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.instagram_verify_later_due() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_instagram_verify_later(INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.instagram_verify_later_people() TO service_role;
GRANT EXECUTE ON FUNCTION public.instagram_verify_later_due() TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_instagram_verify_later(INT) TO service_role;
