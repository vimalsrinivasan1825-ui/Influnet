-- 219_customer_platforms_and_daily_people.sql
--
-- Two requests for the admin console (WhatsApp group, 26 December 2026):
--
-- 1. Customer tracking says who uses the iPhone app, the Android app and the
--    website, for creators and businesses separately. The data has been in
--    user_daily_activity since migration 152; it was only never shown here.
--
-- 2. A number on Daily metrics opens the people behind it. admin_daily_people
--    counts exactly as admin_daily_metrics (196) does, so the list is always as
--    long as the number that was clicked. CHANGE THEM TOGETHER.
--
-- Safe to run twice.

-- ── 1. Customer tracking ───────────────────────────────────────────────────
-- One more argument makes a new signature. Without the DROP both would exist
-- and every call that leaves the new one out would be ambiguous.
DROP FUNCTION IF EXISTS public.admin_customer_tracking(TEXT, TEXT, TEXT, TEXT, TEXT, INT, TEXT, INT, INT);

CREATE OR REPLACE FUNCTION public.admin_customer_tracking(
  p_search TEXT DEFAULT NULL,
  p_role   TEXT DEFAULT NULL,
  p_stage  TEXT DEFAULT NULL,
  p_tier   TEXT DEFAULT NULL,
  p_city   TEXT DEFAULT NULL,
  p_dormant_days INT DEFAULT NULL,
  p_sort   TEXT DEFAULT 'recent',   -- recent | newest | oldest | gmv | projects | followers | views | requests
  p_limit  INT DEFAULT 50,
  p_offset INT DEFAULT 0,
  p_platform TEXT DEFAULT NULL      -- ios | android | web | unknown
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
           (SELECT count(*) FROM public.push_devices d WHERE d.user_id = p.id AND d.disabled_at IS NULL) AS devices,
           -- Where they have used Influnet, the first one first. 'unknown' is
           -- activity from before the platform was recorded (152).
           (SELECT coalesce(jsonb_agg(u.platform ORDER BY u.first_seen, u.platform), '[]'::jsonb)
              FROM (SELECT a.platform, min(a.first_seen_at) AS first_seen
                      FROM public.user_daily_activity a
                     WHERE a.user_id = p.id AND a.platform <> 'unknown'
                     GROUP BY a.platform) u) AS platforms
    FROM public.profiles p
    LEFT JOIN public.influencer_profiles ip ON ip.user_id = p.id
    LEFT JOIN public.business_profiles  bp ON bp.user_id = p.id
    WHERE p.role::TEXT IN ('influencer', 'business_owner')
      AND NOT p.is_test_user
  ),
  filtered AS (
    SELECT * FROM people
    WHERE (p_role IS NULL OR role = p_role)
      AND (p_stage IS NULL OR stage = p_stage)
      AND (p_tier IS NULL OR tier = p_tier)
      AND (p_platform IS NULL
           OR CASE WHEN p_platform = 'unknown' THEN platforms = '[]'::jsonb ELSE platforms ? p_platform END)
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
             CASE WHEN v_sort = 'newest' THEN j.created_at END DESC NULLS LAST,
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
      -- One person can be on more than one platform, so these overlap.
      'by_role', COALESCE((SELECT jsonb_object_agg(x.role, to_jsonb(x) - 'role') FROM (
                    SELECT role, count(*) AS total,
                           count(*) FILTER (WHERE platforms ? 'ios') AS ios,
                           count(*) FILTER (WHERE platforms ? 'android') AS android,
                           count(*) FILTER (WHERE platforms ? 'web') AS web,
                           count(*) FILTER (WHERE platforms = '[]'::jsonb) AS unknown,
                           count(*) FILTER (WHERE tier = 'pro') AS pro,
                           count(*) FILTER (WHERE last_active_at IS NULL OR last_active_at < now() - INTERVAL '14 days') AS dormant_14d
                      FROM people GROUP BY role) x), '{}'::jsonb),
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
        'platforms', g.platforms,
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

REVOKE ALL ON FUNCTION public.admin_customer_tracking(TEXT, TEXT, TEXT, TEXT, TEXT, INT, TEXT, INT, INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_customer_tracking(TEXT, TEXT, TEXT, TEXT, TEXT, INT, TEXT, INT, INT, TEXT) TO authenticated;

-- ── 2. The people behind one daily number ──────────────────────────────────
-- One row per thing counted: who did it, with whom, and when. Not callable by
-- clients; admin_daily_people below checks the caller first.
CREATE OR REPLACE FUNCTION public.daily_metric_events(p_day DATE, p_metric TEXT)
RETURNS TABLE (user_id UUID, other_id UUID, at TIMESTAMPTZ)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
BEGIN
  CASE p_metric
    WHEN 'signups_creators' THEN
      RETURN QUERY SELECT r.id, NULL::UUID, r.created_at FROM public.profiles r WHERE r.role = 'influencer' AND (r.created_at AT TIME ZONE 'Asia/Kolkata')::DATE = p_day;
    WHEN 'signups_businesses' THEN
      RETURN QUERY SELECT r.id, NULL::UUID, r.created_at FROM public.profiles r WHERE r.role = 'business_owner' AND (r.created_at AT TIME ZONE 'Asia/Kolkata')::DATE = p_day;
    WHEN 'verified' THEN
      RETURN QUERY SELECT r.id, NULL::UUID, r.verified_at FROM public.profiles r WHERE (r.verified_at AT TIME ZONE 'Asia/Kolkata')::DATE = p_day;
    WHEN 'deletions' THEN
      RETURN QUERY SELECT r.user_id, NULL::UUID, r.deleted_at FROM public.deleted_accounts r WHERE (r.deleted_at AT TIME ZONE 'Asia/Kolkata')::DATE = p_day;
    WHEN 'dau' THEN
      RETURN QUERY SELECT r.user_id, NULL::UUID, max(r.last_seen_at) FROM public.user_daily_activity r WHERE r.day_ist = p_day GROUP BY r.user_id;
    WHEN 'wau' THEN
      RETURN QUERY SELECT r.user_id, NULL::UUID, max(r.last_seen_at) FROM public.user_daily_activity r WHERE r.day_ist BETWEEN p_day - 6 AND p_day GROUP BY r.user_id;
    WHEN 'mau' THEN
      RETURN QUERY SELECT r.user_id, NULL::UUID, max(r.last_seen_at) FROM public.user_daily_activity r WHERE r.day_ist BETWEEN p_day - 27 AND p_day GROUP BY r.user_id;
    WHEN 'new_active' THEN
      RETURN QUERY SELECT r.user_id, NULL::UUID, min(r.first_seen_at) FROM public.user_daily_activity r WHERE r.day_ist = p_day
        AND NOT EXISTS (SELECT 1 FROM public.user_daily_activity b WHERE b.user_id = r.user_id AND b.day_ist < p_day) GROUP BY r.user_id;
    WHEN 'requests_sent' THEN
      RETURN QUERY SELECT r.from_user_id, r.to_user_id, r.created_at FROM public.collab_requests r WHERE (r.created_at AT TIME ZONE 'Asia/Kolkata')::DATE = p_day;
    WHEN 'requests_accepted' THEN
      RETURN QUERY SELECT r.from_user_id, r.to_user_id, r.updated_at FROM public.collab_requests r WHERE r.status = 'accepted' AND (r.updated_at AT TIME ZONE 'Asia/Kolkata')::DATE = p_day;
    WHEN 'proposals_sent' THEN
      RETURN QUERY SELECT r.proposed_by, CASE WHEN c.from_user_id = r.proposed_by THEN c.to_user_id ELSE c.from_user_id END, r.created_at
        FROM public.project_proposals r LEFT JOIN public.collab_requests c ON c.id = r.collab_request_id WHERE (r.created_at AT TIME ZONE 'Asia/Kolkata')::DATE = p_day;
    WHEN 'projects_created' THEN
      RETURN QUERY SELECT r.owner_user_id, r.counterparty_user_id, r.created_at FROM public.campaign_projects r WHERE (r.created_at AT TIME ZONE 'Asia/Kolkata')::DATE = p_day;
    WHEN 'projects_completed' THEN
      RETURN QUERY SELECT r.owner_user_id, r.counterparty_user_id, r.completed_at FROM public.campaign_projects r WHERE (r.completed_at AT TIME ZONE 'Asia/Kolkata')::DATE = p_day;
    WHEN 'campaigns_published' THEN
      RETURN QUERY SELECT r.business_user_id, NULL::UUID, r.published_at FROM public.campaigns r WHERE (r.published_at AT TIME ZONE 'Asia/Kolkata')::DATE = p_day;
    WHEN 'applications' THEN
      RETURN QUERY SELECT r.creator_user_id, c.business_user_id, r.created_at
        FROM public.campaign_applications r LEFT JOIN public.campaigns c ON c.id = r.campaign_id WHERE (r.created_at AT TIME ZONE 'Asia/Kolkata')::DATE = p_day;
    WHEN 'payments_paid' THEN
      RETURN QUERY SELECT r.payer_id, CASE WHEN c.owner_user_id = r.payer_id THEN c.counterparty_user_id ELSE c.owner_user_id END, r.paid_at
        FROM public.project_payments r LEFT JOIN public.campaign_projects c ON c.id = r.project_id WHERE r.status = 'paid' AND (r.paid_at AT TIME ZONE 'Asia/Kolkata')::DATE = p_day;
    WHEN 'pro_paid' THEN
      RETURN QUERY SELECT r.user_id, NULL::UUID, r.paid_at FROM public.pro_orders r WHERE r.status = 'paid' AND (r.paid_at AT TIME ZONE 'Asia/Kolkata')::DATE = p_day;
    ELSE
      RAISE EXCEPTION 'unknown metric';
  END CASE;
END;
$$;

REVOKE ALL ON FUNCTION public.daily_metric_events(DATE, TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_daily_people(
  p_day    DATE,
  p_metric TEXT,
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
  v_super  BOOLEAN := public.caller_is_super_admin();
BEGIN
  -- The metrics are totals. Names and contacts need a section that already
  -- shows them, or this would hand personal data to analytics-only staff.
  IF NOT (public.admin_has_permission('analytics', 'view')
          AND (public.admin_has_permission('customers', 'view') OR public.admin_has_permission('users', 'view'))) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  RETURN (
    WITH events AS (
      SELECT e.*, row_number() OVER (ORDER BY e.at DESC, e.user_id, e.other_id) AS rn
      FROM public.daily_metric_events(p_day, p_metric) e
    )
    SELECT jsonb_build_object(
      'total', (SELECT count(*) FROM events),
      'rows', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          -- NULL once the account is gone: there is no page to open.
          'user_id', p.id,
          'name', p.name,
          'company_name', b.company_name,
          'email', p.email,
          'phone', CASE WHEN v_super THEN p.phone ELSE public.mask_phone(p.phone) END,
          'role', coalesce(p.role::TEXT, x.role),
          'city', coalesce(i.city, b.city, p.location, x.city),
          'is_test', coalesce(p.is_test_user, FALSE),
          'at', e.at,
          'other_name', coalesce(ob.company_name, o.name)
        ) ORDER BY e.rn)
        FROM events e
        LEFT JOIN public.profiles p ON p.id = e.user_id
        LEFT JOIN public.influencer_profiles i ON i.user_id = p.id
        LEFT JOIN public.business_profiles b ON b.user_id = p.id
        LEFT JOIN public.deleted_accounts x ON x.user_id = e.user_id AND p.id IS NULL
        LEFT JOIN public.profiles o ON o.id = e.other_id
        LEFT JOIN public.business_profiles ob ON ob.user_id = o.id
        WHERE e.rn > v_offset AND e.rn <= v_offset + v_limit
      ), '[]'::jsonb)
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_daily_people(DATE, TEXT, INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_daily_people(DATE, TEXT, INT, INT) TO authenticated;

NOTIFY pgrst, 'reload schema';
