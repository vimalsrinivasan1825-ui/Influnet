-- 251: scheduled jobs: what each one is, whether it is on, and what every run did.
--
-- Two daily jobs turned out never to have run: the scheduler showed them green
-- while they skipped for a missing address. From now on the database's own timer
-- starts the daily work, and every run leaves a row.
--
-- CONTRACT, read by the alerting check. Change it only with that in mind.
--   job_health() returns one row per job (service role only):
--     job         TEXT         cleanup | digest | reminders | broadcasts | engage | email_outbox
--     name        TEXT         name for people
--     state       TEXT         ok | off | waiting | late | failing | blocked
--                              (late, failing and blocked are worth an alert)
--     last_ok_at  TIMESTAMPTZ  last good run; for email_outbox, last good sign of
--                              life; NULL if never
--     reason      TEXT         one plain sentence, never a name or a contact
--     mode        TEXT         off | dry_run | on; NULL for jobs switched elsewhere
--   job_runs is the record behind it: one row per real run, with job,
--   finished_at and status (ok | partial | failed | blocked). A timer beat with
--   nothing to do writes no row.
--
-- CLEAN-UP PLUG-INS. A later migration adds its own with
--     INSERT INTO public.cleanup_steps (step, function_name) VALUES ('x', 'purge_x');
--   where public.purge_x(p_count_only BOOLEAN) RETURNS JSONB counts (TRUE) or
--   deletes (FALSE). run_cleanup() calls it after its own steps.
--
-- Everything ships OFF. Broadcasts, the daily engine and waiting email keep the
-- switches they already have; this only watches them.

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- ── 1. The jobs and their runs ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.scheduled_jobs (
  job             TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  -- NULL for a job switched somewhere else.
  mode            TEXT CHECK (mode IN ('off', 'dry_run', 'on')),
  -- More people due than this means send to nobody. At this size it is a mistake.
  max_people      INT CHECK (max_people BETWEEN 0 AND 100000),
  sort            SMALLINT NOT NULL DEFAULT 0,
  mode_changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_tick_at    TIMESTAMPTZ,
  last_ok_at      TIMESTAMPTZ,
  detail          JSONB NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT scheduled_jobs_switch CHECK ((job IN ('cleanup', 'digest', 'reminders')) = (mode IS NOT NULL))
);

INSERT INTO public.scheduled_jobs (job, name, mode, max_people, sort) VALUES
  ('cleanup',      'Clean-up of old rows',                     'off', NULL, 10),
  ('digest',       'Daily summary email',                      'off', 25,   20),
  ('reminders',    'Pro renewal and verify-later reminders',   'off', 25,   30),
  ('broadcasts',   'Broadcast sender',                         NULL,  NULL, 40),
  ('engage',       'Daily reminders and first collab offers',  NULL,  NULL, 50),
  ('email_outbox', 'Waiting activity email',                   NULL,  NULL, 60)
ON CONFLICT (job) DO NOTHING;

CREATE OR REPLACE FUNCTION public.scheduled_jobs_mode_stamp()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.mode IS DISTINCT FROM OLD.mode THEN NEW.mode_changed_at := now(); END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS scheduled_jobs_mode_stamp ON public.scheduled_jobs;
CREATE TRIGGER scheduled_jobs_mode_stamp BEFORE UPDATE OF mode ON public.scheduled_jobs
  FOR EACH ROW EXECUTE FUNCTION public.scheduled_jobs_mode_stamp();

