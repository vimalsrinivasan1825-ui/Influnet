-- 248: can we reach their phone?
--
-- "Not opened" on the first collab said nothing about whether the message could
-- arrive at all. push_reach() answers that without sending anything, by the same
-- rule sendPush() uses to pick phones. And what Google or Apple said about a
-- message sent by hand is now kept with it, so the history can show it.

ALTER TABLE public.nudge_log ADD COLUMN IF NOT EXISTS push TEXT CHECK (push IS NULL OR char_length(push) <= 300);

-- The answers given before this were only in the audit log.
UPDATE public.nudge_log n SET push = left(a.push, 300)
FROM (
  SELECT DISTINCT ON (l.id) l.id, x.metadata ->> 'push' AS push
  FROM public.admin_audit_log x
  JOIN public.nudge_log l ON l.user_id = x.target_id AND l.sent_at BETWEEN x.created_at - INTERVAL '1 minute' AND x.created_at
  WHERE x.action IN ('first_collab_started', 'nudge_sent_now') AND x.metadata ? 'push'
  ORDER BY l.id, x.created_at
) a
WHERE n.id = a.id AND n.push IS NULL;

-- on          a phone with notifications allowed
-- signed_out  they logged out on it
-- gone        Google or Apple said the app is no longer there
-- off         notifications turned off
-- none        no phone was ever registered
CREATE OR REPLACE FUNCTION public.push_reach(p_user UUID)
RETURNS TABLE (reach TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(d.state, 'none')
  FROM (SELECT 1) one
  LEFT JOIN LATERAL (
    SELECT CASE WHEN x.disabled_at IS NULL AND x.permission = 'granted' THEN 'on'
                WHEN x.disabled_reason = 'signed_out' THEN 'signed_out'
                WHEN x.disabled_reason IN ('DeviceNotRegistered', 'replaced') THEN 'gone'
                ELSE 'off' END AS state
    FROM public.push_devices x WHERE x.user_id = p_user
    ORDER BY (x.disabled_at IS NULL AND x.permission = 'granted') DESC, x.last_seen_at DESC LIMIT 1
  ) d ON TRUE;
$$;
REVOKE ALL ON FUNCTION public.push_reach(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.push_reach(UUID) TO service_role;

-- The three reports of migration 224, each with that added.
CREATE OR REPLACE FUNCTION public.admin_first_collab_report(
  p_search TEXT DEFAULT NULL,
  p_filter TEXT DEFAULT NULL,  -- a status, or: help | proof | interested | pushed_back | unopened | unreachable
  p_limit  INT DEFAULT 50,
  p_offset INT DEFAULT 0
)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_q TEXT := nullif(lower(btrim(coalesce(p_search, ''))), ''); v_result JSONB;
BEGIN
  IF NOT public.admin_has_permission('first_collab', 'view') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  WITH base AS (
    SELECT c.*, p.name, p.email, ip.username, coalesce(p.is_test_user, FALSE) AS is_test, p.last_active_at,
           d.reach,
           e.opens, e.questions, e.laters, e.last_reason, e.last_at,
           h.id AS help_id, h.way AS help_way, h.phone AS help_phone, h.best_time AS help_time, h.reason AS help_reason, h.note AS help_note, h.created_at AS help_at, h.ticket_id,
           CASE WHEN c.status <> 'offered' THEN 'started' WHEN h.id IS NOT NULL THEN 'help'
                WHEN e.laters >= 2 THEN 'pushed_back' WHEN e.questions > 0 OR e.opens >= 2 THEN 'interested'
                WHEN c.seen_at IS NOT NULL THEN 'looked' ELSE 'unopened' END AS interest
    FROM public.first_collabs c
    JOIN public.profiles p ON p.id = c.user_id
    LEFT JOIN public.influencer_profiles ip ON ip.user_id = c.user_id
    LEFT JOIN public.first_collab_help h ON h.user_id = c.user_id AND h.status = 'open'
    CROSS JOIN LATERAL public.push_reach(c.user_id) d
    CROSS JOIN LATERAL (
      SELECT count(*) FILTER (WHERE x.kind = 'open') AS opens, count(*) FILTER (WHERE x.kind = 'question') AS questions,
             count(*) FILTER (WHERE x.kind = 'later') AS laters, max(x.created_at) AS last_at,
             (array_agg(x.detail ORDER BY x.created_at DESC) FILTER (WHERE x.kind = 'later' AND x.detail IS NOT NULL))[1] AS last_reason
      FROM public.first_collab_events x WHERE x.user_id = c.user_id) e
  ), filtered AS (
    SELECT * FROM base
    WHERE (p_filter IS NULL OR status = p_filter OR interest = p_filter
           OR (p_filter = 'unreachable' AND reach <> 'on')
           OR (p_filter = 'help' AND help_id IS NOT NULL) OR (p_filter = 'proof' AND proof_status = 'pending'))
      AND (v_q IS NULL OR lower(coalesce(name, '')) LIKE '%' || v_q || '%' OR lower(coalesce(email, '')) LIKE '%' || v_q || '%'
           OR lower(coalesce(username, '')) LIKE '%' || v_q || '%')
  ), counted AS (SELECT * FROM base WHERE NOT is_test)
  SELECT jsonb_build_object(
    'settings', (SELECT to_jsonb(s) - 'id' - 'updated_by' FROM public.first_collab_settings s),
    'nudges', (SELECT jsonb_build_object('mode', n.mode, 'last_run_at', n.last_run_at, 'last_result', n.last_result, 'timer_ready', n.base_url IS NOT NULL) FROM public.nudge_settings n),
    'funnel', (SELECT jsonb_build_object('offered', count(*), 'opened', count(*) FILTER (WHERE seen_at IS NOT NULL),
        'accepted', count(*) FILTER (WHERE accepted_at IS NOT NULL), 'planned', count(*) FILTER (WHERE idea IS NOT NULL),
        'posted', count(*) FILTER (WHERE posted_at IS NOT NULL), 'won', count(*) FILTER (WHERE status = 'won')) FROM counted),
    'waiting', (SELECT jsonb_build_object('help', count(*) FILTER (WHERE help_id IS NOT NULL), 'proof', count(*) FILTER (WHERE proof_status = 'pending'),
        'reward', count(*) FILTER (WHERE reward_manual)) FROM base),
    'interest', (SELECT coalesce(jsonb_object_agg(interest, n), '{}') FROM (SELECT interest, count(*) AS n FROM counted GROUP BY 1) x),
    'questions', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM (SELECT ev.detail AS key, count(*) AS n FROM public.first_collab_events ev JOIN counted b ON b.user_id = ev.user_id
        WHERE ev.kind = 'question' GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 8) x),
    'reasons', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM (SELECT coalesce(ev.detail, 'none') AS key, count(*) AS n FROM public.first_collab_events ev JOIN counted b ON b.user_id = ev.user_id
        WHERE ev.kind = 'later' GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 8) x),
    'sends', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM (SELECT reason, count(*) AS sent, count(opened_at) AS opened, count(coalesce(opened_at, returned_at)) AS returned
        FROM public.nudge_log WHERE sent_at > now() - INTERVAL '30 days' GROUP BY 1 ORDER BY 2 DESC, 1) x),
    'total', (SELECT count(*) FROM filtered),
    'rows', coalesce((SELECT jsonb_agg(to_jsonb(f) - 'reel_code' - 'handle_key' ORDER BY (f.proof_status = 'pending') DESC NULLS LAST, (f.help_id IS NOT NULL) DESC, f.offered_at DESC, f.id)
      FROM (SELECT * FROM filtered ORDER BY (proof_status = 'pending') DESC NULLS LAST, (help_id IS NOT NULL) DESC, offered_at DESC, id
            LIMIT least(greatest(coalesce(p_limit, 50), 1), 200) OFFSET greatest(coalesce(p_offset, 0), 0)) f), '[]')
  ) INTO v_result;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_first_collab_people(p_search TEXT)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_q TEXT := nullif(lower(btrim(coalesce(p_search, ''), ' @')), '');
