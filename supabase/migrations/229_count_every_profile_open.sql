-- 229: every open of a creator's profile is a view.
--
-- Until now a visitor counted once a day however often they came back. The owner
-- wants the number to move each time the link is opened, so views are now opens.
-- People are still kept apart: one row per visitor per day, opens on the row.
--
-- 1. profile_views (signed in, named) gains `opens`; viewed_at becomes the last open.
-- 2. record_profile_visit: no daily limit on opens, and a viral day keeps counting.
-- 3. The creator's totals and the admin statistics add up opens.
--
-- Unchanged: one notification per viewer per day, and nobody's own profile page
-- counts them as a named viewer.

ALTER TABLE public.profile_views ADD COLUMN IF NOT EXISTS opens INTEGER NOT NULL DEFAULT 1;

-- Only record_profile_view() writes here. Left open, a signed-in caller could now
-- give a profile any number of views (190 closed business_profile_views the same way).
REVOKE INSERT, UPDATE, DELETE ON public.profile_views FROM anon, authenticated;

-- CREATE OR REPLACE keeps the grants each function already has.

-- ── 1. Signed-in views ──────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.record_profile_view(
  p_influencer_user_id UUID,
  p_viewer_user_id UUID DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller UUID := auth.uid();
  v_first_today BOOLEAN;
  v_descriptor TEXT;
  v_viewers_today INTEGER;
  v_notification UUID;
BEGIN
  -- The caller must be a real signed-in account, and may only record a view
  -- as themselves — never on behalf of an arbitrary p_viewer_user_id.
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'authentication_required';
  END IF;
  IF p_viewer_user_id IS NOT NULL AND p_viewer_user_id <> v_caller THEN
    RAISE EXCEPTION 'viewer_mismatch';
  END IF;

  -- Never count the creator's own visits to their own profile.
  IF v_caller = p_influencer_user_id THEN
    RETURN;
  END IF;

  INSERT INTO public.profile_views (influencer_user_id, viewer_user_id)
  VALUES (p_influencer_user_id, v_caller)
  ON CONFLICT (influencer_user_id, viewer_user_id, viewed_on) WHERE viewer_user_id IS NOT NULL
  DO UPDATE SET opens = public.profile_views.opens + 1, viewed_at = now()
  RETURNING opens = 1 INTO v_first_today;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_caller AND role = 'business_owner') THEN
    INSERT INTO public.creator_profile_views (creator_id, business_id, view_count, last_viewed_at)
    VALUES (p_influencer_user_id, v_caller, 1, now())
    ON CONFLICT (creator_id, business_id) DO UPDATE
    SET view_count = public.creator_profile_views.view_count + 1,
        last_viewed_at = now();
  END IF;

  -- Notify only for a viewer not yet counted today, and only creators.
  IF NOT v_first_today OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_influencer_user_id AND role = 'influencer'
  ) THEN
    RETURN;
  END IF;

  v_descriptor := COALESCE(public.profile_viewer_descriptor(v_caller), 'Someone');

  SELECT count(DISTINCT viewer_user_id) INTO v_viewers_today
  FROM public.profile_views
  WHERE influencer_user_id = p_influencer_user_id
    AND viewed_on = current_date
    AND viewer_user_id IS NOT NULL;

  SELECT id INTO v_notification
  FROM public.notifications
  WHERE user_id = p_influencer_user_id
    AND type = 'profile_view'
    AND read_at IS NULL
    AND created_at >= date_trunc('day', now())
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_notification IS NULL THEN
    INSERT INTO public.notifications (user_id, type, title, body, link)
    VALUES (
      p_influencer_user_id,
      'profile_view',
      v_descriptor || ' viewed your profile',
      'See who''s been looking at your profile.',
      '/dashboard/profile-viewers'
    );
  ELSE
    UPDATE public.notifications
    SET title = v_viewers_today || ' people viewed your profile today',
        body = 'Latest: ' || lower(left(v_descriptor, 1)) || substr(v_descriptor, 2) || '.',
        created_at = now()
    WHERE id = v_notification;
  END IF;
END;
$$;

