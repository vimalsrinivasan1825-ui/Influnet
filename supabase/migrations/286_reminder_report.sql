-- 286: the console's Reminders section (285 does the work, this shows it).
--
-- Days are Indian days, test accounts are left out unless asked for, and everything is
-- counted here. "By itself" is what the system chose; what a person on the team sent, and
-- news about the Influnet collab, is counted apart so it cannot flatter the figures.
-- No count is called "email": the console hides keys of that name from some of the team.

CREATE OR REPLACE FUNCTION public.admin_delegable_modules()
RETURNS TEXT[]
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT ARRAY[
    'overview', 'calls', 'ad_spend', 'manual_payments',
    'founder', 'activity', 'analytics', 'customers', 'app_activity',
    'campaigns', 'projects', 'requests', 'marketplace',
    'payments', 'subscribers',
    'broadcasts', 'reminders', 'leads', 'early_access', 'events', 'level_up', 'first_collab',
    'approvals', 'users', 'access', 'support', 'moderation', 'feedback',
    'report_builder', 'errors', 'otp',
    'team'
  ]::TEXT[];
$$;

CREATE OR REPLACE FUNCTION public.admin_reminders_report(p_from DATE, p_to DATE, p_tests BOOLEAN DEFAULT FALSE)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v JSONB; v_today DATE := (now() AT TIME ZONE 'Asia/Kolkata')::DATE;
BEGIN
  IF NOT public.admin_has_permission('reminders', 'view') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_to < p_from OR p_to - p_from > 366 THEN
    RAISE EXCEPTION 'range too large' USING ERRCODE = '22023';
  END IF;

  WITH who AS (
    SELECT p.id, p.name, p.role = 'influencer' AS creator, p.created_at, p.last_active_at, p.nudges_opt_out, p.is_test_user,
           CASE WHEN p.role = 'influencer' THEN 'creators' ELSE 'brands' END AS side
    FROM public.profiles p WHERE p.role IN ('influencer', 'business_owner') AND (p_tests OR NOT p.is_test_user)
  ),
  sent AS (
    SELECT l.id, l.user_id, l.reason, l.title, l.day, l.sent_at, l.news, coalesce(l.channel, 'push') AS channel, w.name, w.side, w.is_test_user,
           w.created_at > l.sent_at - INTERVAL '30 days' AS new_person,
           l.failed IS NOT NULL OR coalesce(e.status IN ('bounced', 'complained', 'failed'), FALSE) AS failed, l.failed AS why_failed,
           l.delivered_at IS NOT NULL OR l.opened_at IS NOT NULL OR coalesce(e.status = 'delivered', FALSE) AS delivered,
           l.opened_at IS NOT NULL AS opened, l.returned_at IS NOT NULL AS returned, l.acted_at IS NOT NULL AS acted
    FROM public.nudge_log l JOIN who w ON w.id = l.user_id
    LEFT JOIN public.email_deliveries e ON l.channel = 'email' AND e.dedupe_key = 'nudge:' || l.id
    WHERE l.day BETWEEN least(p_from, v_today) AND greatest(p_to, v_today)
  ),
  own AS (SELECT * FROM sent WHERE NOT news),
  held AS (
    SELECT h.user_id, h.reason, h.day, w.side, h.returned_at IS NOT NULL AS returned, h.acted_at IS NOT NULL AS acted
    FROM public.nudge_held h JOIN who w ON w.id = h.user_id WHERE h.day BETWEEN least(p_from, v_today) AND greatest(p_to, v_today)
  ),
  -- One vote per person, so someone who got twenty does not count twenty times.
  each_person AS (
    SELECT 'sent' AS grp, user_id, avg(returned::INT) AS came, avg(acted::INT) AS did, count(*) AS n FROM own
     WHERE day BETWEEN p_from AND p_to AND reason NOT LIKE 'collab%' GROUP BY user_id
    UNION ALL
    SELECT 'held', user_id, avg(returned::INT), avg(acted::INT), count(*) FROM held WHERE day BETWEEN p_from AND p_to GROUP BY user_id
  ),
  reach AS (
    SELECT w.*, r.reach, EXISTS (SELECT 1 FROM auth.users u WHERE u.id = w.id AND u.email_confirmed_at IS NOT NULL
                                   AND NOT EXISTS (SELECT 1 FROM public.email_suppressions s WHERE s.email = lower(u.email))) AS email_ok
    FROM who w CROSS JOIN LATERAL public.push_reach(w.id) r
  )
  SELECT jsonb_build_object(
    'settings', (SELECT jsonb_build_object('mode', n.mode, 'email_mode', n.email_mode, 'email_daily', n.email_daily, 'email_gap_days', n.email_gap_days, 'holdout_percent', n.holdout_percent,
        'from_hour', n.from_hour, 'until_hour', n.until_hour, 'usual_hour', n.usual_hour, 'last_run_at', n.last_run_at, 'timer_ready', n.base_url IS NOT NULL) FROM public.nudge_settings n),
    'kinds', (SELECT coalesce(jsonb_object_agg(k.key, jsonb_build_object('mode', k.mode, 'words', k.words, 'updated_at', k.updated_at)), '{}') FROM public.nudge_kinds k),
    'today', (SELECT jsonb_build_object('sent', count(*), 'push', count(*) FILTER (WHERE channel = 'push'), 'mailed', count(*) FILTER (WHERE channel = 'email'), 'delivered', count(*) FILTER (WHERE delivered),
        'failed', count(*) FILTER (WHERE failed), 'opened', count(*) FILTER (WHERE opened), 'returned', count(*) FILTER (WHERE returned), 'acted', count(*) FILTER (WHERE acted),
        'held', (SELECT count(*) FROM held WHERE day = v_today)) FROM own WHERE day = v_today),
    'others_today', jsonb_build_object(
        'by_hand', (SELECT count(*) FROM sent WHERE news AND day = v_today),
        'broadcast', (SELECT count(DISTINCT d.user_id) FROM public.broadcast_deliveries d JOIN who w ON w.id = d.user_id WHERE d.channel IN ('push', 'email') AND d.status IN ('sent', 'delivered') AND (d.sent_at AT TIME ZONE 'Asia/Kolkata')::DATE = v_today),
        'notices', (SELECT count(*) FROM public.notifications m JOIN who w ON w.id = m.user_id WHERE (m.created_at AT TIME ZONE 'Asia/Kolkata')::DATE = v_today AND m.type NOT IN ('profile_view', 'nudge', 'announcement'))),
    'period', (SELECT jsonb_build_object('sent', count(*), 'people', count(DISTINCT user_id), 'push', count(*) FILTER (WHERE channel = 'push'), 'mailed', count(*) FILTER (WHERE channel = 'email'), 'delivered', count(*) FILTER (WHERE delivered),
        'failed', count(*) FILTER (WHERE failed), 'opened', count(*) FILTER (WHERE opened), 'returned', count(*) FILTER (WHERE returned), 'acted', count(*) FILTER (WHERE acted),
        'held', (SELECT count(*) FROM held WHERE day BETWEEN p_from AND p_to), 'by_hand', (SELECT count(*) FROM sent WHERE news AND day BETWEEN p_from AND p_to)) FROM own WHERE day BETWEEN p_from AND p_to),
    'daily', (SELECT jsonb_agg(jsonb_build_object('day', d.day, 'sent', x.sent, 'returned', x.returned, 'acted', x.acted, 'opened', x.opened) ORDER BY d.day)
        FROM (SELECT generate_series(p_from, p_to, INTERVAL '1 day')::DATE AS day) d
        CROSS JOIN LATERAL (SELECT count(*) AS sent, count(*) FILTER (WHERE returned) AS returned, count(*) FILTER (WHERE acted) AS acted, count(*) FILTER (WHERE opened) AS opened FROM own o WHERE o.day = d.day) x),
    'messages', (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.sent DESC, x.reason), '[]') FROM (
        SELECT reason, count(*) AS sent, count(DISTINCT user_id) AS people, count(*) FILTER (WHERE channel = 'email') AS mailed, count(*) FILTER (WHERE delivered) AS delivered, count(*) FILTER (WHERE failed) AS failed,
               count(*) FILTER (WHERE opened) AS opened, count(*) FILTER (WHERE returned) AS returned, count(*) FILTER (WHERE acted) AS acted
        FROM own WHERE day BETWEEN p_from AND p_to GROUP BY reason) x),
    'audiences', (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.side DESC, x.new_person DESC), '[]') FROM (
        SELECT side, new_person, count(*) AS sent, count(DISTINCT user_id) AS people, count(*) FILTER (WHERE delivered) AS delivered, count(*) FILTER (WHERE opened) AS opened, count(*) FILTER (WHERE returned) AS returned, count(*) FILTER (WHERE acted) AS acted
        FROM own WHERE day BETWEEN p_from AND p_to GROUP BY side, new_person) x),
    'compare', (SELECT coalesce(jsonb_object_agg(x.grp, to_jsonb(x) - 'grp'), '{}') FROM (
        SELECT grp, count(*) AS people, sum(n) AS messages, avg(came) AS came, coalesce(var_samp(came), 0) AS came_var, avg(did) AS did, coalesce(var_samp(did), 0) AS did_var FROM each_person GROUP BY grp) x),
    'reach', (SELECT coalesce(jsonb_object_agg(x.side, to_jsonb(x) - 'side'), '{}') FROM (
        SELECT side, count(*) AS total, count(*) FILTER (WHERE nudges_opt_out) AS opted_out, count(*) FILTER (WHERE NOT nudges_opt_out AND reach = 'on') AS push,
               count(*) FILTER (WHERE NOT nudges_opt_out AND reach <> 'on' AND email_ok) AS mailable, count(*) FILTER (WHERE NOT nudges_opt_out AND reach <> 'on' AND NOT email_ok) AS nobody,
               count(*) FILTER (WHERE reach = 'none') AS never_asked, count(*) FILTER (WHERE reach = 'off') AS turned_off, count(*) FILTER (WHERE reach = 'signed_out') AS signed_out, count(*) FILTER (WHERE reach = 'gone') AS gone
        FROM reach GROUP BY side) x),
    'unreachable', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM (
        SELECT id AS user_id, name, side, reach, email_ok, nudges_opt_out AS opted_out, last_active_at FROM reach WHERE reach <> 'on' OR nudges_opt_out ORDER BY last_active_at DESC NULLS LAST, id LIMIT 100) x),
    'recent', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM (
        SELECT id, user_id, name, side, is_test_user AS is_test, reason, title, channel, sent_at, news, delivered, failed, why_failed, opened, returned, acted FROM sent ORDER BY sent_at DESC, id DESC LIMIT 100) x),
    'tests', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'creator', p.role = 'influencer', 'reach', (SELECT r.reach FROM public.push_reach(p.id) r)) ORDER BY p.name), '[]')
        FROM public.profiles p WHERE p.is_test_user AND p.role IN ('influencer', 'business_owner'))
  ) INTO v;
  RETURN v;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_reminders_report(DATE, DATE, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reminders_report(DATE, DATE, BOOLEAN) TO authenticated, service_role;

-- Let Claude read it too: the same function as 265, with one name more.
DO $$
DECLARE src TEXT;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO src FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'mcp_report';
  IF src IS NOT NULL AND src NOT LIKE '%admin_reminders_report%' THEN
    EXECUTE replace(src, '''admin_push_device_stats'',', '''admin_push_device_stats'', ''admin_reminders_report'',');
  END IF;
END $$;