-- Counts only. Never a name, an email or a phone number.
CREATE TABLE IF NOT EXISTS public.job_runs (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job         TEXT NOT NULL REFERENCES public.scheduled_jobs(job) ON DELETE CASCADE,
  day         DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Kolkata')::DATE),
  -- 'timer' is the database; 'secret' is anything holding CRON_SECRET.
  source      TEXT NOT NULL CHECK (source IN ('timer', 'secret')),
  mode        TEXT,
  status      TEXT NOT NULL CHECK (status IN ('requested', 'running', 'ok', 'partial', 'failed', 'blocked')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at  TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  counts      JSONB,
  error       TEXT CHECK (char_length(error) <= 300)
);
CREATE INDEX IF NOT EXISTS job_runs_job_idx ON public.job_runs (job, created_at DESC);
CREATE INDEX IF NOT EXISTS job_runs_created_idx ON public.job_runs (created_at);
-- One good real run of a daily job per India day.
CREATE UNIQUE INDEX IF NOT EXISTS job_runs_one_good_a_day ON public.job_runs (job, day)
  WHERE status = 'ok' AND mode = 'on';

CREATE TABLE IF NOT EXISTS public.cleanup_steps (
  step          TEXT PRIMARY KEY,
  function_name TEXT NOT NULL
);

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['scheduled_jobs', 'job_runs', 'cleanup_steps'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated, service_role', t);
  END LOOP;
END $$;
GRANT SELECT, UPDATE ON public.scheduled_jobs TO service_role;
GRANT SELECT ON public.job_runs TO service_role;
-- Read only: what is registered here is run with the database's own rights.
GRANT SELECT ON public.cleanup_steps TO service_role;

-- ── 2. Recording a run ─────────────────────────────────────────────────────
-- Starts a run, or takes one the timer asked for. NULL = do nothing: already
-- done today, or another copy has it. 'off' comes back without a row.
CREATE OR REPLACE FUNCTION public.job_run_start(p_job TEXT, p_run BIGINT DEFAULT NULL, p_source TEXT DEFAULT 'secret')
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  j      public.scheduled_jobs%ROWTYPE;
  v_id   BIGINT;
  v_day  DATE := (now() AT TIME ZONE 'Asia/Kolkata')::DATE;
BEGIN
  -- The lock makes two callers take turns.
  SELECT * INTO j FROM public.scheduled_jobs WHERE job = p_job FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  -- Switched off, or already done: a row the timer asked for is not needed, and
  -- left behind it would read as a server that never answered.
  IF j.mode = 'off' THEN
    DELETE FROM public.job_runs WHERE id = p_run AND job = p_job AND status = 'requested';
    RETURN jsonb_build_object('id', NULL, 'mode', 'off', 'max_people', j.max_people);
  END IF;
  IF j.mode IS NOT NULL AND EXISTS (
       SELECT 1 FROM public.job_runs r WHERE r.job = p_job AND r.day = v_day AND r.mode = j.mode AND r.status = 'ok') THEN
    DELETE FROM public.job_runs WHERE id = p_run AND job = p_job AND status = 'requested';
    RETURN NULL;
  END IF;

  IF p_run IS NOT NULL THEN
    UPDATE public.job_runs SET status = 'running', started_at = now(), mode = j.mode
     WHERE id = p_run AND job = p_job AND status = 'requested'
     RETURNING id INTO v_id;
  ELSE
    IF j.mode IS NOT NULL AND EXISTS (
         SELECT 1 FROM public.job_runs r WHERE r.job = p_job AND r.status IN ('requested', 'running')
            AND r.created_at > now() - INTERVAL '10 minutes') THEN
      RETURN NULL;
    END IF;
    INSERT INTO public.job_runs (job, source, mode, status, started_at)
    VALUES (p_job, CASE WHEN p_source = 'timer' THEN 'timer' ELSE 'secret' END, j.mode, 'running', now())
    RETURNING id INTO v_id;
  END IF;
  IF v_id IS NULL THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('id', v_id, 'mode', j.mode, 'max_people', j.max_people);
END;
$$;

CREATE OR REPLACE FUNCTION public.job_run_finish(p_run BIGINT, p_status TEXT, p_counts JSONB DEFAULT NULL, p_error TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_job TEXT;
BEGIN
  IF p_status NOT IN ('ok', 'partial', 'failed', 'blocked') THEN
    RAISE EXCEPTION 'invalid run status: %', p_status;
  END IF;
  BEGIN
    UPDATE public.job_runs
       SET status = p_status, finished_at = now(), counts = p_counts, error = left(p_error, 300)
     WHERE id = p_run AND status IN ('requested', 'running')
     RETURNING job INTO v_job;
  EXCEPTION WHEN unique_violation THEN
    UPDATE public.job_runs
       SET status = 'partial', finished_at = now(), counts = p_counts, error = 'Another run had already finished today'
     WHERE id = p_run;
    RETURN;
  END;
  IF v_job IS NOT NULL AND p_status = 'ok' THEN
    UPDATE public.scheduled_jobs SET last_ok_at = now() WHERE job = v_job;
  END IF;
END;
$$;

-- A sign of life from a job that has no runs of its own.
CREATE OR REPLACE FUNCTION public.job_beat(p_job TEXT, p_ok BOOLEAN, p_detail JSONB DEFAULT NULL)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.scheduled_jobs
     SET last_tick_at = now(),
         last_ok_at = CASE WHEN p_ok THEN now() ELSE last_ok_at END,
         detail = coalesce(p_detail, detail)
   WHERE job = p_job;
$$;

-- A missing setting is written down once a day per reason. It never raises:
-- an error would undo the record along with everything else.
CREATE OR REPLACE FUNCTION public.job_note_blocked(p_job TEXT, p_mode TEXT, p_reason TEXT)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.job_runs (job, source, mode, status, finished_at, error)
  SELECT p_job, 'timer', p_mode, 'blocked', now(), p_reason
   WHERE NOT EXISTS (
     SELECT 1 FROM public.job_runs r
      WHERE r.job = p_job AND r.status = 'blocked' AND r.error = p_reason
        AND r.day = (now() AT TIME ZONE 'Asia/Kolkata')::DATE AND r.mode IS NOT DISTINCT FROM p_mode);
$$;

-- ── 3. Clean-up ────────────────────────────────────────────────────────────
-- Counts by default. Deleting has to be asked for, because it cannot be undone.
-- The limits are the ones already stated: phone-code rows 90 days (154), the
-- growing tables (221), unfinished signups 60 days (239), run records 90 days.
CREATE OR REPLACE FUNCTION public.run_cleanup(p_count_only BOOLEAN DEFAULT TRUE)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count_only BOOLEAN := coalesce(p_count_only, TRUE);
  v_out        JSONB := '{}'::jsonb;
  v_errors     TEXT[] := ARRAY[]::TEXT[];
  v_step       JSONB;
  v_total      JSONB;
  v_n          INT;
  v_m          INT;
  r            RECORD;
BEGIN
  BEGIN
    IF v_count_only THEN
      SELECT count(*) INTO v_n FROM public.phone_otp_sessions WHERE created_at < now() - INTERVAL '90 days';
      SELECT count(*) INTO v_m FROM public.phone_otp_audit_log WHERE created_at < now() - INTERVAL '90 days';
    ELSE
      v_step := public.purge_old_otp_logs(90);
      v_n := (v_step->>'sessions')::INT;
      v_m := (v_step->>'audit')::INT;
    END IF;
    v_out := v_out || jsonb_build_object('otp_sessions', v_n, 'otp_log', v_m);
  EXCEPTION WHEN OTHERS THEN v_errors := v_errors || ('otp ' || SQLSTATE);
  END;

  BEGIN
    IF v_count_only THEN
      -- Same conditions as purge_old_rows() (221).
      v_out := v_out || jsonb_build_object(
        'notifications', (SELECT count(*) FROM public.notifications
                           WHERE read_at IS NOT NULL AND created_at < now() - INTERVAL '180 days'),
        'search_events', (SELECT count(*) FROM public.search_events WHERE created_at < now() - INTERVAL '90 days'),
        'account_sessions', (SELECT count(*) FROM public.account_sessions WHERE ended_at < now() - INTERVAL '90 days'),
        'broadcast_deliveries', (SELECT count(*) FROM public.broadcast_deliveries
                                  WHERE created_at < now() - INTERVAL '180 days'
                                    AND status NOT IN ('queued', 'deferred', 'sending')));
    ELSE
      v_total := '{}'::jsonb;
      FOR i IN 1..20 LOOP
        v_step := public.purge_old_rows();
        SELECT jsonb_object_agg(e.key, e.value::INT + coalesce((v_total->>e.key)::INT, 0)) INTO v_total
          FROM jsonb_each_text(v_step - 'more') e;
        EXIT WHEN NOT (v_step->>'more')::BOOLEAN;
      END LOOP;
      v_out := v_out || v_total;
    END IF;
  EXCEPTION WHEN OTHERS THEN v_errors := v_errors || ('rows ' || SQLSTATE);
  END;

  BEGIN
    IF v_count_only THEN
      SELECT count(*) INTO v_n FROM public.signup_starts WHERE updated_at < now() - INTERVAL '60 days';
    ELSE
      DELETE FROM public.signup_starts WHERE updated_at < now() - INTERVAL '60 days';
      GET DIAGNOSTICS v_n = ROW_COUNT;
    END IF;
    v_out := v_out || jsonb_build_object('signup_starts', v_n);
  EXCEPTION WHEN OTHERS THEN v_errors := v_errors || ('signup_starts ' || SQLSTATE);
  END;

  BEGIN
    IF v_count_only THEN
      SELECT count(*) INTO v_n FROM public.job_runs WHERE created_at < now() - INTERVAL '90 days';
    ELSE
      DELETE FROM public.job_runs WHERE created_at < now() - INTERVAL '90 days';
      GET DIAGNOSTICS v_n = ROW_COUNT;
    END IF;
    v_out := v_out || jsonb_build_object('job_runs', v_n);
  EXCEPTION WHEN OTHERS THEN v_errors := v_errors || ('job_runs ' || SQLSTATE);
  END;

  FOR r IN SELECT step, function_name FROM public.cleanup_steps ORDER BY step LOOP
    BEGIN
      EXECUTE format('SELECT public.%I($1)', r.function_name) INTO v_step USING v_count_only;
      v_out := v_out || jsonb_build_object(r.step, v_step);
    EXCEPTION WHEN OTHERS THEN v_errors := v_errors || (r.step || ' ' || SQLSTATE);
    END;
  END LOOP;

  IF cardinality(v_errors) > 0 THEN v_out := v_out || jsonb_build_object('errors', to_jsonb(v_errors)); END IF;
  RETURN v_out;
END;
$$;

-- 03:00 IST. Plain SQL, so it needs no server and no address.
CREATE OR REPLACE FUNCTION public.cleanup_tick()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_run    JSONB;
  v_counts JSONB;
BEGIN
  UPDATE public.scheduled_jobs SET last_tick_at = now() WHERE job = 'cleanup';
  v_run := public.job_run_start('cleanup', NULL, 'timer');
  IF v_run IS NULL OR v_run->>'mode' = 'off' THEN RETURN; END IF;
  BEGIN
    v_counts := public.run_cleanup(v_run->>'mode' <> 'on');
    PERFORM public.job_run_finish((v_run->>'id')::BIGINT,
      CASE WHEN v_counts ? 'errors' THEN 'partial' ELSE 'ok' END, v_counts,
      CASE WHEN v_counts ? 'errors' THEN 'Some clean-up steps failed' END);
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.job_run_finish((v_run->>'id')::BIGINT, 'failed', NULL, 'Database error ' || SQLSTATE);
  END;
END;
$$;

-- ── 4. The daily messages ──────────────────────────────────────────────────
-- Every 15 minutes from 10:30 to 13:15 IST, until each job has one good run for
-- the day, four tries at most. The server is given the row to report back on.
CREATE OR REPLACE FUNCTION public.maintenance_tick()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  s      public.nudge_settings%ROWTYPE;
  j      public.scheduled_jobs%ROWTYPE;
  v_day  DATE := (now() AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_runs JSONB := '{}'::jsonb;
  v_id   BIGINT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('influnet-maintenance'));
  SELECT * INTO s FROM public.nudge_settings;
  UPDATE public.scheduled_jobs SET last_tick_at = now() WHERE job IN ('digest', 'reminders');

  FOR j IN SELECT * FROM public.scheduled_jobs WHERE job IN ('digest', 'reminders') AND mode <> 'off' ORDER BY sort LOOP
    IF s.base_url IS NULL THEN
      PERFORM public.job_note_blocked(j.job, j.mode, 'Server address not set');
      CONTINUE;
    END IF;
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.job_runs r
      WHERE r.job = j.job AND r.day = v_day AND r.mode = j.mode AND r.status = 'ok');
    CONTINUE WHEN (SELECT count(*) FROM public.job_runs r
      WHERE r.job = j.job AND r.day = v_day AND r.mode = j.mode) >= 4;
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.job_runs r
      WHERE r.job = j.job AND r.status IN ('requested', 'running') AND r.created_at > now() - INTERVAL '10 minutes');
    INSERT INTO public.job_runs (job, source, mode, status) VALUES (j.job, 'timer', j.mode, 'requested')
    RETURNING id INTO v_id;
    v_runs := v_runs || jsonb_build_object(j.job, v_id);
  END LOOP;

  IF v_runs = '{}'::jsonb THEN RETURN; END IF;
  PERFORM net.http_post(
    url := s.base_url || '/api/cron/maintenance', body := jsonb_build_object('runs', v_runs),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || s.token),
    timeout_milliseconds := 60000);
