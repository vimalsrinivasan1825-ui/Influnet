-- 253: does a verified creator still have their Influnet link on Instagram?
--
-- REPORT ONLY. Nothing here changes what a creator can see or do. Every write goes to
-- the instagram_link_* tables. Claims, badges, locks and projects are only ever read,
-- and there is no trigger on any existing table. `mode` accepts 'off' and 'report'
-- only, and starts off. Reminders and pausing need their own migration.
--
-- Old rows are cleared by instagram_link_purge(), registered with the nightly clean-up of 251.

-- ── 1. Tables (server only) ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.instagram_link_settings (
  id              BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  mode            TEXT NOT NULL DEFAULT 'off' CHECK (mode IN ('off', 'report')),
  -- Free checks run in 'report'. Paid batches also need this.
  paid_on         BOOLEAN NOT NULL DEFAULT FALSE,
  daily_cap_usd   NUMERIC(8,4) NOT NULL DEFAULT 0.10 CHECK (daily_cap_usd BETWEEN 0 AND 5),
  price_usd       NUMERIC(8,5) NOT NULL DEFAULT 0.0026 CHECK (price_usd > 0),
  reserve_pct     INT NOT NULL DEFAULT 20 CHECK (reserve_pct BETWEEN 0 AND 100),
  early_days      INT[] NOT NULL DEFAULT '{1,3,7,14}',
  rotation_days   INT NOT NULL DEFAULT 30 CHECK (rotation_days BETWEEN 7 AND 365),
  batch_size      INT NOT NULL DEFAULT 50 CHECK (batch_size BETWEEN 1 AND 100),
  -- A batch that looked like a provider fault stops paid checks until someone resumes them.
  halted_at       TIMESTAMPTZ,
  halted_reason   TEXT,
  last_skip_at    TIMESTAMPTZ,
  last_skip_reason TEXT,
  credit_left_usd NUMERIC(10,4),
  credit_kept_usd NUMERIC(10,4),
  credit_at       TIMESTAMPTZ,
  updated_by      UUID,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO public.instagram_link_settings (id) VALUES (TRUE) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.instagram_link_status (
  user_id        UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  handle         TEXT NOT NULL,
  instagram_id   TEXT,
  -- What the answers so far add up to. 'would_pause' is for the report: nothing is paused.
  state          TEXT NOT NULL DEFAULT 'new'
                   CHECK (state IN ('new', 'ok', 'old_link', 'missing_once', 'missing', 'would_pause')),
  verified_at    TIMESTAMPTZ NOT NULL,
  ok_username    TEXT,
  last_ok_at     TIMESTAMPTZ,
  last_checked_at TIMESTAMPTZ,
  last_result    TEXT,
  last_reason    TEXT,
  missing_since  TIMESTAMPTZ,
  missing_count  INT NOT NULL DEFAULT 0,
  last_missing_at TIMESTAMPTZ,
  -- Kept after they put it back: how many removed it, and how many returned it.
  first_missing_confirmed_at TIMESTAMPTZ,
  came_back_at   TIMESTAMPTZ,
  unknown_count  INT NOT NULL DEFAULT 0,
  next_check_at  TIMESTAMPTZ NOT NULL,
  claimed_run    BIGINT,
  claimed_until  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS instagram_link_status_due_idx ON public.instagram_link_status (next_check_at);

-- One row per answer. No bio and no links are kept.
CREATE TABLE IF NOT EXISTS public.instagram_link_checks (
  id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id   UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  source    TEXT NOT NULL CHECK (source IN ('free', 'batch')),
  caller    TEXT NOT NULL,
  provider  TEXT NOT NULL,
  result    TEXT NOT NULL CHECK (result IN ('present', 'missing', 'old_link', 'unknown')),
  reason    TEXT NOT NULL,
  cost_usd  NUMERIC(10,5) NOT NULL DEFAULT 0,
  run_id    BIGINT
);
CREATE INDEX IF NOT EXISTS instagram_link_checks_at_idx ON public.instagram_link_checks (at);
CREATE INDEX IF NOT EXISTS instagram_link_checks_user_idx ON public.instagram_link_checks (user_id, at DESC);

CREATE TABLE IF NOT EXISTS public.instagram_link_runs (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  status       TEXT NOT NULL DEFAULT 'reserved'
                 CHECK (status IN ('reserved', 'running', 'done', 'failed', 'released')),
  apify_run_id TEXT,
  dataset_id   TEXT,
  members      JSONB NOT NULL,
  reserved_usd NUMERIC(10,5) NOT NULL,
  actual_usd   NUMERIC(10,5),
  finished_at  TIMESTAMPTZ,
  note         TEXT
);
CREATE INDEX IF NOT EXISTS instagram_link_runs_open_idx ON public.instagram_link_runs (created_at)
  WHERE status IN ('reserved', 'running');

-- Paid reads per India day: the ones people caused ('app') and ours ('recheck').
CREATE TABLE IF NOT EXISTS public.instagram_lookup_spend (
  day      DATE NOT NULL,
  purpose  TEXT NOT NULL CHECK (purpose IN ('app', 'recheck')),
  lookups  INT NOT NULL DEFAULT 0,
  est_usd  NUMERIC(12,5) NOT NULL DEFAULT 0,
  PRIMARY KEY (day, purpose)
);

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['instagram_link_settings', 'instagram_link_status', 'instagram_link_checks',
                           'instagram_link_runs', 'instagram_lookup_spend'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

-- ── 2. Who is checked, and when next ──────────────────────────────────────
-- The verified Instagram name a creator is using now, if any.
CREATE OR REPLACE FUNCTION public.instagram_link_claims(p_user UUID DEFAULT NULL)
RETURNS TABLE (user_id UUID, handle TEXT, verified_at TIMESTAMPTZ, proof_username TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.user_id, public.social_handle_key(c.handle), coalesce(c.verified_at, c.updated_at), c.proof ->> 'username'
  FROM public.social_account_claims c
  JOIN public.profiles p ON p.id = c.user_id AND p.role = 'influencer'
  JOIN public.influencer_profiles ip ON ip.user_id = c.user_id
   AND public.social_handle_key(ip.instagram_handle) = public.social_handle_key(c.handle)
  WHERE c.platform = 'instagram' AND c.status = 'verified' AND (p_user IS NULL OR c.user_id = p_user);
$$;

-- After a clear good answer: the early days first, then once a rotation, a little uneven.
CREATE OR REPLACE FUNCTION public.instagram_link_next(p_verified_at TIMESTAMPTZ)
RETURNS TIMESTAMPTZ LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(
    (SELECT min(p_verified_at + make_interval(days => d))
       FROM unnest(s.early_days) d WHERE p_verified_at + make_interval(days => d) > now() + INTERVAL '12 hours'),
    now() + make_interval(days => s.rotation_days) * (0.9 + random() * 0.2))
  FROM public.instagram_link_settings s;
$$;

-- Add rows for newly verified creators and drop rows whose proof is gone. A new one is
-- checked on the early days; everyone else is spread over one rotation.
CREATE OR REPLACE FUNCTION public.instagram_link_fill(p_respread BOOLEAN DEFAULT FALSE)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_days INT;
BEGIN
  SELECT rotation_days INTO v_days FROM public.instagram_link_settings;
  DELETE FROM public.instagram_link_status s
   WHERE NOT EXISTS (SELECT 1 FROM public.instagram_link_claims(s.user_id) c WHERE c.handle = s.handle);
  INSERT INTO public.instagram_link_status (user_id, handle, verified_at, next_check_at)
  SELECT c.user_id, c.handle, c.verified_at,
         CASE WHEN c.verified_at > now() - INTERVAL '14 days' THEN public.instagram_link_next(c.verified_at)
              ELSE now() + make_interval(days => v_days) * random() END
  FROM public.instagram_link_claims() c
  ON CONFLICT (user_id) DO NOTHING;
  -- Switching on after a long time off must not make everyone due at once.
  IF p_respread THEN
    UPDATE public.instagram_link_status SET next_check_at = now() + make_interval(days => v_days) * random()
     WHERE next_check_at < now();
  END IF;
END;
$$;

-- What to look for on this creator's profile. NULL means: check nothing, write nothing.
CREATE OR REPLACE FUNCTION public.instagram_link_expect(p_user UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'handle', c.handle,
    -- Forgotten when they prove it again: it may be a new account under the old name.
    'instagram_id', st.instagram_id,
    'username', ip.username,
    'previous', jsonb_build_array(c.proof_username, st.ok_username))
  FROM public.instagram_link_settings s
  CROSS JOIN public.instagram_link_claims(p_user) c
  JOIN public.influencer_profiles ip ON ip.user_id = c.user_id
  LEFT JOIN public.instagram_link_status st
    ON st.user_id = c.user_id AND st.handle = c.handle AND st.verified_at >= c.verified_at
  WHERE s.mode <> 'off';
$$;

-- The only place an answer changes a row.
CREATE OR REPLACE FUNCTION public.instagram_link_record(
  p_user UUID, p_source TEXT, p_caller TEXT, p_provider TEXT, p_result TEXT, p_reason TEXT,
  p_instagram_id TEXT DEFAULT NULL, p_run BIGINT DEFAULT NULL, p_cost_usd NUMERIC DEFAULT 0)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s public.instagram_link_settings%ROWTYPE;
  c RECORD;
  r public.instagram_link_status%ROWTYPE;
  v_counted BOOLEAN;
BEGIN
  SELECT * INTO s FROM public.instagram_link_settings;
  IF s.mode = 'off' THEN RETURN NULL; END IF;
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
      unknown_count = 0, next_check_at = public.instagram_link_next(c.verified_at)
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
    claimed_run = r.claimed_run, claimed_until = r.claimed_until
   WHERE user_id = p_user;
  RETURN r.state;
END;
$$;

-- ── 3. Money ──────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.instagram_link_today()
RETURNS DATE LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT (now() AT TIME ZONE 'Asia/Kolkata')::DATE;
$$;

-- A paid read somebody caused (signup, refresh, reel). Not counted while off.
CREATE OR REPLACE FUNCTION public.instagram_link_count(p_lookups INT DEFAULT 1)
RETURNS VOID LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.instagram_lookup_spend AS x (day, purpose, lookups, est_usd)
  SELECT public.instagram_link_today(), 'app', p_lookups, p_lookups * s.price_usd
  FROM public.instagram_link_settings s WHERE s.mode <> 'off' AND p_lookups > 0
  ON CONFLICT (day, purpose) DO UPDATE SET lookups = x.lookups + excluded.lookups, est_usd = x.est_usd + excluded.est_usd;
$$;

-- Who is due, with the money for them set aside in the same statement. The lock on
-- the settings row means two servers cannot both pass the cap. NULL when there is
-- nothing to do; `skip` when the answer is "not today".
CREATE OR REPLACE FUNCTION public.instagram_link_claim(p_limit INT DEFAULT 50)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s public.instagram_link_settings%ROWTYPE;
  v_spent NUMERIC;
  v_room INT;
  v_run BIGINT;
  v_members JSONB;
  v_count INT;
BEGIN
  SELECT * INTO s FROM public.instagram_link_settings FOR UPDATE;
  IF s.mode <> 'report' OR NOT s.paid_on OR s.halted_at IS NOT NULL THEN RETURN NULL; END IF;
  -- One batch at a time.
  IF EXISTS (SELECT 1 FROM public.instagram_link_runs WHERE status IN ('reserved', 'running')) THEN RETURN NULL; END IF;

  PERFORM public.instagram_link_fill();
  SELECT coalesce(sum(est_usd), 0) INTO v_spent FROM public.instagram_lookup_spend
   WHERE day = public.instagram_link_today() AND purpose = 'recheck';
  v_room := floor(greatest(s.daily_cap_usd - v_spent, 0) / s.price_usd);
  IF least(p_limit, s.batch_size, v_room) < 1 THEN RETURN jsonb_build_object('skip', 'daily_cap'); END IF;

  SELECT coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb), count(*) INTO v_members, v_count FROM (
    SELECT st.user_id, st.handle
    FROM public.instagram_link_status st
    JOIN public.profiles p ON p.id = st.user_id AND NOT coalesce(p.is_test_user, FALSE)
    WHERE st.next_check_at <= now() AND (st.claimed_until IS NULL OR st.claimed_until < now())
    ORDER BY st.next_check_at
    LIMIT least(p_limit, s.batch_size, v_room)
  ) d;
  IF v_count = 0 THEN RETURN NULL; END IF;

  INSERT INTO public.instagram_link_runs (members, reserved_usd) VALUES (v_members, v_count * s.price_usd)
  RETURNING id INTO v_run;
  UPDATE public.instagram_link_status SET claimed_run = v_run, claimed_until = now() + INTERVAL '2 hours'
   WHERE user_id IN (SELECT (m ->> 'user_id')::UUID FROM jsonb_array_elements(v_members) m);
  INSERT INTO public.instagram_lookup_spend AS x (day, purpose, lookups, est_usd)
  VALUES (public.instagram_link_today(), 'recheck', v_count, v_count * s.price_usd)
  ON CONFLICT (day, purpose) DO UPDATE SET lookups = x.lookups + excluded.lookups, est_usd = x.est_usd + excluded.est_usd;

  RETURN jsonb_build_object('run_id', v_run, 'members', v_members, 'reserved_usd', v_count * s.price_usd, 'price_usd', s.price_usd);
END;
$$;

-- Close a batch once. 'released' means it never started: the money goes back.
CREATE OR REPLACE FUNCTION public.instagram_link_finish(p_run BIGINT, p_status TEXT, p_actual_usd NUMERIC DEFAULT NULL, p_note TEXT DEFAULT NULL)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.instagram_link_runs%ROWTYPE; v_actual NUMERIC;
BEGIN
  SELECT * INTO r FROM public.instagram_link_runs WHERE id = p_run AND status IN ('reserved', 'running') FOR UPDATE;
  IF NOT FOUND THEN RETURN FALSE; END IF;
  -- Not told what it cost: assume all of it.
  v_actual := CASE WHEN p_status = 'released' THEN 0 ELSE coalesce(p_actual_usd, r.reserved_usd) END;
  UPDATE public.instagram_link_runs SET status = p_status, actual_usd = v_actual, finished_at = now(), note = p_note WHERE id = p_run;
  UPDATE public.instagram_lookup_spend SET
    est_usd = greatest(est_usd - r.reserved_usd + v_actual, 0),
    lookups = CASE WHEN p_status = 'released' THEN greatest(lookups - jsonb_array_length(r.members), 0) ELSE lookups END
   WHERE day = (r.created_at AT TIME ZONE 'Asia/Kolkata')::DATE AND purpose = 'recheck';
  -- Anyone still held was not answered; they stay due.
  UPDATE public.instagram_link_status SET claimed_run = NULL, claimed_until = NULL WHERE claimed_run = p_run;
  RETURN TRUE;
END;
$$;

-- ── 4. Settings ───────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.instagram_link_set(
  p_by UUID, p_mode TEXT DEFAULT NULL, p_paid_on BOOLEAN DEFAULT NULL, p_daily_cap_usd NUMERIC DEFAULT NULL,
  p_resume BOOLEAN DEFAULT FALSE)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_was TEXT;
BEGIN
  SELECT mode INTO v_was FROM public.instagram_link_settings FOR UPDATE;
  UPDATE public.instagram_link_settings SET
    mode = coalesce(p_mode, mode),
    paid_on = coalesce(p_paid_on, paid_on),
    daily_cap_usd = coalesce(p_daily_cap_usd, daily_cap_usd),
    halted_at = CASE WHEN p_resume THEN NULL ELSE halted_at END,
    halted_reason = CASE WHEN p_resume THEN NULL ELSE halted_reason END,
    updated_by = p_by, updated_at = now();
  IF v_was = 'off' AND p_mode = 'report' THEN PERFORM public.instagram_link_fill(TRUE); END IF;
END;
$$;

-- ── 5. The timer ──────────────────────────────────────────────────────────
-- Calls the server only when there is a batch to collect or one to start.
CREATE OR REPLACE FUNCTION public.instagram_link_tick()
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.instagram_link_settings%ROWTYPE; n public.nudge_settings%ROWTYPE;
BEGIN
  SELECT * INTO s FROM public.instagram_link_settings;
  -- A batch already started is still collected after switching off: it is paid for.
  IF NOT EXISTS (SELECT 1 FROM public.instagram_link_runs WHERE status IN ('reserved', 'running')) THEN
    IF s.mode = 'off' THEN RETURN; END IF;
    PERFORM public.instagram_link_fill();
    IF NOT s.paid_on OR s.halted_at IS NOT NULL THEN RETURN; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.instagram_link_status
                    WHERE next_check_at <= now() AND (claimed_until IS NULL OR claimed_until < now())) THEN RETURN; END IF;
  END IF;
  SELECT * INTO n FROM public.nudge_settings;
  IF n.base_url IS NULL THEN RETURN; END IF;
  PERFORM net.http_post(
    url := n.base_url || '/api/cron/instagram-links', body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || n.token),
    timeout_milliseconds := 60000);
END;
$$;
SELECT cron.schedule('influnet-instagram-links', '*/15 * * * *', 'SELECT public.instagram_link_tick()');

-- ── 6. Old rows ───────────────────────────────────────────────────────────
-- The nightly clean-up (migration 251) calls this: TRUE counts, FALSE deletes.
CREATE OR REPLACE FUNCTION public.instagram_link_purge(p_count_only BOOLEAN DEFAULT TRUE)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_checks INT; v_runs INT; v_spend INT;
BEGIN
  -- NULL counts: only a clear FALSE deletes.
  IF p_count_only IS FALSE THEN
    DELETE FROM public.instagram_link_checks WHERE at < now() - INTERVAL '180 days';
    GET DIAGNOSTICS v_checks = ROW_COUNT;
    DELETE FROM public.instagram_link_runs
     WHERE created_at < now() - INTERVAL '180 days' AND status NOT IN ('reserved', 'running');
    GET DIAGNOSTICS v_runs = ROW_COUNT;
    DELETE FROM public.instagram_lookup_spend WHERE day < public.instagram_link_today() - 400;
    GET DIAGNOSTICS v_spend = ROW_COUNT;
  ELSE
    SELECT count(*) INTO v_checks FROM public.instagram_link_checks WHERE at < now() - INTERVAL '180 days';
    SELECT count(*) INTO v_runs FROM public.instagram_link_runs
     WHERE created_at < now() - INTERVAL '180 days' AND status NOT IN ('reserved', 'running');
    SELECT count(*) INTO v_spend FROM public.instagram_lookup_spend WHERE day < public.instagram_link_today() - 400;
  END IF;
  RETURN jsonb_build_object('checks', v_checks, 'runs', v_runs, 'spend_days', v_spend);
END;
$$;
DO $$
BEGIN
  IF to_regclass('public.cleanup_steps') IS NOT NULL THEN
    INSERT INTO public.cleanup_steps (step, function_name) VALUES ('instagram_link', 'instagram_link_purge')
    ON CONFLICT DO NOTHING;
  END IF;
END $$;

-- ── 7. The console report (Approvals → Link checks) ───────────────────────
CREATE OR REPLACE FUNCTION public.admin_instagram_link_report(p_from DATE, p_to DATE)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v JSONB;
BEGIN
  IF NOT public.admin_has_permission('approvals', 'view') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  WITH st AS (
    SELECT s.* FROM public.instagram_link_status s
    JOIN public.profiles p ON p.id = s.user_id AND NOT coalesce(p.is_test_user, FALSE)
  ), ch AS (
    SELECT c.* FROM public.instagram_link_checks c
    JOIN public.profiles p ON p.id = c.user_id AND NOT coalesce(p.is_test_user, FALSE)
    WHERE (c.at AT TIME ZONE 'Asia/Kolkata')::DATE BETWEEN p_from AND p_to
  )
  SELECT jsonb_build_object(
    'settings', (SELECT to_jsonb(s) - 'id' - 'updated_by' FROM public.instagram_link_settings s),
    'creators', (SELECT jsonb_build_object(
        'tracked', count(*), 'checked', count(last_checked_at),
        'new', count(*) FILTER (WHERE state = 'new'), 'ok', count(*) FILTER (WHERE state = 'ok'),
        'old_link', count(*) FILTER (WHERE state = 'old_link'), 'missing_once', count(*) FILTER (WHERE state = 'missing_once'),
        'missing', count(*) FILTER (WHERE state = 'missing'), 'would_pause', count(*) FILTER (WHERE state = 'would_pause'),
        'ever_missing', count(first_missing_confirmed_at), 'came_back', count(came_back_at),
        'cannot_tell', count(*) FILTER (WHERE last_result = 'unknown'),
        'due_now', count(*) FILTER (WHERE next_check_at <= now())) FROM st),
    'answers', (SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.n DESC), '[]'::jsonb) FROM (
        SELECT source, result, reason, count(*) AS n FROM ch GROUP BY source, result, reason) a),
    'money', (SELECT jsonb_build_object(
        'recheck_today', coalesce(sum(est_usd) FILTER (WHERE purpose = 'recheck' AND day = public.instagram_link_today()), 0),
        'recheck_month', coalesce(sum(est_usd) FILTER (WHERE purpose = 'recheck' AND day >= date_trunc('month', public.instagram_link_today())::DATE), 0),
        'app_7_days', coalesce(sum(est_usd) FILTER (WHERE purpose = 'app' AND day >= public.instagram_link_today() - 7 AND day < public.instagram_link_today()), 0),
        'counting_since', min(day) FILTER (WHERE purpose = 'app'))
      FROM public.instagram_lookup_spend),
    'last_run', (SELECT to_jsonb(r) - 'members' - 'apify_run_id' - 'dataset_id' || jsonb_build_object('size', jsonb_array_length(r.members))
                 FROM public.instagram_link_runs r ORDER BY r.created_at DESC, r.id DESC LIMIT 1),
    'people', (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.missing_since NULLS LAST), '[]'::jsonb) FROM (
        SELECT st.user_id, ip.username, st.handle AS instagram_handle, st.state, st.missing_since, st.missing_count,
               st.last_checked_at, st.last_reason,
               EXISTS (SELECT 1 FROM public.campaign_projects cp
                        WHERE (cp.counterparty_user_id = st.user_id OR cp.owner_user_id = st.user_id) AND cp.status = 'active'
                          AND EXISTS (SELECT 1 FROM public.project_payments pp WHERE pp.project_id = cp.id AND pp.status = 'paid')) AS paid_project
        FROM st JOIN public.influencer_profiles ip ON ip.user_id = st.user_id
        WHERE st.state IN ('missing_once', 'missing', 'would_pause', 'old_link')
        ORDER BY st.missing_since NULLS LAST LIMIT 100) x)
  ) INTO v;
  RETURN v;
END;
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'instagram_link_claims(uuid)', 'instagram_link_next(timestamptz)', 'instagram_link_fill(boolean)',
    'instagram_link_expect(uuid)', 'instagram_link_record(uuid, text, text, text, text, text, text, bigint, numeric)',
    'instagram_link_today()', 'instagram_link_count(integer)', 'instagram_link_claim(integer)',
    'instagram_link_finish(bigint, text, numeric, text)', 'instagram_link_set(uuid, text, boolean, numeric, boolean)',
    'instagram_link_tick()', 'instagram_link_purge(boolean)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_instagram_link_report(DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_instagram_link_report(DATE, DATE) TO authenticated, service_role;

-- The first fill: everyone already verified, spread over one rotation.
SELECT public.instagram_link_fill();
