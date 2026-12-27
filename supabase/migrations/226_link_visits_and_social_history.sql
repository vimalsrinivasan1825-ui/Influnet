-- 226: creators see everyone who opened their link, and how their socials grow.
--
-- 1. LINK VISITS. profile_visits (205) already kept signed-out visitors, but
--    only the admin console read it: a creator's own count came from
--    profile_views, which needs a login. Their counts now include signed-out
--    visitors, and a visit also keeps where it came from, the kind of device and
--    how many times the page was opened that day. Still no address and no
--    identity: a signed-out visitor is a hash that changes daily.
--
--    The two tables are never added together blindly. Signed-in people are
--    counted from profile_views, signed-out ones from the 'anon:' rows of
--    profile_visits. (visitor_user_id is not the test: it is also null after a
--    signed-in visitor deletes their account.)
--
-- 2. SOCIAL HISTORY. social_snapshots keeps only the latest read, so nothing
--    could say "up 240 this month". One small row per account per day from now on.
--
-- 3. REQUESTS READ. Home shows a creator what became of their requests. On hold
--    and declined are statuses already; "unread" needs to know what they opened.
--    Kept in its own table, not on collab_requests: brands can read that row, and
--    this must not become a read receipt.

-- ── 1. What a visit records ─────────────────────────────────────────────────
ALTER TABLE public.profile_visits
  ADD COLUMN IF NOT EXISTS source       TEXT,
  ADD COLUMN IF NOT EXISTS device       TEXT,
  ADD COLUMN IF NOT EXISTS opens        INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now();
-- The default stamped old rows with today; their only known time is the first.
UPDATE public.profile_visits SET last_seen_at = first_seen_at WHERE source IS NULL;