END;
$$;

SELECT cron.schedule('influnet-cleanup', '30 21 * * *', 'SELECT public.cleanup_tick()');
SELECT cron.schedule('influnet-maintenance', '*/15 5-7 * * *', 'SELECT public.maintenance_tick()');

-- ── 5. The two timers that were already there ──────────────────────────────
-- Same conditions for calling the server as 243 and 224. Added: the beat, a
-- record of each call, and a record when there is no address to call.
CREATE OR REPLACE FUNCTION public.broadcast_tick()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  s    public.nudge_settings%ROWTYPE;
  v_id BIGINT;
BEGIN
  UPDATE public.scheduled_jobs SET last_tick_at = now() WHERE job = 'broadcasts';
  SELECT * INTO s FROM public.nudge_settings;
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
  IF s.base_url IS NULL THEN
    PERFORM public.job_note_blocked('broadcasts', NULL, 'Server address not set');
    RETURN;
  END IF;
  INSERT INTO public.job_runs (job, source, status) VALUES ('broadcasts', 'timer', 'requested') RETURNING id INTO v_id;
  PERFORM net.http_post(
    url := s.base_url || '/api/cron/broadcasts', body := jsonb_build_object('run', v_id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || s.token),
    timeout_milliseconds := 60000);
END;
$$;

