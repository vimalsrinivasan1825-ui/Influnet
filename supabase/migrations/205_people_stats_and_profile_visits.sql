-- Migration 205: per-person statistics for the admin console.
--
-- Customer tracking (and a user's detail page) now show, for every account:
-- social handles added, total followers, portfolio items, profile views,
-- invoices generated, and requests received/sent with how they were answered
-- (accepted / declined / on hold / awaiting reply).
--
-- Three pieces:
--
-- 1. REQUESTS CAN BE PUT ON HOLD (value added in 204). Only the recipient may
--    hold a request, and only while it is pending. A held request still
--    blocks a duplicate from the same sender, can be accepted or declined
--    from hold, and the sender can still cancel it.
--
-- 2. PROFILE VISITS, INCLUDING SIGNED-OUT ONES. profile_views (012/199) only
--    ever counted signed-in viewers, but most people reach a creator's page
--    from the link in their bio, logged out. profile_visits keeps ONE row per
--    visitor per profile per day (IST), written only by the server
--    (record_profile_visit, service_role) from a beacon the page sends after it
--    loads. Bots that do not run scripts never send it, and the mobile app's
--    own embed (`?app=1`) does not either. A visitor is a salted, daily-rotating
--    hash (lib/profile-reach.ts), never an address. A hard ceiling of 5,000
--    rows per profile per day bounds what a flood can write. Counting starts
--    when this migration is applied; the console says so.
--
-- 3. people_stats(uuid[]) computes everything above in SQL for a set of users
--    (never count rows in Node: PostgREST caps responses at 1000). It is
--    internal; admin_customer_tracking and admin_user_stats wrap it behind
--    admin_has_permission().
--
-- Invoices need no new table: project_documents (124) already stores one row
-- per document issued, with issued_by.

-- ── 1. On hold ──────────────────────────────────────────────────────────────

-- One OPEN request per sender/recipient pair, where open now means pending or
-- on hold. Replaces the two identical pending-only indexes (002 and 048).
CREATE UNIQUE INDEX IF NOT EXISTS collab_requests_one_open_per_pair
  ON public.collab_requests (from_user_id, to_user_id)
  WHERE status IN ('pending', 'on_hold');
DROP INDEX IF EXISTS public.collab_requests_one_pending_per_pair;
DROP INDEX IF EXISTS public.collab_requests_unique_pending;

-- Same guard as 184, plus who may hold a request.
CREATE OR REPLACE FUNCTION public.collab_requests_guard_write()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.status := 'pending';
    RETURN NEW;
  END IF;

  IF NEW.from_user_id IS DISTINCT FROM OLD.from_user_id
     OR NEW.to_user_id IS DISTINCT FROM OLD.to_user_id
     OR NEW.message IS DISTINCT FROM OLD.message
     OR NEW.budget IS DISTINCT FROM OLD.budget THEN
    RAISE EXCEPTION 'collab request fields are immutable' USING ERRCODE = '42501';
  END IF;

  IF NEW.status::text = 'accepted' AND OLD.status::text <> 'accepted'
     AND auth.uid() IS DISTINCT FROM OLD.to_user_id THEN
    RAISE EXCEPTION 'only the recipient can accept' USING ERRCODE = '42501';
  END IF;

  IF NEW.status::text = 'on_hold' AND OLD.status::text <> 'on_hold'
     AND (auth.uid() IS DISTINCT FROM OLD.to_user_id OR OLD.status::text <> 'pending') THEN
    RAISE EXCEPTION 'only the recipient can hold a pending request' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

-- Same as 069, except a held request can be accepted too.
CREATE OR REPLACE FUNCTION public.accept_collab_request(
  request_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req public.collab_requests%ROWTYPE;
  v_conv UUID;
  v_project_id BIGINT;
  v_already BOOLEAN := FALSE;
BEGIN
  SELECT * INTO v_req
  FROM public.collab_requests
  WHERE id = request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'request_not_found';
  END IF;

  IF auth.uid() IS NULL OR auth.uid() <> v_req.to_user_id THEN
    RAISE EXCEPTION 'only_receiver_can_accept';
  END IF;

  IF v_req.status = 'accepted' THEN
    v_already := TRUE;
  ELSIF v_req.status::text NOT IN ('pending', 'on_hold') THEN
    RAISE EXCEPTION 'request_not_pending';
  ELSE
    UPDATE public.collab_requests
    SET status = 'accepted'
    WHERE id = request_id;
  END IF;

  SELECT cp1.conversation_id INTO v_conv
  FROM public.conversation_participants cp1
  JOIN public.conversation_participants cp2
    ON cp1.conversation_id = cp2.conversation_id
  WHERE cp1.user_id = v_req.from_user_id AND cp2.user_id = v_req.to_user_id
  LIMIT 1;

  IF v_conv IS NULL THEN
    INSERT INTO public.conversations DEFAULT VALUES RETURNING id INTO v_conv;
    INSERT INTO public.conversation_participants (conversation_id, user_id)
    VALUES (v_conv, v_req.from_user_id), (v_conv, v_req.to_user_id)
    ON CONFLICT DO NOTHING;
  END IF;

  SELECT id INTO v_project_id
  FROM public.campaign_projects
  WHERE collab_request_id = request_id
  LIMIT 1;

  RETURN jsonb_build_object(
    'request_id', request_id,
    'status', 'accepted',
    'conversation_id', v_conv,
    'project_id', v_project_id,
    'already_accepted', v_already
  );
END;
$$;

-- ── 2. Profile visits ───────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.profile_visits (
  profile_user_id UUID NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  visited_on      DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Kolkata')::DATE),
  -- The signed-in visitor's id, or 'anon:<hash>' for a signed-out one.
  visitor_key     TEXT NOT NULL,
  visitor_user_id UUID REFERENCES public.profiles (id) ON DELETE SET NULL,
  first_seen_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_user_id, visited_on, visitor_key)
);

ALTER TABLE public.profile_visits ENABLE ROW LEVEL SECURITY;
-- No policies: nobody reads or writes it through PostgREST.
REVOKE ALL ON public.profile_visits FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_profile_visit(
  p_profile_user_id UUID,
  p_visitor_key     TEXT,
  p_visitor_user_id UUID DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today DATE := (now() AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_rows  INTEGER;
BEGIN
  IF p_profile_user_id IS NULL
     OR p_visitor_key IS NULL
     OR length(p_visitor_key) NOT BETWEEN 8 AND 80
     OR p_visitor_user_id = p_profile_user_id THEN
    RETURN FALSE;
  END IF;

  -- Ceiling per profile per day: the most a flood of forged visitors can write.
  IF (SELECT count(*) FROM public.profile_visits
      WHERE profile_user_id = p_profile_user_id AND visited_on = v_today) >= 5000 THEN
    RETURN FALSE;
  END IF;

  INSERT INTO public.profile_visits (profile_user_id, visited_on, visitor_key, visitor_user_id)
  VALUES (p_profile_user_id, v_today, p_visitor_key, p_visitor_user_id)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.record_profile_visit(UUID, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_profile_visit(UUID, TEXT, UUID) TO service_role;

-- ── 3. Statistics ───────────────────────────────────────────────────────────

-- Request outcomes are counted on the side that answers for that role: a
-- creator's are the requests they RECEIVED, a business's the ones it SENT.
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
           count(*) AS total,
           count(*) FILTER (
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

REVOKE ALL ON FUNCTION public.people_stats(UUID[]) FROM PUBLIC, anon, authenticated;

-- One person, for the user detail page. Gated on the Users section.
CREATE OR REPLACE FUNCTION public.admin_user_stats(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row JSONB;
BEGIN
  IF NOT public.admin_has_permission('users', 'view') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT to_jsonb(s) - 'user_id' INTO v_row
  FROM public.people_stats(ARRAY[p_user_id]) s;

  RETURN coalesce(v_row, '{}'::jsonb)
    || jsonb_build_object('profile_views_since', (SELECT min(first_seen_at) FROM public.profile_visits));
END;
$$;

REVOKE ALL ON FUNCTION public.admin_user_stats(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_user_stats(UUID) TO authenticated;

-- Customer tracking: 196's version plus the statistics, and three new sorts
-- (followers | views | requests).
CREATE OR REPLACE FUNCTION public.admin_customer_tracking(
  p_search TEXT DEFAULT NULL,
  p_role   TEXT DEFAULT NULL,
  p_stage  TEXT DEFAULT NULL,
  p_tier   TEXT DEFAULT NULL,
  p_city   TEXT DEFAULT NULL,
  p_dormant_days INT DEFAULT NULL,
  p_sort   TEXT DEFAULT 'recent',   -- recent | gmv | projects | oldest | followers | views | requests
  p_limit  INT DEFAULT 50,
  p_offset INT DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit  INT := least(greatest(coalesce(p_limit, 50), 1), 500);
  v_offset INT := greatest(coalesce(p_offset, 0), 0);
  v_q      TEXT := nullif(lower(trim(coalesce(p_search, ''))), '');
  v_super  BOOLEAN := public.caller_is_super_admin();
  v_sort   TEXT := coalesce(p_sort, 'recent');
  v_result JSONB;
BEGIN
  IF NOT public.admin_has_permission('customers', 'view') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  WITH people AS (
    SELECT p.id, p.name, p.email, p.phone, p.role::TEXT AS role, p.created_at, p.last_active_at,
           p.verification_status,
           COALESCE(ip.city, bp.city, p.location) AS city,
           bp.approval_status, bp.company_name, ip.username AS creator_username,
           bp.username AS business_username,
           public.current_tier(p.id)::TEXT AS tier,
           public.user_lifecycle_stage(p.id, p.role::TEXT) AS stage,
           (SELECT count(*) FROM public.collab_requests r WHERE r.from_user_id = p.id OR r.to_user_id = p.id) AS requests,
           (SELECT count(*) FROM public.campaign_projects c WHERE c.owner_user_id = p.id OR c.counterparty_user_id = p.id) AS projects,
           (SELECT count(*) FROM public.campaign_projects c WHERE c.status = 'completed'
             AND (c.owner_user_id = p.id OR c.counterparty_user_id = p.id)) AS completed,
           (SELECT coalesce(sum(pp.amount), 0) FROM public.project_payments pp
             WHERE pp.status = 'paid' AND pp.payer_id = p.id) AS paid_paise,
           (SELECT coalesce(sum(pp.amount), 0) FROM public.project_payments pp
             JOIN public.campaign_projects c ON c.id = pp.project_id
             WHERE pp.status = 'paid' AND pp.payer_id <> p.id
               AND (c.owner_user_id = p.id OR c.counterparty_user_id = p.id)) AS earned_paise,
           (SELECT count(*) FROM public.support_tickets t WHERE t.user_id = p.id AND t.status <> 'resolved') AS open_tickets,
           (SELECT count(*) FROM public.user_reports r WHERE r.reported_id = p.id) AS reports_against,
           (SELECT count(*) FROM public.push_devices d WHERE d.user_id = p.id AND d.disabled_at IS NULL) AS devices
    FROM public.profiles p
    LEFT JOIN public.influencer_profiles ip ON ip.user_id = p.id
    LEFT JOIN public.business_profiles  bp ON bp.user_id = p.id
    WHERE p.role::TEXT IN ('influencer', 'business_owner')
  ),
  filtered AS (
    SELECT * FROM people
    WHERE (p_role IS NULL OR role = p_role)
      AND (p_stage IS NULL OR stage = p_stage)
      AND (p_tier IS NULL OR tier = p_tier)
      AND (p_city IS NULL OR lower(coalesce(city, '')) = lower(p_city))
      AND (p_dormant_days IS NULL OR last_active_at IS NULL
           OR last_active_at < now() - make_interval(days => p_dormant_days))
      AND (v_q IS NULL
           OR lower(coalesce(name, '')) LIKE '%' || v_q || '%'
           OR lower(coalesce(email, '')) LIKE '%' || v_q || '%'
           OR lower(coalesce(company_name, '')) LIKE '%' || v_q || '%'
           OR lower(coalesce(creator_username, '')) LIKE '%' || v_q || '%'
           OR replace(coalesce(phone, ''), ' ', '') LIKE '%' || replace(v_q, ' ', '') || '%')
  ),
  stats AS (
    SELECT * FROM public.people_stats(ARRAY(SELECT id FROM filtered))
  ),
  joined AS (
    SELECT f.*, s.social_handles, s.followers, s.portfolio_items, s.profile_views,
           s.profile_views_30d, s.invoices, s.tax_invoices, s.requests_received,
           s.requests_sent, s.requests_accepted, s.requests_declined,
           s.requests_on_hold, s.requests_pending
    FROM filtered f
    LEFT JOIN stats s ON s.user_id = f.id
  ),
  paged AS (
    SELECT j.*,
           row_number() OVER (ORDER BY
             CASE WHEN v_sort = 'gmv' THEN (j.paid_paise + j.earned_paise) END DESC NULLS LAST,
             CASE WHEN v_sort = 'projects' THEN j.projects END DESC NULLS LAST,
             CASE WHEN v_sort = 'followers' THEN j.followers END DESC NULLS LAST,
             CASE WHEN v_sort = 'views' THEN j.profile_views END DESC NULLS LAST,
             CASE WHEN v_sort = 'requests' THEN (j.requests_received + j.requests_sent) END DESC NULLS LAST,
             CASE WHEN v_sort = 'oldest' THEN j.created_at END ASC,
             coalesce(j.last_active_at, j.created_at) DESC
           ) AS rn
    FROM joined j
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM filtered),
    'summary', jsonb_build_object(
      'creators',   (SELECT count(*) FROM people WHERE role = 'influencer'),
      'businesses', (SELECT count(*) FROM people WHERE role = 'business_owner'),
      'pro',        (SELECT count(*) FROM people WHERE tier = 'pro'),
      'dormant_14d',(SELECT count(*) FROM people WHERE last_active_at IS NULL OR last_active_at < now() - INTERVAL '14 days'),
      'by_stage', COALESCE((SELECT jsonb_agg(jsonb_build_object('role', role, 'stage', stage, 'count', c))
                    FROM (SELECT role, stage, count(*) c FROM people GROUP BY 1, 2) x), '[]'::jsonb),
      'profile_views_since', (SELECT min(first_seen_at) FROM public.profile_visits)
    ),
    'rows', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id', g.id, 'name', g.name, 'email', g.email,
        'phone', CASE WHEN v_super THEN g.phone ELSE public.mask_phone(g.phone) END,
        'role', g.role, 'company_name', g.company_name,
        'username', coalesce(g.creator_username, g.business_username),
        'city', g.city, 'tier', g.tier, 'stage', g.stage,
        'verification_status', g.verification_status, 'approval_status', g.approval_status,
        'created_at', g.created_at, 'last_active_at', g.last_active_at,
        'requests', g.requests, 'projects', g.projects, 'completed', g.completed,
        'paid_paise', g.paid_paise, 'earned_paise', g.earned_paise,
        'open_tickets', g.open_tickets, 'reports_against', g.reports_against, 'devices', g.devices,
        'social_handles', g.social_handles, 'followers', g.followers,
        'portfolio_items', g.portfolio_items,
        'profile_views', g.profile_views, 'profile_views_30d', g.profile_views_30d,
        'invoices', g.invoices, 'tax_invoices', g.tax_invoices,
        'requests_received', g.requests_received, 'requests_sent', g.requests_sent,
        'requests_accepted', g.requests_accepted, 'requests_declined', g.requests_declined,
        'requests_on_hold', g.requests_on_hold, 'requests_pending', g.requests_pending)
      ORDER BY g.rn)
      FROM paged g
      WHERE g.rn > v_offset AND g.rn <= v_offset + v_limit), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_customer_tracking(TEXT, TEXT, TEXT, TEXT, TEXT, INT, TEXT, INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_customer_tracking(TEXT, TEXT, TEXT, TEXT, TEXT, INT, TEXT, INT, INT) TO authenticated;