-- ── 2. All visits ───────────────────────────────────────────────────────────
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
BEGIN
  IF p_profile_user_id IS NULL
     OR p_visitor_key IS NULL
     OR length(p_visitor_key) NOT BETWEEN 8 AND 80
     OR p_visitor_user_id = p_profile_user_id THEN
    RETURN FALSE;
  END IF;

  -- Here already today: one more view, still one visitor.
  UPDATE public.profile_visits
  SET opens = opens + 1, last_seen_at = now()
  WHERE profile_user_id = p_profile_user_id AND visited_on = v_today AND visitor_key = p_visitor_key;
  IF FOUND THEN
    RETURN TRUE;
  END IF;

  -- Past 20,000 visitors in a day the table stops growing, not the count: later
  -- visitors share one row.
  IF (SELECT count(*) FROM public.profile_visits
      WHERE profile_user_id = p_profile_user_id AND visited_on = v_today) >= 20000 THEN
    INSERT INTO public.profile_visits (profile_user_id, visited_on, visitor_key)
    VALUES (p_profile_user_id, v_today, 'anon:overflow')
    ON CONFLICT (profile_user_id, visited_on, visitor_key)
    DO UPDATE SET opens = public.profile_visits.opens + 1, last_seen_at = now();
    RETURN TRUE;
  END IF;

  INSERT INTO public.profile_visits
    (profile_user_id, visited_on, visitor_key, visitor_user_id, source, device)
  VALUES (p_profile_user_id, v_today, p_visitor_key, p_visitor_user_id, v_source, v_device)
  ON CONFLICT (profile_user_id, visited_on, visitor_key)
  DO UPDATE SET opens = public.profile_visits.opens + 1, last_seen_at = now();
  RETURN TRUE;
END;
$$;

-- ── 3. Totals ───────────────────────────────────────────────────────────────
-- Views per day by people without an account. The column keeps its old name.
CREATE OR REPLACE FUNCTION public.own_guest_visits(p_days INTEGER DEFAULT 60)
RETURNS TABLE (visited_on DATE, visitors BIGINT)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT v.visited_on, sum(v.opens)::bigint
  FROM public.profile_visits v
  WHERE v.profile_user_id = auth.uid()
    AND v.visitor_key LIKE 'anon:%'
    AND v.visited_on > (now() AT TIME ZONE 'Asia/Kolkata')::date - least(greatest(p_days, 1), 366)
  GROUP BY 1;