CREATE OR REPLACE FUNCTION public.engage_tick()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  s    public.nudge_settings%ROWTYPE;
  v_id BIGINT;
BEGIN
  UPDATE public.scheduled_jobs SET last_tick_at = now() WHERE job = 'engage';
  SELECT * INTO s FROM public.nudge_settings;
  IF s.mode = 'off' AND (SELECT mode FROM public.first_collab_settings) = 'off' THEN RETURN; END IF;
  IF s.base_url IS NULL THEN
    PERFORM public.job_note_blocked('engage', NULL, 'Server address not set');
    RETURN;
  END IF;
  INSERT INTO public.job_runs (job, source, status) VALUES ('engage', 'timer', 'requested') RETURNING id INTO v_id;
  PERFORM net.http_post(
    url := s.base_url || '/api/cron/engage', body := jsonb_build_object('run', v_id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || s.token),
    timeout_milliseconds := 60000);
END;
$$;

-- ── 6. Pro renewal reminders, each stage once ──────────────────────────────
-- 155's version matched exact 24-hour windows (a late run skipped a stage),
-- repeated "has ended" for three days, and told plans that renew themselves to
-- renew.
CREATE TABLE IF NOT EXISTS public.renewal_reminders_sent (
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  stage      SMALLINT NOT NULL,
  period_day DATE NOT NULL,
  sent_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, stage, period_day)
);
ALTER TABLE public.renewal_reminders_sent ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.renewal_reminders_sent FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.renewal_reminders_sent TO service_role;

