-- ============================================================================
-- 243: Broadcast pictures, sending in groups, and lighter tracking
--
-- 1. A public bucket for broadcast pictures; only the server writes to it.
-- 2. A broadcast can go out in groups: test accounts first, then the most
--    recently active people, one group every few minutes. The rows already had
--    `not_before`, so a later group is simply not ready yet.
-- 3. Two audiences: test accounts, and creators with few works shown.
-- 4. Pausing while groups are still waiting, then resuming, spaces the rest out
--    again instead of sending every overdue group at once.
-- 5. Fewer writes: push results in one statement per batch, unchanged totals and
--    repeat "seen" marks are not rewritten.
-- 6. The database's own timer calls the sender. GitHub's "every 5 minutes" ran
--    3 to 7 hours apart, which would release several groups together.
-- 7. A daily reminder is not sent on a day a broadcast push was.
-- ============================================================================

-- ── 1. Pictures ────────────────────────────────────────────────────────────
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('broadcast-images', 'broadcast-images', TRUE, 1048576, ARRAY['image/jpeg'])
ON CONFLICT (id) DO UPDATE
  SET public = TRUE, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

-- ── 2. Groups ──────────────────────────────────────────────────────────────
ALTER TABLE public.broadcasts
  ADD COLUMN IF NOT EXISTS group_size    INT CHECK (group_size BETWEEN 1 AND 5000),
  ADD COLUMN IF NOT EXISTS group_minutes INT NOT NULL DEFAULT 30 CHECK (group_minutes BETWEEN 5 AND 1440);
COMMENT ON COLUMN public.broadcasts.group_size IS 'People per group. NULL sends to everyone at once.';
ALTER TABLE public.broadcast_deliveries ADD COLUMN IF NOT EXISTS wave INT NOT NULL DEFAULT 0;

-- When a group goes out. With quiet hours only 09:00 to 21:00 IST counts, so a
-- group that would land at night continues the next morning.
CREATE OR REPLACE FUNCTION public.broadcast_group_at(p_start TIMESTAMPTZ, p_group INT, p_minutes INT, p_quiet BOOLEAN)
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT CASE WHEN NOT p_quiet THEN p_start + make_interval(mins => p_group * p_minutes)
    ELSE (s.day + (s.total / 720)::INT + TIME '09:00' + make_interval(mins => (s.total % 720)::INT)) AT TIME ZONE 'Asia/Kolkata' END
  FROM (
    SELECT l.t::DATE AS day,
           least(greatest(floor(extract(epoch FROM l.t::TIME) / 60)::BIGINT - 540, 0), 720) + p_group::BIGINT * p_minutes AS total
    FROM (SELECT p_start AT TIME ZONE 'Asia/Kolkata' AS t) l
  ) s;
$$;

-- ── 3. Audiences ───────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.broadcast_audience_ids(p_segment JSONB)
RETURNS TABLE (user_id UUID)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seg   JSONB := coalesce(p_segment, '{}'::jsonb);
  v_key   TEXT;
  v_allowed TEXT[] := ARRAY['role', 'creator_verification', 'business_approval', 'tier',
                            'pro_expiring_within_days', 'active_within_days', 'dormant_for_days',
                            'signed_up_from', 'signed_up_to', 'cities', 'niches', 'industries',
                            'has_project', 'platforms', 'app_version_below', 'has_push_device', 'user_ids',
                            'test_users', 'works_below'];
  v_role  TEXT := coalesce(v_seg->>'role', 'both');
