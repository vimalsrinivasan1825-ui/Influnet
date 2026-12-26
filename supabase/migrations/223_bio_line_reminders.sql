-- 223: does a creator's Instagram bio carry the "No DMs - Collab via Influnet"
-- line, and who may be reminded to add it.
--
-- The answer is written whenever their numbers are read (lib/social-snapshot.ts),
-- from a bio that lookup has already paid for. NULL = not read since this
-- migration, and nobody is reminded on a NULL.
--
-- It never touches verification: the link proves the account, the line does not.
ALTER TABLE public.social_snapshots
  ADD COLUMN IF NOT EXISTS bio_has_line BOOLEAN;
COMMENT ON COLUMN public.social_snapshots.bio_has_line IS
  'Instagram bio carries our suggested line. NULL = not read yet.';

CREATE TABLE IF NOT EXISTS public.bio_line_reminders (
  user_id      UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  sent         SMALLINT NOT NULL DEFAULT 0,
  last_sent_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Server only: no policy, no grant.
ALTER TABLE public.bio_line_reminders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bio_line_reminders FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bio_line_reminders TO service_role;

-- Who to remind now, counted in the same statement so two runs cannot both send.
-- One person after their numbers were read, or everyone due (the daily job).
-- At most one every 7 days and four in all, until the line is found.
CREATE OR REPLACE FUNCTION public.claim_bio_line_reminders(p_user_id UUID DEFAULT NULL, p_limit INT DEFAULT 200)
RETURNS SETOF UUID
LANGUAGE sql
VOLATILE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  INSERT INTO public.bio_line_reminders AS r (user_id, sent, last_sent_at)
  SELECT s.user_id, 1, now()
  FROM public.social_snapshots s
  JOIN public.influencer_profiles ip ON ip.user_id = s.user_id
  JOIN public.profiles p ON p.id = s.user_id
  LEFT JOIN public.bio_line_reminders d ON d.user_id = s.user_id
  WHERE s.platform = 'instagram'
    AND s.bio_has_line = FALSE
    AND (p_user_id IS NULL OR s.user_id = p_user_id)
    AND p.role = 'influencer'
    AND p.nudges_opt_out = FALSE
    AND public.social_handle_key(s.handle) = public.social_handle_key(ip.instagram_handle)
    AND public.social_account_proven(s.user_id, 'instagram', s.handle)
    AND (d.user_id IS NULL OR (d.sent < 4 AND d.last_sent_at < now() - INTERVAL '7 days'))
  ORDER BY d.last_sent_at NULLS FIRST
  LIMIT p_limit
  ON CONFLICT (user_id) DO UPDATE
    SET sent = r.sent + 1, last_sent_at = now()
    WHERE r.sent < 4 AND r.last_sent_at < now() - INTERVAL '7 days'
  RETURNING r.user_id;
$$;
REVOKE ALL ON FUNCTION public.claim_bio_line_reminders(UUID, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_bio_line_reminders(UUID, INT) TO service_role;