-- Stage 7, 3, 1: that many days or fewer to go. Stage 0: ended under 3 days ago.
CREATE OR REPLACE FUNCTION public.renewal_reminders_due()
RETURNS TABLE (user_id UUID, stage INT, period_end TIMESTAMPTZ, days_left INT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH s AS (
    SELECT s.user_id, s.current_period_end AS period_end,
           CASE
             WHEN s.current_period_end > now() + INTERVAL '7 days' THEN NULL
             WHEN s.current_period_end > now() + INTERVAL '3 days' THEN 7
             WHEN s.current_period_end > now() + INTERVAL '1 day'  THEN 3
             WHEN s.current_period_end > now()                     THEN 1
             WHEN s.current_period_end > now() - INTERVAL '3 days' THEN 0
           END AS stage
    FROM public.subscriptions s
    WHERE s.tier = 'pro' AND s.status IN ('active', 'authenticated')
      AND public.billing_applies(s.user_id)
      AND NOT coalesce(
        s.auto_renewing,
        (s.razorpay_subscription_id IS NOT NULL OR s.provider = 'google_play') AND NOT s.cancel_at_period_end,
        FALSE)
  )
  SELECT s.user_id, s.stage, s.period_end,
         greatest((s.period_end AT TIME ZONE 'Asia/Kolkata')::DATE - (now() AT TIME ZONE 'Asia/Kolkata')::DATE, 0)
  FROM s
  WHERE s.stage IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.renewal_reminders_sent r
       WHERE r.user_id = s.user_id
         AND ((r.stage = s.stage AND r.period_day = (s.period_end AT TIME ZONE 'Asia/Kolkata')::DATE)
              OR r.sent_at > now() - INTERVAL '20 hours'));
