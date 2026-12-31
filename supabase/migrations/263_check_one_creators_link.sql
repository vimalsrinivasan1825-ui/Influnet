-- 263: look one creator up and check their link, also while the checks are off.
--
-- The console could only name a creator by typing their username, and "Check now"
-- refused whenever the switch was off. The switch is about checking and telling
-- everybody by itself; an admin looking at one creator is neither.
--
-- With the switch off an answer is only written down: instagram_link_acts() is 'none',
-- so no pop-up, no notification and no verification ends.

-- As in 258, except for the switch.
CREATE OR REPLACE FUNCTION public.instagram_link_record(
  p_user UUID, p_source TEXT, p_caller TEXT, p_provider TEXT, p_result TEXT, p_reason TEXT,
  p_instagram_id TEXT DEFAULT NULL, p_run BIGINT DEFAULT NULL, p_cost_usd NUMERIC DEFAULT 0)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s public.instagram_link_settings%ROWTYPE;
  c RECORD;
  r public.instagram_link_status%ROWTYPE;
  v_counted BOOLEAN;
  v_pause BOOLEAN := FALSE;
  v_acts TEXT := public.instagram_link_acts(p_user);
BEGIN
  SELECT * INTO s FROM public.instagram_link_settings;
  -- With the checks off, only a look an admin asked for is written down. Nobody is told.
  IF s.mode = 'off' AND p_caller <> 'admin' THEN RETURN NULL; END IF;
  SELECT * INTO c FROM public.instagram_link_claims(p_user) LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;

  INSERT INTO public.instagram_link_status (user_id, handle, verified_at, next_check_at)
  VALUES (p_user, c.handle, c.verified_at, public.instagram_link_next(c.verified_at))
  ON CONFLICT (user_id) DO NOTHING;
  SELECT * INTO r FROM public.instagram_link_status WHERE user_id = p_user FOR UPDATE;

  -- Another name, or proved again: what we knew is about the old proof.
  IF r.handle <> c.handle OR c.verified_at > r.verified_at THEN
    UPDATE public.instagram_link_status SET handle = c.handle, verified_at = c.verified_at, instagram_id = NULL,
      state = 'new', ok_username = NULL, missing_since = NULL, missing_count = 0, last_missing_at = NULL,
      unknown_count = 0, next_check_at = public.instagram_link_next(c.verified_at),
      reminded_at = NULL, pause_on = NULL, told = NULL
     WHERE user_id = p_user
     RETURNING * INTO r;
  END IF;

  INSERT INTO public.instagram_link_checks (user_id, source, caller, provider, result, reason, cost_usd, run_id)
  VALUES (p_user, p_source, p_caller, p_provider, p_result, p_reason, coalesce(p_cost_usd, 0), p_run);

  r.last_checked_at := now();
  r.last_result := p_result;
  r.last_reason := p_reason;

  IF p_result = 'present' OR p_result = 'old_link' THEN
    IF r.first_missing_confirmed_at IS NOT NULL AND r.state IN ('missing', 'would_pause') THEN r.came_back_at := now(); END IF;
    r.state := CASE WHEN p_result = 'present' THEN 'ok' ELSE 'old_link' END;
    IF p_result = 'present' THEN
      r.last_ok_at := now();
      r.ok_username := (SELECT username FROM public.influencer_profiles WHERE user_id = p_user);
    END IF;
    r.instagram_id := coalesce(p_instagram_id, r.instagram_id);
    r.missing_count := 0; r.missing_since := NULL; r.last_missing_at := NULL; r.unknown_count := 0;
    r.next_check_at := public.instagram_link_next(r.verified_at);
    -- Back where it was: nothing more to say, and what was paused comes back.
    -- An old link still counts as the old proof, but it does not undo a pause.
    r.reminded_at := NULL; r.pause_on := NULL;
    IF p_result = 'present' OR r.paused_at IS NULL THEN r.told := NULL; END IF;

  ELSIF p_result = 'missing' THEN
    r.unknown_count := 0;
    r.instagram_id := coalesce(p_instagram_id, r.instagram_id);
    -- Two looks minutes apart are one look.
    v_counted := r.last_missing_at IS NULL OR r.last_missing_at <= now() - INTERVAL '20 hours';
    IF v_counted THEN
      r.missing_count := r.missing_count + 1;
      r.last_missing_at := now();
      r.missing_since := coalesce(r.missing_since, now());
      r.state := CASE
        WHEN r.missing_count >= 3 AND r.missing_since <= now() - INTERVAL '7 days' THEN 'would_pause'
        WHEN r.missing_count >= 2 THEN 'missing'
        ELSE 'missing_once' END;
      IF r.missing_count >= 2 THEN r.first_missing_confirmed_at := coalesce(r.first_missing_confirmed_at, now()); END IF;
    END IF;
    r.next_check_at := CASE
      WHEN r.state = 'would_pause' THEN now() + make_interval(days => s.rotation_days)
      WHEN r.missing_count >= 2 THEN greatest(r.missing_since + INTERVAL '7 days', r.last_missing_at + INTERVAL '24 hours')
      ELSE r.last_missing_at + INTERVAL '24 hours' END;
    -- Told on the look that settled it, so nobody is told about an old answer.
    IF v_acts <> 'none' AND r.missing_count >= 2 AND r.paused_at IS NULL THEN
      IF r.reminded_at IS NULL THEN
        r.reminded_at := now();
        r.pause_on := greatest(now() + make_interval(days => s.grace_days), s.pause_from);
      END IF;
      v_pause := v_acts = 'pause' AND r.state = 'would_pause' AND r.pause_on <= now();
      -- Looked at again on the day it matters: a pause always follows a fresh, clear answer.
      IF NOT v_pause AND r.pause_on > now() THEN r.next_check_at := least(greatest(r.pause_on, r.last_missing_at + INTERVAL '20 hours'), now() + make_interval(days => s.rotation_days)); END IF;
    END IF;

  ELSIF p_source = 'batch' THEN
    -- "Can't tell" changes no state. It only decides when to pay for another look.
    r.unknown_count := r.unknown_count + 1;
    r.next_check_at := now() + CASE
      WHEN r.unknown_count >= 3 THEN make_interval(days => s.rotation_days)
      WHEN p_reason = 'provider_error' THEN INTERVAL '1 day'
      WHEN p_reason = 'not_found' THEN INTERVAL '3 days'
      ELSE INTERVAL '7 days' END;
  END IF;

  IF p_source = 'batch' THEN r.claimed_run := NULL; r.claimed_until := NULL; END IF;

  UPDATE public.instagram_link_status SET
    instagram_id = r.instagram_id, state = r.state, ok_username = r.ok_username, last_ok_at = r.last_ok_at,
    last_checked_at = r.last_checked_at, last_result = r.last_result, last_reason = r.last_reason,
    missing_since = r.missing_since, missing_count = r.missing_count, last_missing_at = r.last_missing_at,
    first_missing_confirmed_at = r.first_missing_confirmed_at, came_back_at = r.came_back_at,
    unknown_count = r.unknown_count, next_check_at = r.next_check_at,
    claimed_run = r.claimed_run, claimed_until = r.claimed_until,
    reminded_at = r.reminded_at, pause_on = r.pause_on, told = r.told
   WHERE user_id = p_user;
  IF v_pause THEN PERFORM public.instagram_link_pause(p_user);
  ELSIF p_result = 'present' AND r.paused_at IS NOT NULL THEN PERFORM public.instagram_link_restore(p_user); END IF;
  RETURN r.state;
