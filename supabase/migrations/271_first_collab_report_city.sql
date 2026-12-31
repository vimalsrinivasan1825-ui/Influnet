-- 270's report read influencer_profiles.location, a column that does not exist
-- (the city is influencer_profiles.city, or profiles.location), so every call to
-- it failed. The same function again, with only that line changed.

CREATE OR REPLACE FUNCTION public.admin_first_collab_report(
  p_search TEXT DEFAULT NULL,
  -- a status, an interest, a team member's id, or:
  -- needs | mine | unassigned | call_back | help | proof | unreachable
  p_filter   TEXT DEFAULT NULL,
  p_limit    INT DEFAULT 50,
  p_offset   INT DEFAULT 0,
  p_language TEXT DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_q TEXT := nullif(lower(btrim(coalesce(p_search, ''))), ''); v_today DATE := (now() AT TIME ZONE 'Asia/Kolkata')::DATE; v_result JSONB;
BEGIN
  IF NOT public.admin_has_permission('first_collab', 'view') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  WITH people AS (
    SELECT c.*, p.name, p.email, ip.username, coalesce(p.is_test_user, FALSE) AS is_test, p.last_active_at,
           p.phone, coalesce(nullif(btrim(ip.city), ''), p.location) AS location, ip.instagram_handle,
           CASE WHEN jsonb_typeof(ip.languages) = 'array' THEN ip.languages ELSE '[]'::jsonb END AS languages,
           fu.language, fu.assigned_to, fu.assigned_at, fu.done_at, owner.name AS assigned_name,
           k.channel AS contact_channel, k.result AS contact_result, k.note AS contact_note, k.at AS contact_at, k.by_name AS contact_by,
           cb.call_back_on,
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
    LEFT JOIN public.first_collab_followups fu ON fu.user_id = c.user_id
    LEFT JOIN public.profiles owner ON owner.id = fu.assigned_to
    LEFT JOIN LATERAL (SELECT * FROM public.first_collab_contact_log(c.user_id) l WHERE l.channel <> 'note' ORDER BY l.at DESC LIMIT 1) k ON TRUE
    LEFT JOIN LATERAL (SELECT min(a.follow_up_on) AS call_back_on FROM public.admin_calls a
        WHERE a.user_id = c.user_id AND a.purpose = 'first_collab' AND a.follow_up_on IS NOT NULL AND NOT a.follow_up_done) cb ON TRUE
    CROSS JOIN LATERAL public.push_reach(c.user_id) d
    CROSS JOIN LATERAL (
      SELECT count(*) FILTER (WHERE x.kind = 'open') AS opens, count(*) FILTER (WHERE x.kind = 'question') AS questions,
             count(*) FILTER (WHERE x.kind = 'later') AS laters, max(x.created_at) AS last_at,
             (array_agg(x.detail ORDER BY x.created_at DESC) FILTER (WHERE x.kind = 'later' AND x.detail IS NOT NULL))[1] AS last_reason
      FROM public.first_collab_events x WHERE x.user_id = c.user_id) e
  ), base AS (
    -- Someone has to write or call: they asked, a call back is due, or no
    -- notification reaches them and nobody has tried yet.
    SELECT x.*, (x.help_id IS NOT NULL OR coalesce(x.call_back_on <= v_today, FALSE)
                 OR (x.reach <> 'on' AND x.contact_at IS NULL AND x.status NOT IN ('won', 'missed'))) AS needs_us
    FROM people x
  ), filtered AS (
    SELECT * FROM base
    WHERE (p_filter IS NULL OR status = p_filter OR interest = p_filter
           OR (p_filter = 'unreachable' AND reach <> 'on')
           OR (p_filter = 'needs' AND needs_us)
           OR (p_filter = 'mine' AND assigned_to = auth.uid() AND done_at IS NULL)
           OR (p_filter = 'unassigned' AND needs_us AND (assigned_to IS NULL OR done_at IS NOT NULL))
           OR (p_filter = 'call_back' AND call_back_on <= v_today)
           OR (assigned_to::TEXT = p_filter AND done_at IS NULL)
           OR (p_filter = 'help' AND help_id IS NOT NULL) OR (p_filter = 'proof' AND proof_status = 'pending'))
      AND (p_language IS NULL OR language = p_language OR (language IS NULL AND languages ? p_language))
      AND (v_q IS NULL OR user_id::TEXT = v_q OR lower(coalesce(name, '')) LIKE '%' || v_q || '%' OR lower(coalesce(email, '')) LIKE '%' || v_q || '%'
           OR lower(coalesce(username, '')) LIKE '%' || v_q || '%')
  ), counted AS (SELECT * FROM base WHERE NOT is_test)
  SELECT jsonb_build_object(
    'settings', (SELECT to_jsonb(s) - 'id' - 'updated_by' FROM public.first_collab_settings s),
    'nudges', (SELECT jsonb_build_object('mode', n.mode, 'last_run_at', n.last_run_at, 'last_result', n.last_result, 'timer_ready', n.base_url IS NOT NULL) FROM public.nudge_settings n),
    'funnel', (SELECT jsonb_build_object('offered', count(*), 'opened', count(*) FILTER (WHERE seen_at IS NOT NULL),
        'accepted', count(*) FILTER (WHERE accepted_at IS NOT NULL), 'planned', count(*) FILTER (WHERE idea IS NOT NULL),
        'posted', count(*) FILTER (WHERE posted_at IS NOT NULL), 'won', count(*) FILTER (WHERE status = 'won')) FROM counted),
    'waiting', (SELECT jsonb_build_object('help', count(*) FILTER (WHERE help_id IS NOT NULL), 'proof', count(*) FILTER (WHERE proof_status = 'pending'),
        'reward', count(*) FILTER (WHERE reward_manual), 'needs', count(*) FILTER (WHERE needs_us),
        'unassigned', count(*) FILTER (WHERE needs_us AND (assigned_to IS NULL OR done_at IS NOT NULL)),
        'mine', count(*) FILTER (WHERE assigned_to = auth.uid() AND done_at IS NULL),
        'call_back', count(*) FILTER (WHERE call_back_on <= v_today),
        'unreachable', count(*) FILTER (WHERE reach <> 'on')) FROM base),
    'team', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name,
        'open', (SELECT count(*) FROM base b WHERE b.assigned_to = t.id AND b.done_at IS NULL),
        'done', (SELECT count(*) FROM base b WHERE b.assigned_to = t.id AND b.done_at IS NOT NULL)) ORDER BY t.name), '[]') FROM public.first_collab_team() t),
    'languages', (SELECT coalesce(jsonb_agg(l ORDER BY n DESC, l), '[]') FROM (SELECT l, count(*) AS n FROM base b
        CROSS JOIN LATERAL (SELECT b.language AS l WHERE b.language IS NOT NULL
          UNION ALL SELECT jsonb_array_elements_text(b.languages) WHERE b.language IS NULL) z GROUP BY l) y),
    'interest', (SELECT coalesce(jsonb_object_agg(interest, n), '{}') FROM (SELECT interest, count(*) AS n FROM counted GROUP BY 1) x),
    'questions', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM (SELECT ev.detail AS key, count(*) AS n FROM public.first_collab_events ev JOIN counted b ON b.user_id = ev.user_id
        WHERE ev.kind = 'question' GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 8) x),
    'reasons', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM (SELECT coalesce(ev.detail, 'none') AS key, count(*) AS n FROM public.first_collab_events ev JOIN counted b ON b.user_id = ev.user_id
        WHERE ev.kind = 'later' GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 8) x),
    'sends', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM (SELECT reason, count(*) AS sent, count(opened_at) AS opened, count(coalesce(opened_at, returned_at)) AS returned
        FROM public.nudge_log WHERE sent_at > now() - INTERVAL '30 days' GROUP BY 1 ORDER BY 2 DESC, 1) x),
    'total', (SELECT count(*) FROM filtered),
    'rows', coalesce((SELECT jsonb_agg(to_jsonb(f) - 'reel_code' - 'handle_key' ORDER BY (f.proof_status = 'pending') DESC NULLS LAST, (f.help_id IS NOT NULL) DESC, f.needs_us DESC, f.offered_at DESC, f.id)
      FROM (SELECT * FROM filtered ORDER BY (proof_status = 'pending') DESC NULLS LAST, (help_id IS NOT NULL) DESC, needs_us DESC, offered_at DESC, id
            LIMIT least(greatest(coalesce(p_limit, 50), 1), 200) OFFSET greatest(coalesce(p_offset, 0), 0)) f), '[]')
  ) INTO v_result;
  RETURN v_result;
END;
$$;