$$;

-- Written down in the same statement, so two runs cannot both send.
CREATE OR REPLACE FUNCTION public.claim_renewal_reminders(p_limit INT DEFAULT 25)
RETURNS TABLE (user_id UUID, stage INT, period_end TIMESTAMPTZ, days_left INT)
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH due AS (
    SELECT * FROM public.renewal_reminders_due() LIMIT greatest(coalesce(p_limit, 0), 0)
  ), claimed AS (
    INSERT INTO public.renewal_reminders_sent (user_id, stage, period_day)
    SELECT d.user_id, d.stage, (d.period_end AT TIME ZONE 'Asia/Kolkata')::DATE FROM due d
    ON CONFLICT DO NOTHING
    RETURNING renewal_reminders_sent.user_id
  )
  SELECT d.user_id, d.stage, d.period_end, d.days_left FROM due d JOIN claimed c ON c.user_id = d.user_id;
$$;

-- ── 7. Verify-later reminders ──────────────────────────────────────────────
-- Added to 238's rules: only signups from the last 21 days, one push a day in
-- total, and not for anyone the daily engine reminds itself.
CREATE OR REPLACE FUNCTION public.instagram_verify_later_people()
RETURNS SETOF UUID
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT v.user_id
  FROM public.instagram_verify_later v
  JOIN public.profiles p ON p.id = v.user_id
  JOIN public.influencer_profiles ip ON ip.user_id = v.user_id
  WHERE p.role = 'influencer'
    AND p.nudges_opt_out = FALSE
    AND v.sent < 6
    AND (v.last_sent_at IS NULL OR v.last_sent_at < now() - INTERVAL '70 hours')
    AND v.created_at > now() - INTERVAL '21 days'
    AND coalesce(btrim(ip.instagram_handle), '') <> ''
    AND NOT public.social_account_proven(v.user_id, 'instagram', ip.instagram_handle)
    AND NOT EXISTS (SELECT 1 FROM public.nudge_settings n
                     WHERE n.mode = 'everyone' OR (n.mode = 'test' AND p.is_test_user))
    AND NOT EXISTS (SELECT 1 FROM public.nudge_log l
                     WHERE l.user_id = v.user_id AND NOT l.news
                       AND l.day = (now() AT TIME ZONE 'Asia/Kolkata')::DATE)
    AND NOT EXISTS (SELECT 1 FROM public.broadcast_deliveries bd
                     WHERE bd.user_id = v.user_id AND bd.channel = 'push' AND bd.status IN ('sent', 'delivered')
                       AND bd.sent_at >= (now() AT TIME ZONE 'Asia/Kolkata')::DATE::TIMESTAMP AT TIME ZONE 'Asia/Kolkata');
$$;

CREATE OR REPLACE FUNCTION public.claim_instagram_verify_later(p_limit INT DEFAULT 200)
RETURNS SETOF UUID
LANGUAGE sql
VOLATILE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH due AS (
    SELECT d.id FROM public.instagram_verify_later_people() AS d(id) LIMIT greatest(coalesce(p_limit, 0), 0)
  ), logged AS (
    -- Today's one reminder for this person (224).
    INSERT INTO public.nudge_log (user_id, reason)
    SELECT id, 'verify_later' FROM due
    ON CONFLICT (user_id, day) WHERE NOT news DO NOTHING
    RETURNING user_id
  )
  UPDATE public.instagram_verify_later v
  SET sent = v.sent + 1, last_sent_at = now()
  FROM logged
  WHERE v.user_id = logged.user_id
  RETURNING v.user_id;