END;
$$;

-- What we expect to find for one creator, whatever the switch says. NULL when they have
-- no verified Instagram. As instagram_link_expect (253) apart from the switch.
CREATE OR REPLACE FUNCTION public.instagram_link_look(p_user UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'handle', c.handle, 'instagram_id', st.instagram_id, 'username', ip.username,
    'previous', jsonb_build_array(c.proof_username, st.ok_username))
  FROM public.instagram_link_claims(p_user) c
  JOIN public.influencer_profiles ip ON ip.user_id = c.user_id
  LEFT JOIN public.instagram_link_status st
    ON st.user_id = c.user_id AND st.handle = c.handle AND st.verified_at >= c.verified_at;
$$;

-- Creators for the console. With nothing typed: those with a verified Instagram, the
-- ones who need something first. With something typed: any creator whose name, Influnet
-- username or Instagram contains it, so "not verified" can be said instead of "not found".
CREATE OR REPLACE FUNCTION public.instagram_link_people(p_q TEXT DEFAULT NULL, p_gone BOOLEAN DEFAULT FALSE, p_limit INT DEFAULT 50)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH q AS (
    SELECT nullif(replace(replace(replace(lower(btrim(coalesce(p_q, ''), ' @')), '\', '\\'), '%', '\%'), '_', '\_'), '') AS text
  ), found AS (
    SELECT ip.user_id, ip.username, p.name, coalesce(p.is_test_user, FALSE) AS is_test,
           coalesce(c.handle, ltrim(ip.instagram_handle, '@')) AS instagram_handle, c.verified_at,
           coalesce(st.state, 'new') AS state, st.last_checked_at, st.last_result, st.last_reason, st.last_ok_at,
           st.missing_since, st.reminded_at, st.pause_on, st.paused_at,
           lower(ip.username) = btrim(lower(coalesce(p_q, '')), ' @') AS exact,
           (st.paused_at IS NOT NULL OR coalesce(st.state, 'new') IN ('missing_once', 'missing', 'would_pause', 'old_link')) AS gone
    FROM public.influencer_profiles ip
    JOIN public.profiles p ON p.id = ip.user_id AND p.role = 'influencer'
    CROSS JOIN q
    LEFT JOIN public.instagram_link_claims() c ON c.user_id = ip.user_id
    -- A row about an earlier proof says nothing about this one.
    LEFT JOIN public.instagram_link_status st ON st.user_id = c.user_id AND st.handle = c.handle AND st.verified_at >= c.verified_at
    WHERE ip.username IS NOT NULL
      AND CASE WHEN q.text IS NULL THEN c.user_id IS NOT NULL
               ELSE lower(ip.username) LIKE '%' || q.text || '%' OR lower(p.name) LIKE '%' || q.text || '%'
                 OR lower(ip.instagram_handle) LIKE '%' || q.text || '%' END
  ), shown AS (
    SELECT * FROM found WHERE gone OR NOT p_gone
    ORDER BY exact DESC, gone DESC, last_checked_at DESC NULLS LAST, verified_at DESC NULLS LAST, username
    LIMIT least(greatest(p_limit, 1), 100)
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM found WHERE gone OR NOT p_gone),
    'gone', (SELECT count(*) FROM found WHERE gone),
    'people', (SELECT coalesce(jsonb_agg(to_jsonb(s) - 'exact' || jsonb_build_object(
      'paid_project', EXISTS (
        SELECT 1 FROM public.campaign_projects cp
         WHERE (cp.counterparty_user_id = s.user_id OR cp.owner_user_id = s.user_id) AND cp.status = 'active'
           AND EXISTS (SELECT 1 FROM public.project_payments pp WHERE pp.project_id = cp.id AND pp.status = 'paid')))
      ORDER BY s.exact DESC, s.gone DESC, s.last_checked_at DESC NULLS LAST, s.verified_at DESC NULLS LAST, s.username), '[]'::jsonb) FROM shown s));
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'instagram_link_record(uuid, text, text, text, text, text, text, bigint, numeric)',
    'instagram_link_look(uuid)', 'instagram_link_people(text, boolean, integer)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END;
$$;