BEGIN
  IF jsonb_typeof(v_seg) <> 'object' THEN
    RAISE EXCEPTION 'segment must be an object';
  END IF;
  FOR v_key IN SELECT jsonb_object_keys(v_seg) LOOP
    IF NOT v_key = ANY (v_allowed) THEN
      RAISE EXCEPTION 'unknown segment key: %', v_key;
    END IF;
  END LOOP;
  IF v_role NOT IN ('influencer', 'business_owner', 'both') THEN
    RAISE EXCEPTION 'invalid role: %', v_role;
  END IF;
  IF v_seg ? 'user_ids' AND jsonb_array_length(v_seg->'user_ids') > 5000 THEN
    RAISE EXCEPTION 'user_ids is limited to 5000';
  END IF;

  RETURN QUERY
  SELECT p.id
  FROM public.profiles p
  LEFT JOIN public.influencer_profiles ip ON ip.user_id = p.id
  LEFT JOIN public.business_profiles  bp ON bp.user_id = p.id
  WHERE p.role::TEXT IN ('influencer', 'business_owner')          -- never admins
    AND (v_role = 'both' OR p.role::TEXT = v_role)
    AND (NOT v_seg ? 'creator_verification'
         OR (p.role = 'influencer' AND coalesce(p.verification_status, 'unverified')
               IN (SELECT jsonb_array_elements_text(v_seg->'creator_verification'))))
    AND (NOT v_seg ? 'business_approval'
         OR (p.role = 'business_owner' AND coalesce(bp.approval_status, 'pending_review')
               IN (SELECT jsonb_array_elements_text(v_seg->'business_approval'))))
    AND (NOT v_seg ? 'tier'
         OR public.current_tier(p.id)::TEXT IN (SELECT jsonb_array_elements_text(v_seg->'tier')))
    AND (NOT v_seg ? 'pro_expiring_within_days'
         OR EXISTS (SELECT 1 FROM public.subscriptions s
                    WHERE s.user_id = p.id AND s.tier = 'pro'
                      AND s.status IN ('active', 'authenticated')
                      AND s.current_period_end BETWEEN now() AND now() + make_interval(days => (v_seg->>'pro_expiring_within_days')::INT)))
    AND (NOT v_seg ? 'active_within_days'
         OR p.last_active_at > now() - make_interval(days => (v_seg->>'active_within_days')::INT))
    AND (NOT v_seg ? 'dormant_for_days'
         OR p.last_active_at IS NULL
         OR p.last_active_at < now() - make_interval(days => (v_seg->>'dormant_for_days')::INT))
    AND (NOT v_seg ? 'signed_up_from' OR p.created_at >= ((v_seg->>'signed_up_from')::DATE::timestamp AT TIME ZONE 'Asia/Kolkata'))
    AND (NOT v_seg ? 'signed_up_to'   OR p.created_at <  (((v_seg->>'signed_up_to')::DATE + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'))
    AND (NOT v_seg ? 'cities'
         OR lower(coalesce(ip.city, bp.city, p.location, '')) IN (SELECT lower(jsonb_array_elements_text(v_seg->'cities'))))
    AND (NOT v_seg ? 'niches'
         OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(ip.niche) = 'array' THEN ip.niche ELSE '[]'::jsonb END) n
                    WHERE lower(n) IN (SELECT lower(jsonb_array_elements_text(v_seg->'niches')))))
    AND (NOT v_seg ? 'industries'
         OR lower(coalesce(bp.industry, '')) IN (SELECT lower(jsonb_array_elements_text(v_seg->'industries'))))
    AND (NOT v_seg ? 'has_project'
         OR (v_seg->>'has_project')::BOOLEAN = EXISTS (
              SELECT 1 FROM public.campaign_projects cp
              WHERE cp.owner_user_id = p.id OR cp.counterparty_user_id = p.id))
    AND (NOT v_seg ? 'platforms'
         OR EXISTS (SELECT 1 FROM public.push_devices d
                    WHERE d.user_id = p.id AND d.disabled_at IS NULL
                      AND d.platform IN (SELECT jsonb_array_elements_text(v_seg->'platforms'))))
    AND (NOT v_seg ? 'app_version_below'
         OR EXISTS (SELECT 1 FROM public.push_devices d
                    WHERE d.user_id = p.id AND d.disabled_at IS NULL AND d.app_version IS NOT NULL
                      AND string_to_array(regexp_replace(d.app_version, '[^0-9.]', '', 'g'), '.')::INT[]
                          < string_to_array(regexp_replace(v_seg->>'app_version_below', '[^0-9.]', '', 'g'), '.')::INT[]))
    AND (NOT v_seg ? 'has_push_device'
         OR (v_seg->>'has_push_device')::BOOLEAN = EXISTS (
              SELECT 1 FROM public.push_devices d
              WHERE d.user_id = p.id AND d.disabled_at IS NULL AND d.permission = 'granted'))
    AND (NOT v_seg ? 'test_users'
         OR p.is_test_user = (v_seg->>'test_users')::BOOLEAN)
    AND (NOT v_seg ? 'works_below'
         OR (p.role = 'influencer'
             AND (SELECT count(*) FROM public.creator_portfolio_items w WHERE w.user_id = p.id)
                 < (v_seg->>'works_below')::INT))
    AND (NOT v_seg ? 'user_ids'
         OR p.id::TEXT IN (SELECT jsonb_array_elements_text(v_seg->'user_ids')));
END;
$$;

CREATE OR REPLACE FUNCTION public.enqueue_broadcast_run(
  p_broadcast_id  UUID,
  p_scheduled_for TIMESTAMPTZ DEFAULT now(),
  p_test_user     UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  b          public.broadcasts%ROWTYPE;
  v_run      UUID;
  v_cat      TEXT;
  v_quiet    BOOLEAN;
  v_resume   TIMESTAMPTZ;
  v_ist_hour INT := extract(hour FROM now() AT TIME ZONE 'Asia/Kolkata')::INT;
  v_capped   BOOLEAN;
  v_targeted INT;
  v_size     INT;
  v_start    TIMESTAMPTZ := now();
  v_one      BOOLEAN;
BEGIN
  SELECT * INTO b FROM public.broadcasts WHERE id = p_broadcast_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'broadcast not found';
  END IF;

  v_cat := public.broadcast_category(b.kind);
  -- One person picked by hand: it goes now, at any hour. The daily limit exists
  -- for mass sends, so it does not apply to them or to a test-accounts send.
  -- An opt-out still counts.
  v_one := coalesce(jsonb_array_length(b.audience->'user_ids') = 1, FALSE);
  v_capped := b.kind IN ('announcement', 'promo', 'tutorial') AND p_test_user IS NULL
              AND NOT v_one AND NOT coalesce((b.audience->>'test_users')::BOOLEAN, FALSE);

  -- Quiet hours 21:00–09:00 IST for non-service kinds.
  v_quiet := p_test_user IS NULL AND NOT v_one AND b.respect_quiet_hours
             AND b.kind IN ('announcement', 'promo', 'tutorial')
             AND (v_ist_hour >= 21 OR v_ist_hour < 9);
  v_resume := CASE WHEN v_ist_hour >= 21
                   THEN ((now() AT TIME ZONE 'Asia/Kolkata')::DATE + 1 + TIME '09:00') AT TIME ZONE 'Asia/Kolkata'
                   ELSE ((now() AT TIME ZONE 'Asia/Kolkata')::DATE + TIME '09:00') AT TIME ZONE 'Asia/Kolkata' END;

  INSERT INTO public.broadcast_runs (broadcast_id, scheduled_for, is_test)
  VALUES (p_broadcast_id, p_scheduled_for, p_test_user IS NOT NULL)
  ON CONFLICT (broadcast_id, scheduled_for) WHERE NOT is_test DO NOTHING
  RETURNING id INTO v_run;

  IF v_run IS NULL THEN
    RETURN jsonb_build_object('created', FALSE, 'reason', 'run_exists');
  END IF;

  -- Everybody gets a group number: test accounts first, then whoever used the
  -- app most recently. Group 0 goes now, each later one group_minutes after.
  v_size := CASE WHEN p_test_user IS NULL THEN b.group_size END;
  CREATE TEMP TABLE IF NOT EXISTS _bc_audience (user_id UUID PRIMARY KEY, wave INT NOT NULL DEFAULT 0, at TIMESTAMPTZ) ON COMMIT DROP;
  TRUNCATE _bc_audience;
  IF p_test_user IS NOT NULL THEN
    INSERT INTO _bc_audience (user_id) VALUES (p_test_user);
  ELSE
    INSERT INTO _bc_audience (user_id, wave)
    SELECT p.id, CASE WHEN v_size IS NULL THEN 0
                      ELSE (row_number() OVER (ORDER BY p.is_test_user DESC, p.last_active_at DESC NULLS LAST, p.id) - 1) / v_size END
    FROM public.profiles p
    WHERE p.id IN (SELECT a.user_id FROM public.broadcast_audience_ids(b.audience) a);
    UPDATE _bc_audience SET at = public.broadcast_group_at(v_start, wave, b.group_minutes,
                                   b.respect_quiet_hours AND b.kind IN ('announcement', 'promo', 'tutorial'))
     WHERE wave > 0;
  END IF;
  SELECT count(*) INTO v_targeted FROM _bc_audience;

  -- PUSH: one row per active, permitted device; a user with none is logged as skipped.
  IF 'push' = ANY (b.channels) THEN
    INSERT INTO public.broadcast_deliveries (run_id, broadcast_id, user_id, channel, device_id, expo_token,
                                             status, skip_reason, not_before, wave)
    SELECT v_run, b.id, a.user_id, 'push', d.id, d.expo_token,
           CASE
             WHEN d.id IS NULL THEN 'skipped'
             WHEN v_cat IS NOT NULL AND p_test_user IS NULL AND np.push = FALSE THEN 'skipped'
             WHEN v_capped AND (
               (SELECT count(*) FROM public.broadcast_deliveries x JOIN public.broadcasts xb ON xb.id = x.broadcast_id
                 WHERE x.user_id = a.user_id AND x.channel = 'push' AND x.status IN ('sent', 'delivered')
                   AND xb.kind IN ('announcement', 'promo', 'tutorial') AND x.sent_at > now() - INTERVAL '24 hours') >= 1
               OR
               (SELECT count(*) FROM public.broadcast_deliveries x JOIN public.broadcasts xb ON xb.id = x.broadcast_id
                 WHERE x.user_id = a.user_id AND x.channel = 'push' AND x.status IN ('sent', 'delivered')
                   AND xb.kind IN ('announcement', 'promo', 'tutorial') AND x.sent_at > now() - INTERVAL '7 days') >= 3
             ) THEN 'skipped'
             WHEN v_quiet OR a.wave > 0 THEN 'deferred'
             ELSE 'queued'
           END,
           CASE
             WHEN d.id IS NULL THEN 'no_device'
             WHEN v_cat IS NOT NULL AND p_test_user IS NULL AND np.push = FALSE THEN 'opted_out'
             WHEN v_capped AND (
               (SELECT count(*) FROM public.broadcast_deliveries x JOIN public.broadcasts xb ON xb.id = x.broadcast_id
                 WHERE x.user_id = a.user_id AND x.channel = 'push' AND x.status IN ('sent', 'delivered')
                   AND xb.kind IN ('announcement', 'promo', 'tutorial') AND x.sent_at > now() - INTERVAL '24 hours') >= 1
               OR
               (SELECT count(*) FROM public.broadcast_deliveries x JOIN public.broadcasts xb ON xb.id = x.broadcast_id
                 WHERE x.user_id = a.user_id AND x.channel = 'push' AND x.status IN ('sent', 'delivered')
                   AND xb.kind IN ('announcement', 'promo', 'tutorial') AND x.sent_at > now() - INTERVAL '7 days') >= 3
             ) THEN 'frequency_cap'
           END,
           CASE WHEN a.wave > 0 THEN a.at WHEN v_quiet THEN v_resume END,
           a.wave
    FROM _bc_audience a
    LEFT JOIN public.push_devices d
      ON d.user_id = a.user_id AND d.disabled_at IS NULL AND d.permission = 'granted'
    LEFT JOIN public.notification_preferences np
      ON np.user_id = a.user_id AND np.category = v_cat
    ON CONFLICT DO NOTHING;
  END IF;

  -- IN-APP: the first group is never held for quiet hours (it is inside the
  -- product); later groups arrive with their own push.
  IF 'in_app' = ANY (b.channels) THEN
    INSERT INTO public.broadcast_deliveries (run_id, broadcast_id, user_id, channel, status, not_before, wave)
    SELECT v_run, b.id, a.user_id, 'in_app', CASE WHEN a.wave > 0 THEN 'deferred' ELSE 'queued' END, a.at, a.wave FROM _bc_audience a
    ON CONFLICT DO NOTHING;
  END IF;

  -- EMAIL: marketing opt-outs are also re-checked by lib/email/policy at send.
  IF 'email' = ANY (b.channels) THEN
    INSERT INTO public.broadcast_deliveries (run_id, broadcast_id, user_id, channel, status, skip_reason, not_before, wave)
    SELECT v_run, b.id, a.user_id, 'email',
           CASE WHEN v_cat IS NOT NULL AND p_test_user IS NULL AND np.email = FALSE THEN 'skipped' WHEN a.wave > 0 THEN 'deferred' ELSE 'queued' END,
           CASE WHEN v_cat IS NOT NULL AND p_test_user IS NULL AND np.email = FALSE THEN 'opted_out' END,
           a.at, a.wave
    FROM _bc_audience a
    LEFT JOIN public.notification_preferences np ON np.user_id = a.user_id AND np.category = v_cat
    ON CONFLICT DO NOTHING;
  END IF;

  UPDATE public.broadcast_runs SET targeted = v_targeted WHERE id = v_run;
  IF p_test_user IS NULL THEN
    UPDATE public.broadcasts
       SET status = CASE WHEN frequency = 'once' THEN 'sending' ELSE status END,
           last_run_at = now()
     WHERE id = b.id;
  END IF;

  RETURN jsonb_build_object('created', TRUE, 'run_id', v_run, 'targeted', v_targeted,
                            'groups', (SELECT coalesce(max(wave), 0) + 1 FROM _bc_audience),
                            'deliveries', (SELECT count(*) FROM public.broadcast_deliveries WHERE run_id = v_run));
END;
$$;

-- ── 4. Resume ──────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.resume_broadcast(p_broadcast_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  b       public.broadcasts%ROWTYPE;
  v_first INT;
  v_status TEXT;
BEGIN
  SELECT * INTO b FROM public.broadcasts WHERE id = p_broadcast_id FOR UPDATE;
  IF NOT FOUND OR b.status <> 'paused' THEN
    RAISE EXCEPTION 'broadcast is not paused';
  END IF;
  SELECT min(d.wave) INTO v_first FROM public.broadcast_deliveries d
    WHERE d.broadcast_id = b.id AND d.status IN ('queued', 'deferred') AND d.wave > 0;
  IF v_first IS NOT NULL THEN
    UPDATE public.broadcast_deliveries d
       SET not_before = public.broadcast_group_at(now(), d.wave - v_first, b.group_minutes,
                          b.respect_quiet_hours AND b.kind IN ('announcement', 'promo', 'tutorial'))
     WHERE d.broadcast_id = b.id AND d.status = 'deferred' AND d.wave > 0;
  END IF;
  -- A one-off that already started goes back to 'sending': 'scheduled' would
  -- never be marked finished, because its run exists.
  v_status := CASE WHEN b.frequency = 'once' AND EXISTS (
                SELECT 1 FROM public.broadcast_runs r WHERE r.broadcast_id = b.id AND NOT r.is_test)
              THEN 'sending' ELSE 'scheduled' END;
  UPDATE public.broadcasts SET status = v_status WHERE id = b.id;
  RETURN v_status;
END;
$$;

-- ── 5. Fewer writes ────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.record_push_tickets(p_ids BIGINT[], p_tickets TEXT[])
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.broadcast_deliveries d
     SET status = 'sent', sent_at = now(), expo_ticket_id = t.ticket, error_code = NULL, error_message = NULL
    FROM unnest(p_ids, p_tickets) AS t(id, ticket)
   WHERE d.id = t.id;
$$;

CREATE OR REPLACE FUNCTION public.finalize_broadcast_runs()
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_n INT;
BEGIN
  UPDATE public.broadcast_runs r
     SET stats = x.stats,
         finished_at = CASE WHEN x.open_rows = 0 THEN COALESCE(r.finished_at, now()) ELSE NULL END
    FROM (
      SELECT d.run_id,
             count(*) FILTER (WHERE d.status IN ('queued', 'deferred', 'sending')) AS open_rows,
             jsonb_build_object(
               'total',     count(*),
               'queued',    count(*) FILTER (WHERE d.status IN ('queued', 'sending')),
               'deferred',  count(*) FILTER (WHERE d.status = 'deferred'),
               'skipped',   count(*) FILTER (WHERE d.status = 'skipped'),
               'sent',      count(*) FILTER (WHERE d.status IN ('sent', 'delivered')),
               'delivered', count(*) FILTER (WHERE d.status = 'delivered'),
               'errors',    count(*) FILTER (WHERE d.status = 'error'),
               'opened',    count(*) FILTER (WHERE d.opened_at IS NOT NULL),
               'push_sent', count(*) FILTER (WHERE d.channel = 'push' AND d.status IN ('sent', 'delivered')),
               'in_app',    count(*) FILTER (WHERE d.channel = 'in_app' AND d.status IN ('sent', 'delivered')),
               'email_sent',count(*) FILTER (WHERE d.channel = 'email' AND d.status IN ('sent', 'delivered'))
             ) AS stats
      FROM public.broadcast_deliveries d
      WHERE d.run_id IN (SELECT id FROM public.broadcast_runs
                         WHERE finished_at IS NULL OR finished_at > now() - INTERVAL '2 days')
      GROUP BY d.run_id
    ) x
   WHERE r.id = x.run_id
     -- Rewriting an unchanged row every few minutes is work for nothing.
     AND (r.stats IS DISTINCT FROM x.stats OR (x.open_rows = 0) <> (r.finished_at IS NOT NULL));
  GET DIAGNOSTICS v_n = ROW_COUNT;

  -- One-off broadcasts whose only real run has finished.
  UPDATE public.broadcasts b SET status = 'sent'
   WHERE b.status = 'sending' AND b.frequency = 'once'
     AND EXISTS (SELECT 1 FROM public.broadcast_runs r WHERE r.broadcast_id = b.id AND NOT r.is_test)
     AND NOT EXISTS (SELECT 1 FROM public.broadcast_runs r
                     WHERE r.broadcast_id = b.id AND NOT r.is_test AND r.finished_at IS NULL);

  -- Recurring broadcasts past their end date.
  UPDATE public.broadcasts b SET status = 'sent'
   WHERE b.status = 'scheduled' AND b.frequency <> 'once' AND b.ends_on IS NOT NULL
     AND b.ends_on < (now() AT TIME ZONE 'Asia/Kolkata')::DATE;

  RETURN v_n;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_announcement(p_broadcast_id UUID, p_action TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR p_action NOT IN ('seen', 'dismissed', 'clicked') THEN
    RETURN;
  END IF;
  -- Only for a broadcast actually delivered to the caller.
  IF NOT EXISTS (SELECT 1 FROM public.broadcast_deliveries
                 WHERE user_id = auth.uid() AND broadcast_id = p_broadcast_id AND channel = 'in_app') THEN
    RETURN;
  END IF;
  INSERT INTO public.announcement_views AS v (user_id, broadcast_id, seen_at, dismissed_at, clicked_at)
  VALUES (auth.uid(), p_broadcast_id,
          now(),
          CASE WHEN p_action IN ('dismissed', 'clicked') THEN now() END,
          CASE WHEN p_action = 'clicked' THEN now() END)
  ON CONFLICT (user_id, broadcast_id) DO UPDATE SET
    seen_at      = COALESCE(v.seen_at, now()),
    dismissed_at = COALESCE(v.dismissed_at, EXCLUDED.dismissed_at),
    clicked_at   = COALESCE(v.clicked_at, EXCLUDED.clicked_at)
  -- "Seen" arrives on every app start while a card is open: only the first one writes.
  WHERE v.seen_at IS NULL
     OR (v.dismissed_at IS NULL AND EXCLUDED.dismissed_at IS NOT NULL)
     OR (v.clicked_at IS NULL AND EXCLUDED.clicked_at IS NOT NULL);

  IF p_action = 'clicked' THEN
    UPDATE public.broadcast_deliveries SET opened_at = COALESCE(opened_at, now())
     WHERE user_id = auth.uid() AND broadcast_id = p_broadcast_id AND channel = 'in_app';
  END IF;
END;
$$;

-- What the detail page shows about groups, counted here rather than in Node.
CREATE OR REPLACE FUNCTION public.broadcast_group_progress(p_broadcast_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(jsonb_agg(to_jsonb(g) ORDER BY g.started_at DESC, g.wave), '[]'::jsonb) FROM (
    SELECT r.started_at, d.wave, count(DISTINCT d.user_id) AS people, min(d.not_before) AS goes_at,
           count(*) FILTER (WHERE d.status IN ('queued', 'deferred', 'sending')) AS waiting,
           count(DISTINCT d.user_id) FILTER (WHERE d.status IN ('sent', 'delivered')) AS reached,
           count(DISTINCT d.user_id) FILTER (WHERE d.opened_at IS NOT NULL) AS opened
    FROM public.broadcast_deliveries d
    JOIN public.broadcast_runs r ON r.id = d.run_id AND NOT r.is_test
    WHERE d.broadcast_id = p_broadcast_id
      AND r.id = (SELECT id FROM public.broadcast_runs WHERE broadcast_id = p_broadcast_id AND NOT is_test ORDER BY started_at DESC LIMIT 1)
    GROUP BY r.started_at, d.wave ORDER BY d.wave LIMIT 200
  ) g;
$$;

-- ── 6. The timer ───────────────────────────────────────────────────────────
-- Calls the server only when something is ready, so an idle day costs nothing.
CREATE OR REPLACE FUNCTION public.broadcast_tick()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE s public.nudge_settings%ROWTYPE;
BEGIN
  SELECT * INTO s FROM public.nudge_settings;
  IF s.base_url IS NULL THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.due_broadcasts())
     AND NOT EXISTS (
       SELECT 1 FROM public.broadcast_deliveries d JOIN public.broadcasts b ON b.id = d.broadcast_id
        WHERE b.status NOT IN ('paused', 'cancelled')
          AND (d.status = 'queued' OR (d.status = 'deferred' AND d.not_before <= now())
               OR (d.status = 'sending' AND d.claimed_at < now() - INTERVAL '10 minutes' AND d.attempts < 5)))
     AND NOT EXISTS (
       SELECT 1 FROM public.broadcast_deliveries d
        WHERE d.status = 'sent' AND d.channel = 'push' AND d.expo_ticket_id IS NOT NULL AND d.expo_ticket_id <> 'dry-run'
          AND d.sent_at BETWEEN now() - INTERVAL '3 hours' AND now() - INTERVAL '15 minutes')
     -- Everything has gone out, so only the closing totals are left.
     AND NOT EXISTS (
       SELECT 1 FROM public.broadcasts b WHERE b.status = 'sending' AND NOT EXISTS (
         SELECT 1 FROM public.broadcast_deliveries d
          WHERE d.broadcast_id = b.id AND d.status IN ('queued', 'deferred', 'sending')))
  THEN RETURN; END IF;
  PERFORM net.http_post(
    url := s.base_url || '/api/cron/broadcasts', body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || s.token),
    timeout_milliseconds := 60000);
END;
$$;
SELECT cron.schedule('influnet-broadcasts', '*/5 * * * *', 'SELECT public.broadcast_tick()');

-- ── 7. One push a day in total ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.nudge_claim(p_limit INT DEFAULT 200, p_user UUID DEFAULT NULL)
RETURNS TABLE (id BIGINT, user_id UUID, reason TEXT, variant SMALLINT, detail JSONB)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  WITH clock AS (
    SELECT (now() AT TIME ZONE 'Asia/Kolkata')::DATE AS today, extract(hour FROM now() AT TIME ZONE 'Asia/Kolkata')::INT AS hour,
           public.level_up_enabled() AS stars_on
  ),
  people AS (
    SELECT p.id, p.role = 'influencer' AS creator, k.today, k.stars_on,
           coalesce(p.last_active_at, p.created_at) > now() - INTERVAL '3 hours' AS just_here,
           (SELECT max(l.day) FROM public.nudge_log l WHERE l.user_id = p.id AND l.reason LIKE 'collab%') AS collab_day,
           -- Seven reminders in a row that brought nobody back: ease off.
           (SELECT count(*) = 7 AND bool_and(l.opened_at IS NULL AND l.returned_at IS NULL)
              FROM (SELECT opened_at, returned_at FROM public.nudge_log WHERE nudge_log.user_id = p.id AND NOT news ORDER BY sent_at DESC LIMIT 7) l) AS ignoring,
           (SELECT max(l.day) FROM public.nudge_log l WHERE l.user_id = p.id AND NOT l.news) AS last_day
    FROM public.nudge_settings n CROSS JOIN clock k
    JOIN public.profiles p ON p.role IN ('influencer', 'business_owner')
    WHERE p.nudges_opt_out = FALSE
      AND CASE WHEN p_user IS NOT NULL THEN p.id = p_user ELSE
            (n.mode = 'everyone' OR (n.mode = 'test' AND p.is_test_user))
            AND k.hour >= n.from_hour AND k.hour < n.until_hour
            AND k.hour >= least(greatest(coalesce(public.nudge_usual_hour(p.id), n.usual_hour), n.from_hour), n.until_hour - 1)
            AND p.created_at < now() - INTERVAL '20 hours'
            AND coalesce(p.last_active_at, p.created_at) > now() - INTERVAL '60 days'
            AND NOT EXISTS (SELECT 1 FROM public.nudge_log l WHERE l.user_id = p.id AND l.day = k.today)
            -- One push a day in total: a broadcast today is today's push.
            AND NOT EXISTS (SELECT 1 FROM public.broadcast_deliveries bd
                             WHERE bd.user_id = p.id AND bd.channel = 'push' AND bd.status IN ('sent', 'delivered')
                               AND bd.sent_at >= k.today::TIMESTAMP AT TIME ZONE 'Asia/Kolkata')
          END
  ),
  -- Everything there is to say to each person. tier 1 beats 2 beats 3.
  options AS (
    SELECT p.id, 1 AS tier, 1 AS rank, 'request' AS reason,
           jsonb_build_object('count', count(*), 'id', (array_agg(r.id ORDER BY r.created_at DESC))[1],
             'brand', (array_agg(coalesce(nullif(btrim(b.company_name), ''), bp.name) ORDER BY r.created_at DESC))[1]) AS detail
    FROM people p JOIN public.collab_requests r ON r.to_user_id = p.id AND r.status = 'pending' AND r.created_at < now() - INTERVAL '3 hours'
    JOIN public.profiles bp ON bp.id = r.from_user_id LEFT JOIN public.business_profiles b ON b.user_id = r.from_user_id
    WHERE p.creator GROUP BY p.id
    UNION ALL
    SELECT p.id, 1, 2, 'collab_' || CASE
             WHEN c.status = 'planned' AND p.today = c.post_on - 1 THEN 'tomorrow'
             WHEN c.status = 'planned' AND p.today = c.post_on THEN 'today'
             WHEN c.status = 'planned' THEN 'late'
             WHEN c.status = 'counting' AND now() >= c.count_until THEN 'final' ELSE c.status END,
           jsonb_build_object('goal', c.goal_views, 'followers', c.followers, 'idea', c.idea, 'views', c.views,
             'days_left', greatest(0, c.count_until::DATE - p.today))
    FROM people p JOIN public.first_collabs c ON c.user_id = p.id
    WHERE public.first_collab_gap(c, p.today) IS NOT NULL
      AND (p_user IS NOT NULL OR p.collab_day IS NULL OR p.today - p.collab_day >= public.first_collab_gap(c, p.today))
      AND (SELECT mode FROM public.first_collab_settings) <> 'off'
    UNION ALL
    SELECT p.id, 2, 1, 'turn', jsonb_build_object('count', count(*), 'id', (array_agg(cp.id ORDER BY cp.updated_at DESC))[1],
             'title', (array_agg(cp.title ORDER BY cp.updated_at DESC))[1])
    FROM people p JOIN public.campaign_projects cp ON p.id IN (cp.owner_user_id, cp.counterparty_user_id)
     AND cp.status = 'active' AND cp.manually_deleted_at IS NULL AND cp.deleted_at IS NULL
     AND cp.stage_progress -> cp.current_stage ->> (CASE WHEN cp.owner_user_id = p.id THEN 'owner_signoff_at' ELSE 'creator_signoff_at' END) IS NULL
     AND cp.updated_at < now() - INTERVAL '12 hours'
    GROUP BY p.id
    UNION ALL
    SELECT p.id, 2, 2, 'unread', jsonb_build_object('count', count(*))
    FROM people p JOIN public.notifications m ON m.user_id = p.id AND m.type = 'message' AND m.read_at IS NULL
     AND m.created_at BETWEEN now() - INTERVAL '14 days' AND now() - INTERVAL '3 hours'
    GROUP BY p.id
    UNION ALL
    SELECT p.id, 2, 3, 'applicants', jsonb_build_object('count', count(*), 'title', (array_agg(c.title ORDER BY a.created_at DESC))[1])
    FROM people p JOIN public.campaigns c ON c.business_user_id = p.id AND c.status = 'live'
    JOIN public.campaign_applications a ON a.campaign_id = c.id AND a.resolved_at IS NULL AND a.created_at > now() - INTERVAL '14 days'
    WHERE NOT p.creator GROUP BY p.id
    UNION ALL
    SELECT p.id, 3, 1, CASE WHEN s.days >= 2 THEN 'streak' ELSE 'star' END,
           jsonb_build_object('days', s.days, 'stars', (SELECT coalesce(sum(points), 0) FROM public.creator_stars x WHERE x.user_id = p.id AND x.revoked_at IS NULL))
    FROM people p CROSS JOIN LATERAL (SELECT public.creator_open_streak(p.id) AS days) s
    WHERE p.creator AND p.stars_on
      AND NOT EXISTS (SELECT 1 FROM public.creator_stars x WHERE x.user_id = p.id AND x.dedupe_key = 'open:' || p.today)
    UNION ALL
    SELECT p.id, 3, 2, 'viewed', jsonb_build_object('count', count(*))
    FROM people p JOIN public.creator_profile_views v ON v.creator_id = p.id AND v.last_viewed_at > now() - INTERVAL '3 days'
    WHERE p.creator GROUP BY p.id
    UNION ALL
    SELECT p.id, 3, 3, 'campaigns', jsonb_build_object('count', o.n)
    FROM people p CROSS JOIN LATERAL (
      SELECT count(*) AS n FROM public.campaigns c WHERE c.status = 'live' AND coalesce(c.applications_close_at, now()) >= now()
        AND NOT EXISTS (SELECT 1 FROM public.campaign_applications a WHERE a.campaign_id = c.id AND a.creator_user_id = p.id)) o
    WHERE p.creator AND o.n > 0
    UNION ALL
    SELECT p.id, 3, 4, 'verify', jsonb_build_object('stars', p.stars_on)
    FROM people p JOIN public.influencer_profiles ip ON ip.user_id = p.id
    WHERE p.creator AND NOT coalesce((SELECT st.proven FROM public.first_collab_standing(p.id) st), FALSE)
    UNION ALL
    SELECT p.id, 3, 5, 'portfolio', jsonb_build_object('count', w.n, 'stars', p.stars_on)
    FROM people p CROSS JOIN LATERAL (SELECT count(*) AS n FROM public.creator_portfolio_items i WHERE i.user_id = p.id) w
    WHERE p.creator AND w.n < 5
  ),
  scored AS (
    SELECT o.*, h.week, h.recent, h.ever,
           row_number() OVER (PARTITION BY o.id ORDER BY o.tier, CASE WHEN o.tier = 3 THEN h.week ELSE 0 END, o.rank) AS n
    FROM options o JOIN people p ON p.id = o.id
    CROSS JOIN LATERAL (
      SELECT count(*) FILTER (WHERE l.day > p.today - 7) AS week, count(*) FILTER (WHERE l.day > p.today - 3) AS recent, count(*) AS ever
      FROM public.nudge_log l WHERE l.user_id = o.id AND l.reason = o.reason) h
    WHERE p_user IS NOT NULL OR (
      -- Someone waiting is worth saying twice in three days, not every day.
      (o.reason LIKE 'collab%' OR o.tier = 3 OR h.recent < 2)
      AND (o.tier < 3 OR NOT p.just_here)
      AND (o.reason LIKE 'collab%' OR o.reason = 'request' OR NOT coalesce(p.ignoring, FALSE) OR p.today - p.last_day >= 3))
  ),
  ins AS (
    INSERT INTO public.nudge_log AS l (user_id, reason, variant, news)
    SELECT s.id, s.reason, (s.ever % 100)::SMALLINT, p_user IS NOT NULL FROM scored s WHERE s.n = 1 LIMIT p_limit
    ON CONFLICT DO NOTHING
    RETURNING l.id, l.user_id, l.reason, l.variant
  )
  SELECT ins.id, ins.user_id, ins.reason, ins.variant, s.detail
  FROM ins JOIN scored s ON s.id = ins.user_id AND s.n = 1;
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'broadcast_group_at(timestamptz, integer, integer, boolean)', 'broadcast_audience_ids(jsonb)',
    'enqueue_broadcast_run(uuid, timestamptz, uuid)', 'resume_broadcast(uuid)', 'record_push_tickets(bigint[], text[])',
    'finalize_broadcast_runs()', 'broadcast_group_progress(uuid)', 'broadcast_tick()', 'nudge_claim(integer, uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;