-- Dropped, not overloaded: two versions would make a three-argument call
-- ambiguous. The server still running the old code calls this with three.
DROP FUNCTION IF EXISTS public.record_profile_visit(UUID, TEXT, UUID);
CREATE OR REPLACE FUNCTION public.record_profile_visit(
  p_profile_user_id UUID,
  p_visitor_key     TEXT,
  p_visitor_user_id UUID DEFAULT NULL,
  p_source          TEXT DEFAULT NULL,
  p_device          TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today  DATE := (now() AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_source TEXT := left(nullif(btrim(p_source), ''), 24);
  v_device TEXT := CASE WHEN p_device IN ('phone', 'tablet', 'computer') THEN p_device END;
  v_rows   INTEGER;
BEGIN
  IF p_profile_user_id IS NULL
     OR p_visitor_key IS NULL
     OR length(p_visitor_key) NOT BETWEEN 8 AND 80
     OR p_visitor_user_id = p_profile_user_id THEN
    RETURN FALSE;
  END IF;

  -- Here already today: one more open, still one visitor.
  UPDATE public.profile_visits
  SET opens = least(opens + 1, 500), last_seen_at = now()
  WHERE profile_user_id = p_profile_user_id AND visited_on = v_today AND visitor_key = p_visitor_key;
  IF FOUND THEN
    RETURN FALSE;
  END IF;

  -- Ceiling per profile per day: the most a flood of forged visitors can write.
  -- 5,000 until now, which a link that goes viral passes for real.
  IF (SELECT count(*) FROM public.profile_visits
      WHERE profile_user_id = p_profile_user_id AND visited_on = v_today) >= 20000 THEN
    RETURN FALSE;
  END IF;

  INSERT INTO public.profile_visits
    (profile_user_id, visited_on, visitor_key, visitor_user_id, source, device)
  VALUES (p_profile_user_id, v_today, p_visitor_key, p_visitor_user_id, v_source, v_device)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows > 0;
END;
$$;
REVOKE ALL ON FUNCTION public.record_profile_visit(UUID, TEXT, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_profile_visit(UUID, TEXT, UUID, TEXT, TEXT) TO service_role;

-- ── 2. The caller's own signed-out visitors, per day ────────────────────────
-- Nobody may read profile_visits directly, and get_home_rollup runs as its
-- caller, so it goes through this. It answers about the caller and nobody else.
CREATE OR REPLACE FUNCTION public.own_guest_visits(p_days INTEGER DEFAULT 60)
RETURNS TABLE (visited_on DATE, visitors BIGINT)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT v.visited_on, count(*)
  FROM public.profile_visits v
  WHERE v.profile_user_id = auth.uid()
    AND v.visitor_key LIKE 'anon:%'
    AND v.visited_on > (now() AT TIME ZONE 'Asia/Kolkata')::date - least(greatest(p_days, 1), 366)
  GROUP BY 1;
$$;
REVOKE ALL ON FUNCTION public.own_guest_visits(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.own_guest_visits(INTEGER) TO authenticated;

-- ── Requests the creator has read ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.collab_request_opens (
  request_id UUID PRIMARY KEY REFERENCES public.collab_requests (id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  opened_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS collab_request_opens_user_idx ON public.collab_request_opens (user_id);
ALTER TABLE public.collab_request_opens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.collab_request_opens FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.collab_request_opens TO authenticated;
GRANT ALL ON public.collab_request_opens TO service_role;
DROP POLICY IF EXISTS collab_request_opens_own ON public.collab_request_opens;
CREATE POLICY collab_request_opens_own ON public.collab_request_opens FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.mark_collab_requests_opened(p_ids UUID[])
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.collab_request_opens (request_id, user_id)
  SELECT r.id, r.to_user_id FROM public.collab_requests r
  WHERE r.id = ANY (p_ids[1:200]) AND r.to_user_id = auth.uid()
  ON CONFLICT DO NOTHING;
$$;
REVOKE ALL ON FUNCTION public.mark_collab_requests_opened(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_collab_requests_opened(UUID[]) TO authenticated;

-- Same as 214, plus signed-out visitors in the three view figures, and requests
-- on hold, declined and unread.
CREATE OR REPLACE FUNCTION public.get_home_rollup()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = public
AS $$
  WITH me AS (SELECT auth.uid() AS id),
  days AS (
    SELECT generate_series(0, 29) AS i,
           (now() AT TIME ZONE 'Asia/Kolkata')::date - 29 AS first_day
  ),
  views AS (
    SELECT v.viewed_at FROM public.profile_views v
    WHERE v.influencer_user_id = (SELECT id FROM me) AND v.viewed_at >= now() - interval '60 days'
    UNION ALL
    SELECT b.viewed_at FROM public.business_profile_views b
    WHERE b.business_user_id = (SELECT id FROM me) AND b.viewed_at >= now() - interval '60 days'
  ),
  guests AS (SELECT visited_on AS d, visitors AS c FROM public.own_guest_visits(60)),
  views_by_day AS (
    SELECT d, sum(c)::bigint AS c FROM (
      SELECT (viewed_at AT TIME ZONE 'Asia/Kolkata')::date AS d, count(*) AS c FROM views GROUP BY 1
      UNION ALL
      SELECT d, c FROM guests
    ) x GROUP BY 1
  ),
  requests AS (
    SELECT id, status, created_at FROM public.collab_requests WHERE to_user_id = (SELECT id FROM me)
  ),
  requests_by_day AS (
    SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date AS d, count(*) AS c FROM requests GROUP BY 1
  ),
  proposals AS (
    SELECT p.proposed_by
    FROM public.collab_requests cr
    JOIN public.project_proposals p ON p.collab_request_id = cr.id AND p.status = 'pending'
    WHERE cr.from_user_id = (SELECT id FROM me) OR cr.to_user_id = (SELECT id FROM me)
  )
  SELECT jsonb_build_object(
    'views_current', (SELECT count(*) FROM views WHERE viewed_at >= now() - interval '30 days')
                   + (SELECT coalesce(sum(c), 0) FROM guests WHERE d >= (SELECT min(first_day) FROM days)),
    'views_prior', (SELECT count(*) FROM views WHERE viewed_at < now() - interval '30 days')
                 + (SELECT coalesce(sum(c), 0) FROM guests WHERE d < (SELECT min(first_day) FROM days)),
    -- Signed-out visitors have only been counted since migration 205. Until the
    -- earlier month holds some too, comparing the two would invent a jump.
    'views_comparable', NOT EXISTS (SELECT 1 FROM guests WHERE d >= (SELECT min(first_day) FROM days))
                     OR EXISTS (SELECT 1 FROM guests WHERE d < (SELECT min(first_day) FROM days)),
    'views_daily', (SELECT jsonb_agg(coalesce(v.c, 0) ORDER BY days.i)
                    FROM days LEFT JOIN views_by_day v ON v.d = days.first_day + days.i),
    'business_viewers', (SELECT count(*) FROM public.creator_profile_views WHERE creator_id = (SELECT id FROM me)),
    'requests_received', (SELECT count(*) FROM requests),
    'requests_accepted', (SELECT count(*) FROM requests WHERE status = 'accepted'),
    'requests_pending', (SELECT count(*) FROM requests WHERE status = 'pending'),
    'requests_on_hold', (SELECT count(*) FROM requests WHERE status = 'on_hold'),
    'requests_declined', (SELECT count(*) FROM requests WHERE status = 'declined'),
    'requests_unread', (SELECT count(*) FROM requests q WHERE q.status = 'pending'
                        AND NOT EXISTS (SELECT 1 FROM public.collab_request_opens o WHERE o.request_id = q.id)),
    'requests_daily', (SELECT jsonb_agg(coalesce(r.c, 0) ORDER BY days.i)
                       FROM days LEFT JOIN requests_by_day r ON r.d = days.first_day + days.i),
    'proposals_mine', (SELECT count(*) FROM proposals WHERE proposed_by = (SELECT id FROM me)),
    'proposals_theirs', (SELECT count(*) FROM proposals WHERE proposed_by <> (SELECT id FROM me))
  );
$$;
REVOKE ALL ON FUNCTION public.get_home_rollup() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_home_rollup() TO authenticated;

-- ── 3. The detail behind the count ──────────────────────────────────────────
-- What "Who viewed your profile" shows about people without an account. No key
-- leaves this function, so two visits can never be tied to one person.
CREATE OR REPLACE FUNCTION public.get_own_link_visits(p_days INTEGER DEFAULT 30)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  WITH span AS (
    SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS today,
           (now() AT TIME ZONE 'Asia/Kolkata')::date - least(greatest(p_days, 1), 366) + 1 AS first_day
  ),
  g AS (
    SELECT v.* FROM public.profile_visits v
    WHERE v.profile_user_id = auth.uid() AND v.visitor_key LIKE 'anon:%'
      AND v.visited_on >= (SELECT first_day FROM span)
  ),
  m AS (
    SELECT count(*) AS n FROM public.profile_views v
    WHERE v.influencer_user_id = auth.uid() AND v.viewer_user_id IS NOT NULL
      AND (v.viewed_at AT TIME ZONE 'Asia/Kolkata')::date >= (SELECT first_day FROM span)
  )
  SELECT jsonb_build_object(
    'window_days', least(greatest(p_days, 1), 366),
    'guests',  (SELECT count(*) FROM g),
    'members', (SELECT n FROM m),
    'today',   (SELECT count(*) FROM g WHERE visited_on = (SELECT today FROM span)),
    'opens',   (SELECT coalesce(sum(opens), 0) FROM g),
    'sources', (SELECT coalesce(jsonb_agg(jsonb_build_object('source', s.source, 'visitors', s.n) ORDER BY s.n DESC, s.source), '[]'::jsonb)
                FROM (SELECT coalesce(source, 'unknown') AS source, count(*) AS n FROM g GROUP BY 1) s),
    'devices', (SELECT coalesce(jsonb_agg(jsonb_build_object('device', d.device, 'visitors', d.n) ORDER BY d.n DESC, d.device), '[]'::jsonb)
                FROM (SELECT device, count(*) AS n FROM g WHERE device IS NOT NULL GROUP BY 1) d),
    'recent',  (SELECT coalesce(jsonb_agg(jsonb_build_object('seen_at', r.last_seen_at, 'source', coalesce(r.source, 'unknown'),
                                                             'device', r.device, 'opens', r.opens) ORDER BY r.last_seen_at DESC), '[]'::jsonb)
                FROM (SELECT * FROM g ORDER BY last_seen_at DESC LIMIT 20) r)
  );
$$;
REVOKE ALL ON FUNCTION public.get_own_link_visits(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_own_link_visits(INTEGER) TO authenticated;

-- ── 4. Social history ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.social_stats_daily (
  user_id        UUID NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  platform       TEXT NOT NULL,
  -- With the count, so a changed account starts its own history.
  handle         TEXT NOT NULL,
  day            DATE NOT NULL,
  follower_count BIGINT NOT NULL,
  avg_views      BIGINT,
  PRIMARY KEY (user_id, platform, day)
);
ALTER TABLE public.social_stats_daily ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.social_stats_daily FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.social_stats_daily TO service_role;

-- A trigger, because five different places write a snapshot.
CREATE OR REPLACE FUNCTION public.note_social_stats()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.follower_count > 0 THEN
    INSERT INTO public.social_stats_daily (user_id, platform, handle, day, follower_count, avg_views)
    VALUES (NEW.user_id, NEW.platform, lower(NEW.handle), (NEW.fetched_at AT TIME ZONE 'Asia/Kolkata')::date,
            NEW.follower_count, NEW.avg_views)
    ON CONFLICT (user_id, platform, day) DO UPDATE
    SET handle = excluded.handle, follower_count = excluded.follower_count, avg_views = excluded.avg_views;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.note_social_stats() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS note_social_stats ON public.social_snapshots;
CREATE TRIGGER note_social_stats
  AFTER INSERT OR UPDATE OF follower_count, avg_views, fetched_at ON public.social_snapshots
  FOR EACH ROW EXECUTE FUNCTION public.note_social_stats();

-- Day one of everybody's history is the read we already hold.
INSERT INTO public.social_stats_daily (user_id, platform, handle, day, follower_count, avg_views)
SELECT user_id, platform, lower(handle), (fetched_at AT TIME ZONE 'Asia/Kolkata')::date, follower_count, avg_views
FROM public.social_snapshots WHERE follower_count > 0
ON CONFLICT DO NOTHING;