$$;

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
    SELECT v.viewed_at, v.opens FROM public.profile_views v
    WHERE v.influencer_user_id = (SELECT id FROM me) AND v.viewed_at >= now() - interval '60 days'
    UNION ALL
    SELECT b.viewed_at, 1 FROM public.business_profile_views b
    WHERE b.business_user_id = (SELECT id FROM me) AND b.viewed_at >= now() - interval '60 days'
  ),
  guests AS (SELECT visited_on AS d, visitors AS c FROM public.own_guest_visits(60)),
  views_by_day AS (
    SELECT d, sum(c)::bigint AS c FROM (
      SELECT (viewed_at AT TIME ZONE 'Asia/Kolkata')::date AS d, sum(opens) AS c FROM views GROUP BY 1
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
    'views_current', (SELECT coalesce(sum(opens), 0) FROM views WHERE viewed_at >= now() - interval '30 days')
                   + (SELECT coalesce(sum(c), 0) FROM guests WHERE d >= (SELECT min(first_day) FROM days)),
    'views_prior', (SELECT coalesce(sum(opens), 0) FROM views WHERE viewed_at < now() - interval '30 days')
                 + (SELECT coalesce(sum(c), 0) FROM guests WHERE d < (SELECT min(first_day) FROM days)),
    -- A creator's views are counted per open from 2026-12-28. Until the earlier
    -- month is counted the same way, comparing the two would invent a jump.
    'views_comparable', (SELECT min(first_day) - 30 FROM days) >= DATE '2026-12-28'
                     OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = (SELECT id FROM me) AND role::text = 'influencer'),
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
    SELECT count(*) AS n, coalesce(sum(v.opens), 0) AS opens FROM public.profile_views v
    WHERE v.influencer_user_id = auth.uid() AND v.viewer_user_id IS NOT NULL
      AND (v.viewed_at AT TIME ZONE 'Asia/Kolkata')::date >= (SELECT first_day FROM span)
  )
  SELECT jsonb_build_object(
    'window_days', least(greatest(p_days, 1), 366),
    'guests',  (SELECT count(*) FROM g),
    'members', (SELECT n FROM m),
    'member_opens', (SELECT opens FROM m),
    'views',   (SELECT opens FROM m) + (SELECT coalesce(sum(opens), 0) FROM g),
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

CREATE OR REPLACE FUNCTION public.people_stats(p_ids UUID[])
RETURNS TABLE (
  user_id            UUID,
  social_handles     INTEGER,
  followers          BIGINT,
  portfolio_items    INTEGER,
  profile_views      INTEGER,
  profile_views_30d  INTEGER,
  invoices           INTEGER,
  tax_invoices       INTEGER,
  requests_received  INTEGER,
  requests_sent      INTEGER,
  requests_accepted  INTEGER,
  requests_declined  INTEGER,
  requests_on_hold   INTEGER,
  requests_pending   INTEGER
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH ids AS (
    SELECT DISTINCT unnest(p_ids) AS id
  ),
  rec AS (
    SELECT r.to_user_id AS id,
           count(*) AS total,
           count(*) FILTER (WHERE r.status::text = 'accepted') AS accepted,
           count(*) FILTER (WHERE r.status::text = 'declined') AS declined,
           count(*) FILTER (WHERE r.status::text = 'on_hold')  AS on_hold,
           count(*) FILTER (WHERE r.status::text = 'pending')  AS pending
    FROM public.collab_requests r
    WHERE r.to_user_id = ANY (p_ids)
    GROUP BY 1
  ),
  snt AS (
    SELECT r.from_user_id AS id,
           count(*) AS total,
           count(*) FILTER (WHERE r.status::text = 'accepted') AS accepted,
           count(*) FILTER (WHERE r.status::text = 'declined') AS declined,
           count(*) FILTER (WHERE r.status::text = 'on_hold')  AS on_hold,
           count(*) FILTER (WHERE r.status::text = 'pending')  AS pending
    FROM public.collab_requests r
    WHERE r.from_user_id = ANY (p_ids)
    GROUP BY 1
  ),
  port AS (
    SELECT c.user_id AS id, count(*) AS n
    FROM public.creator_portfolio_items c
    WHERE c.user_id = ANY (p_ids)
    GROUP BY 1
  ),
  vis AS (
    SELECT v.profile_user_id AS id,
           sum(v.opens) AS total,
           sum(v.opens) FILTER (
             WHERE v.visited_on > (now() AT TIME ZONE 'Asia/Kolkata')::DATE - 30
           ) AS last30
    FROM public.profile_visits v
    WHERE v.profile_user_id = ANY (p_ids)
    GROUP BY 1
  ),
  docs AS (
    SELECT d.issued_by AS id,
           count(*) AS total,
           count(*) FILTER (WHERE d.kind = 'tax_invoice') AS tax
    FROM public.project_documents d
    WHERE d.issued_by = ANY (p_ids) AND d.cancelled_at IS NULL
    GROUP BY 1
  )
  SELECT
    i.id,
    ( (nullif(btrim(ip.instagram_handle), '') IS NOT NULL)::INT
    + (nullif(btrim(ip.youtube_handle),   '') IS NOT NULL)::INT
    + (nullif(btrim(ip.tiktok_handle),    '') IS NOT NULL)::INT
    + (nullif(btrim(ip.facebook_handle),  '') IS NOT NULL)::INT
    + (nullif(btrim(ip.twitter_handle),   '') IS NOT NULL)::INT
    + (nullif(btrim(ip.linkedin_handle),  '') IS NOT NULL)::INT
    + (nullif(btrim(ip.snapchat_handle),  '') IS NOT NULL)::INT )::INTEGER,
    ( coalesce(ip.instagram_followers, 0)::BIGINT
    + coalesce(ip.youtube_subscribers, 0)::BIGINT
    + coalesce(ip.tiktok_followers,    0)::BIGINT
    + coalesce(ip.facebook_followers,  0)::BIGINT
    + coalesce(ip.twitter_followers,   0)::BIGINT ),
    coalesce(port.n, 0)::INTEGER,
    coalesce(vis.total, 0)::INTEGER,
    coalesce(vis.last30, 0)::INTEGER,
    coalesce(docs.total, 0)::INTEGER,
    coalesce(docs.tax, 0)::INTEGER,
    coalesce(rec.total, 0)::INTEGER,
    coalesce(snt.total, 0)::INTEGER,
    coalesce(CASE WHEN p.role::text = 'influencer' THEN rec.accepted ELSE snt.accepted END, 0)::INTEGER,
    coalesce(CASE WHEN p.role::text = 'influencer' THEN rec.declined ELSE snt.declined END, 0)::INTEGER,
    coalesce(CASE WHEN p.role::text = 'influencer' THEN rec.on_hold  ELSE snt.on_hold  END, 0)::INTEGER,
    coalesce(CASE WHEN p.role::text = 'influencer' THEN rec.pending  ELSE snt.pending  END, 0)::INTEGER
  FROM ids i
  JOIN public.profiles p ON p.id = i.id
  LEFT JOIN public.influencer_profiles ip ON ip.user_id = i.id
  LEFT JOIN rec  ON rec.id  = i.id
  LEFT JOIN snt  ON snt.id  = i.id
  LEFT JOIN port ON port.id = i.id
  LEFT JOIN vis  ON vis.id  = i.id
  LEFT JOIN docs ON docs.id = i.id;
$$;