$$;

-- ── 8. How every job is doing ──────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.job_health()
RETURNS TABLE (job TEXT, name TEXT, state TEXT, last_ok_at TIMESTAMPTZ, reason TEXT, mode TEXT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  j         public.scheduled_jobs%ROWTYPE;
  n         public.nudge_settings%ROWTYPE;
  v_last    public.job_runs%ROWTYPE;
  v_prev    TEXT;
  v_state   TEXT;
  v_reason  TEXT;
  v_ist     TIMESTAMP := now() AT TIME ZONE 'Asia/Kolkata';
  v_due_day DATE;
  v_engine  BOOLEAN;
BEGIN
  SELECT * INTO n FROM public.nudge_settings;
  v_engine := n.mode <> 'off' OR (SELECT f.mode FROM public.first_collab_settings f) <> 'off';

  FOR j IN SELECT * FROM public.scheduled_jobs s ORDER BY s.sort LOOP
    v_state := NULL;
    v_reason := NULL;

    -- The newest run that has had time to finish, since the job was last switched.
    SELECT * INTO v_last FROM public.job_runs r
     WHERE r.job = j.job
       AND (j.mode IS NULL OR r.created_at >= j.mode_changed_at)
       AND (r.status NOT IN ('requested', 'running') OR r.created_at < now() - INTERVAL '10 minutes')
       AND NOT (n.base_url IS NOT NULL AND r.status = 'blocked' AND r.error = 'Server address not set')
     ORDER BY r.created_at DESC, r.id DESC LIMIT 1;
    SELECT r.status INTO v_prev FROM public.job_runs r
     WHERE r.job = j.job AND r.id <> coalesce(v_last.id, 0) AND r.created_at <= v_last.created_at
       AND r.status NOT IN ('requested', 'running')
     ORDER BY r.created_at DESC, r.id DESC LIMIT 1;

    IF j.mode = 'off' THEN
      v_state := 'off';
      v_reason := 'Switched off.';
    ELSIF j.job = 'engage' AND NOT v_engine THEN
      v_state := 'off';
      v_reason := 'Daily reminders and first collab offers are both switched off.';
    ELSIF j.job = 'email_outbox' AND j.detail->>'email_on' = 'false' THEN
      v_state := 'off';
      v_reason := 'Email sending is switched off on this server.';
    ELSIF n.base_url IS NULL AND j.job IN ('digest', 'reminders', 'services', 'broadcasts', 'engage') THEN
      v_state := 'blocked';
      v_reason := 'The server address is not set, so the timer cannot call it. Press Connect timer.';
    ELSIF v_last.status = 'blocked' THEN
      v_state := 'blocked';
      v_reason := coalesce(v_last.error, 'The last run was blocked.');
    ELSIF v_last.status = 'failed' THEN
      v_state := 'failing';
      v_reason := 'The last run failed: ' || coalesce(v_last.error, 'no reason recorded');
    ELSIF v_last.status = 'requested' THEN
      v_state := 'failing';
      v_reason := 'The server never answered the last run.';
    ELSIF v_last.status = 'running' THEN
      v_state := 'failing';
      v_reason := 'The last run started and never finished.';
    ELSIF v_last.status = 'partial' AND v_prev = 'partial' THEN
      v_state := 'failing';
      v_reason := 'The last two runs finished with errors.';
    ELSIF j.job = 'cleanup' THEN
      IF coalesce(j.last_ok_at, j.mode_changed_at) < now() - INTERVAL '26 hours'
         AND j.mode_changed_at < now() - INTERVAL '26 hours' THEN
        v_state := 'late';
        v_reason := 'No good clean-up in the last 26 hours.';
      END IF;
    ELSIF j.job IN ('digest', 'reminders', 'services') THEN
      -- The last day that should be finished: today from 13:30 IST, else yesterday.
      v_due_day := v_ist::DATE - CASE WHEN v_ist::TIME >= TIME '13:30' THEN 0 ELSE 1 END;
      IF j.mode_changed_at < (v_due_day + TIME '10:30') AT TIME ZONE 'Asia/Kolkata'
         AND NOT EXISTS (SELECT 1 FROM public.job_runs r
                          WHERE r.job = j.job AND r.status = 'ok' AND r.day >= v_due_day) THEN
        v_state := 'late';
        v_reason := 'No good run by 13:30 IST on ' || to_char(v_due_day, 'DD Mon') || '.';
      END IF;
    ELSIF j.job = 'broadcasts' THEN
      IF j.last_tick_at < now() - INTERVAL '15 minutes' THEN
        v_state := 'late';
        v_reason := 'The database timer has not run for over 15 minutes.';
      ELSIF EXISTS (SELECT 1 FROM public.due_broadcasts() d WHERE d.scheduled_for < now() - INTERVAL '15 minutes')
         OR EXISTS (SELECT 1 FROM public.broadcast_deliveries d JOIN public.broadcasts b ON b.id = d.broadcast_id
                     WHERE b.status NOT IN ('paused', 'cancelled')
                       AND ((d.status = 'queued' AND coalesce(d.not_before, d.created_at) < now() - INTERVAL '15 minutes')
                            OR (d.status = 'deferred' AND d.not_before < now() - INTERVAL '15 minutes'))) THEN
        v_state := 'late';
        v_reason := 'A broadcast has been waiting for over 15 minutes.';
      END IF;
    ELSIF j.job = 'engage' THEN
      IF j.last_tick_at < now() - INTERVAL '30 minutes' THEN
        v_state := 'late';
        v_reason := 'The database timer has not run for over 30 minutes.';
      ELSIF EXISTS (SELECT 1 FROM public.job_runs r
                     WHERE r.job = 'engage' AND r.created_at < now() - INTERVAL '30 minutes'
                       AND r.created_at > coalesce(j.last_ok_at, '-infinity')) THEN
        -- Asked for over 30 minutes ago with nothing good since. A pause while
        -- switched off asks for nothing, so it does not count.
        v_state := 'late';
        v_reason := 'No good run in the last 30 minutes.';
      END IF;
    ELSIF j.job = 'email_outbox' THEN
      IF j.last_tick_at < now() - INTERVAL '5 minutes' THEN
        v_state := 'late';
        v_reason := 'No sign of life from the mail sender for over 5 minutes.';
      ELSIF j.detail->>'email_on' = 'true'
         AND EXISTS (SELECT 1 FROM public.email_outbox o WHERE o.send_after < now() - INTERVAL '30 minutes') THEN
        v_state := 'late';
        v_reason := 'Mail has been waiting for over 30 minutes.';
      END IF;
    END IF;

    IF v_state IS NULL THEN
      IF j.last_ok_at IS NULL AND j.job = 'broadcasts' AND j.last_tick_at IS NOT NULL THEN
        v_state := 'ok';
        v_reason := 'The timer is running and nothing has been due.';
      ELSIF j.last_ok_at IS NULL THEN
        v_state := 'waiting';
        v_reason := 'No run yet.';
      ELSE
        v_state := 'ok';
        v_reason := CASE
          WHEN j.mode = 'dry_run' THEN 'Dry run: counted only, nothing sent or deleted.'
          WHEN v_last.status = 'partial' THEN 'The last run finished with errors.'
          ELSE 'Working.' END;
      END IF;
    END IF;

    job := j.job; name := j.name; state := v_state; last_ok_at := j.last_ok_at; reason := v_reason; mode := j.mode;
    RETURN NEXT;
  END LOOP;
END;
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'scheduled_jobs_mode_stamp()', 'job_run_start(text, bigint, text)', 'job_run_finish(bigint, text, jsonb, text)',
    'job_beat(text, boolean, jsonb)', 'job_note_blocked(text, text, text)', 'run_cleanup(boolean)', 'cleanup_tick()',
    'maintenance_tick()', 'broadcast_tick()', 'engage_tick()', 'renewal_reminders_due()', 'claim_renewal_reminders(int)',
    'instagram_verify_later_people()', 'claim_instagram_verify_later(int)', 'job_health()'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY[
    'job_run_start(text, bigint, text)', 'job_run_finish(bigint, text, jsonb, text)', 'job_beat(text, boolean, jsonb)',
    'run_cleanup(boolean)', 'renewal_reminders_due()', 'claim_renewal_reminders(int)',
    'instagram_verify_later_people()', 'claim_instagram_verify_later(int)', 'job_health()'
  ] LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;