BEGIN
  IF NOT public.admin_has_permission('first_collab', 'manage') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object('rows', coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (
    SELECT p.id AS user_id, p.name, p.email, ip.username, coalesce(p.is_test_user, FALSE) AS is_test,
           EXISTS (SELECT 1 FROM public.first_collabs c WHERE c.user_id = p.id) AS has_collab,
           d.reach
    FROM public.profiles p LEFT JOIN public.influencer_profiles ip ON ip.user_id = p.id
    CROSS JOIN LATERAL public.push_reach(p.id) d
    WHERE p.role = 'influencer' AND v_q IS NOT NULL
      AND (strpos(lower(coalesce(p.name, '')), v_q) > 0 OR strpos(lower(coalesce(p.email, '')), v_q) > 0 OR strpos(lower(coalesce(ip.username, '')), v_q) > 0)
    ORDER BY (lower(ip.username) = v_q) DESC NULLS LAST, p.name LIMIT 8) x), '[]'));
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_first_collab_history(p_user UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.admin_has_permission('first_collab', 'view') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object('rows', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.at DESC) FROM (
    SELECT * FROM (
      SELECT kind, detail, created_at AS at, NULL::TIMESTAMPTZ AS opened_at, NULL::TIMESTAMPTZ AS returned_at, NULL::TEXT AS push FROM public.first_collab_events WHERE user_id = p_user
      UNION ALL SELECT 'sent', title, sent_at, opened_at, returned_at, push FROM public.nudge_log WHERE user_id = p_user) u
    ORDER BY at DESC LIMIT 200) x), '[]'));
END;
$$;
