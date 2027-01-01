-- 300: the first collab runs by itself. Pro is for posting the reel and keeping it up.
--
-- Until now Pro came when a person had read a screenshot of the views. Now:
--
--   PRO      given as soon as the reel has been read and is right (the creator's own
--            account, posted after they said yes, @influnet, #ad).
--   VIEWS    a challenge. They can send the number; nobody reviews it and Pro does not
--            depend on it.
--   THE REEL is looked up every day while the free time runs. Not there twice in a row:
--            they are told, and have grace_days to put it back. Still gone after that:
--            the free time that is left is taken back. It returns with the reel.
--   HELP     people who asked for a call get an answer in Support, by the timer.
--
-- Only what this collab gave is ever taken back: never days somebody paid for, and
-- never anything on a plan that renews by itself.
--
-- The server looks the reel up (lib/reel-lookup.ts) and reports only what it is sure
-- of. "Could not tell" changes nothing here.
--
-- `status` keeps its six values, because apps already installed know only those:
--   counting = the link is in and has not passed yet, won = Pro given,
--   missed = the reel was taken down and the free time was taken back.
-- first_collab_review() and first_collab_grant() are no longer called. They stay so
-- that the release before this one can be put back.

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.first_collab_settings
  ADD COLUMN IF NOT EXISTS grace_days SMALLINT NOT NULL DEFAULT 2 CHECK (grace_days BETWEEN 1 AND 30);

ALTER TABLE public.first_collabs
  ADD COLUMN IF NOT EXISTS reel_state TEXT CHECK (reel_state IN ('up', 'missing', 'ended')),
  -- The last time the daily look found it. Empty: that look has never found it, so its
  -- "not there" proves nothing.
  ADD COLUMN IF NOT EXISTS reel_seen_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reel_missing_since TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reel_misses SMALLINT NOT NULL DEFAULT 0,
  -- They were told, and this is how long they have to put it back.
  ADD COLUMN IF NOT EXISTS reel_due_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reel_check_at TIMESTAMPTZ,
  -- The stretch of Pro this collab gave: reward_from to reward_until.
  ADD COLUMN IF NOT EXISTS reward_from TIMESTAMPTZ,
  -- What was taken back of it, counted to this day. Returned with the reel.
  ADD COLUMN IF NOT EXISTS reward_taken_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS goal_reached_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS first_collabs_check_idx ON public.first_collabs (reel_check_at) WHERE reel_check_at IS NOT NULL;

ALTER TABLE public.first_collab_contacts DROP CONSTRAINT IF EXISTS first_collab_contacts_channel_check;
ALTER TABLE public.first_collab_contacts ADD CONSTRAINT first_collab_contacts_channel_check
  CHECK (channel IN ('app', 'whatsapp', 'email', 'instagram', 'note'));

-- Reels already up are read on the next run. A number already sent counts as it stands.
UPDATE public.first_collabs SET
  reel_check_at = now(), count_until = NULL,
  views = CASE WHEN proof_status = 'pending' THEN greatest(views, coalesce(proof_views, 0)) ELSE views END,
  goal_reached_at = CASE WHEN proof_status = 'pending' AND proof_views >= goal_views THEN now() END,
  proof_status = CASE WHEN proof_status = 'pending' THEN 'approved' ELSE proof_status END
WHERE status = 'counting';

-- ── Giving Pro, and taking it back ──────────────────────────────────────────
-- Both are called with the collab's row already locked.

-- Adds free time after whatever they have. False: their plan renews by itself, and a
-- person has to add it.
CREATE FUNCTION public.first_collab_give(p_id BIGINT, p_time INTERVAL)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.subscriptions%ROWTYPE; v_user UUID; v_live BOOLEAN; v_from TIMESTAMPTZ; v_until TIMESTAMPTZ;
BEGIN
  SELECT user_id INTO v_user FROM public.first_collabs WHERE id = p_id;
  SELECT * INTO v FROM public.subscriptions WHERE user_id = v_user FOR UPDATE;
  v_live := FOUND AND v.tier = 'pro' AND v.status IN ('active', 'authenticated') AND coalesce(v.current_period_end, '-infinity') > now();
  IF v_live AND NOT v.manual AND (v.auto_renewing IS DISTINCT FROM FALSE OR v.provider = 'google_play') THEN RETURN FALSE; END IF;
  v_from := CASE WHEN v_live THEN v.current_period_end ELSE now() END;
  v_until := v_from + p_time;
  IF v_live THEN
    -- Still the plan they paid for or were given: only longer.
    UPDATE public.subscriptions SET current_period_end = v_until, updated_at = now() WHERE user_id = v_user;
  ELSE
    INSERT INTO public.subscriptions AS s (user_id, tier, status, manual, provider, auto_renewing, starts_at, current_period_end, grace_until, cancel_at_period_end, grant_note)
    VALUES (v_user, 'pro', 'active', TRUE, 'manual', FALSE, now(), v_until, NULL, TRUE, 'First collab with Influnet')
    ON CONFLICT (user_id) DO UPDATE SET
      tier = 'pro', status = 'active', manual = TRUE, provider = 'manual', auto_renewing = FALSE, starts_at = now(),
      current_period_end = EXCLUDED.current_period_end, grace_until = NULL, cancel_at_period_end = TRUE, grant_note = EXCLUDED.grant_note, updated_at = now();
  END IF;
  UPDATE public.first_collabs SET reward_from = v_from, reward_until = v_until, reward_taken_until = NULL WHERE id = p_id;
  RETURN TRUE;
END;
$$;

-- The reel is gone for good: the free time that is left goes too.
CREATE FUNCTION public.first_collab_end(p_id BIGINT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.first_collabs%ROWTYPE; v public.subscriptions%ROWTYPE; v_from TIMESTAMPTZ; v_paid TIMESTAMPTZ; v_end TIMESTAMPTZ;
BEGIN
  SELECT * INTO c FROM public.first_collabs WHERE id = p_id;
  SELECT * INTO v FROM public.subscriptions WHERE user_id = c.user_id FOR UPDATE;
  IF FOUND AND c.reward_until > now() AND v.status IN ('active', 'authenticated') AND v.current_period_end > now()
     AND (v.manual OR (v.auto_renewing IS FALSE AND v.provider IS DISTINCT FROM 'google_play')) THEN
    v_from := greatest(now(), c.reward_from);
    -- Every day they paid for stays, also one that ran at the same time as the free ones.
    SELECT max(x.t) INTO v_paid FROM (
      SELECT o.paid_at + make_interval(days => coalesce(o.period_days, 30)) AS t FROM public.pro_orders o WHERE o.user_id = c.user_id AND o.status = 'paid'
      UNION ALL
      SELECT CASE WHEN m.period_days IS NULL THEN m.pro_until ELSE m.paid_on + make_interval(days => m.period_days) END
        FROM public.manual_payments m WHERE m.user_id = c.user_id AND m.purpose = 'pro') x;
    v_end := least(v.current_period_end, greatest(v.current_period_end - (c.reward_until - v_from), now(), v_paid));
    IF v_end < v.current_period_end THEN
      UPDATE public.subscriptions SET current_period_end = v_end, updated_at = now() WHERE user_id = c.user_id;
      UPDATE public.first_collabs SET reward_taken_until = v_from + (v.current_period_end - v_end) WHERE id = p_id;
    END IF;
  END IF;
  UPDATE public.first_collabs SET status = 'missed', reel_state = 'ended', reward_until = NULL, reel_due_at = NULL,
    step_at = now(), finished_at = now(), reel_check_at = now() + INTERVAL '1 day' WHERE id = p_id;
  RETURN 'ended';
END;
$$;

-- ── What the look at a reel came to ─────────────────────────────────────────
-- p_found: it is there, or it is surely not. p_checks: the four answers, when it is there.
-- p_free: read with the free lookup that the daily look uses, not with the paid one.
-- Returns what the creator should hear about, or NULL for nothing new:
--   given | given_by_hand | fix | not_found | warn | ended | back
CREATE FUNCTION public.first_collab_reel_seen(p_user UUID, p_code TEXT, p_found BOOLEAN, p_checks JSONB DEFAULT NULL, p_free BOOLEAN DEFAULT TRUE)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.first_collabs%ROWTYPE; s public.first_collab_settings%ROWTYPE; v_left INTERVAL; v_given BOOLEAN := TRUE; v_bad TEXT[]; v_was TEXT[]; v_late BOOLEAN;
BEGIN
  SELECT * INTO c FROM public.first_collabs WHERE user_id = p_user FOR UPDATE;
  -- A new link was sent while this one was being read.
  IF NOT FOUND OR c.reel_code IS DISTINCT FROM p_code OR p_found IS NULL THEN RETURN NULL; END IF;
  IF NOT (c.status IN ('counting', 'won') OR (c.status = 'missed' AND c.reel_state = 'ended')) THEN RETURN NULL; END IF;
  SELECT * INTO s FROM public.first_collab_settings;
  -- They swapped a reel that was gone for another one, and that one is not right in time.
  v_late := c.status = 'counting' AND coalesce(c.reel_due_at <= now(), FALSE);

  IF p_found THEN
    UPDATE public.first_collabs SET
      reel_checks = coalesce(p_checks, reel_checks), reel_seen_at = CASE WHEN p_free THEN now() ELSE reel_seen_at END,
      reel_missing_since = NULL, reel_misses = 0, reel_state = 'up', reel_due_at = CASE WHEN c.status = 'counting' THEN reel_due_at END, reel_check_at = now() + INTERVAL '1 day'
    WHERE id = c.id;

    IF c.status = 'won' THEN RETURN CASE WHEN c.reel_due_at IS NOT NULL THEN 'back' END; END IF;

    IF c.status = 'counting' THEN
      SELECT coalesce(array_agg(k ->> 'key' ORDER BY k ->> 'key') FILTER (WHERE (k ->> 'ok') = 'false'), '{}') INTO v_bad FROM jsonb_array_elements(coalesce(p_checks, '[]')) k;
      IF coalesce(jsonb_array_length(p_checks), 0) < 4 OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_checks) k WHERE (k ->> 'ok') IS DISTINCT FROM 'true') THEN
        IF v_late THEN RETURN public.first_collab_end(c.id); END IF;
        -- They fix a caption and wait: look again soon, and say it once.
        UPDATE public.first_collabs SET reel_check_at = now() + INTERVAL '3 hours' WHERE id = c.id;
        SELECT coalesce(array_agg(k ->> 'key' ORDER BY k ->> 'key') FILTER (WHERE (k ->> 'ok') = 'false'), '{}') INTO v_was FROM jsonb_array_elements(coalesce(c.reel_checks, '[]')) k;
        RETURN CASE WHEN v_bad <> '{}' AND v_bad <> v_was THEN 'fix' END;
      END IF;
    END IF;

    -- It is right, or it is back. The full time once; after that only what was taken.
    IF c.reward_from IS NULL THEN
      v_given := public.first_collab_give(c.id, make_interval(months => s.reward_months));
      IF NOT v_given THEN UPDATE public.first_collabs SET reward_from = now(), reward_manual = TRUE WHERE id = c.id; END IF;
      IF c.handle_key IS NOT NULL THEN
        INSERT INTO public.first_collab_rewarded (handle_hash) VALUES (md5(c.handle_key)) ON CONFLICT DO NOTHING;
      END IF;
    ELSE
      v_left := c.reward_taken_until - greatest(now(), c.reward_from);
      IF v_left > INTERVAL '0' THEN
        v_given := public.first_collab_give(c.id, v_left);
        IF NOT v_given THEN UPDATE public.first_collabs SET reward_manual = TRUE, reward_taken_until = NULL WHERE id = c.id; END IF;
      END IF;
    END IF;
    UPDATE public.first_collabs SET status = 'won', step_at = now(), finished_at = now(), reel_due_at = NULL WHERE id = c.id;
    RETURN CASE WHEN NOT v_given THEN 'given_by_hand' WHEN c.status = 'missed' OR c.reward_until > now() THEN 'back' ELSE 'given' END;
  END IF;

  -- Not there.
  IF c.status = 'missed' THEN
    UPDATE public.first_collabs SET reel_check_at = now() + INTERVAL '1 day' WHERE id = c.id;
    RETURN NULL;
  END IF;
  IF c.status = 'counting' THEN
    IF v_late THEN RETURN public.first_collab_end(c.id); END IF;
    UPDATE public.first_collabs SET reel_state = 'missing', reel_missing_since = coalesce(reel_missing_since, now()),
      reel_check_at = now() + CASE WHEN c.reel_missing_since < now() - INTERVAL '7 days' THEN INTERVAL '1 day' ELSE INTERVAL '3 hours' END WHERE id = c.id;
    RETURN CASE WHEN c.reel_state IS DISTINCT FROM 'missing' THEN 'not_found' END;
  END IF;
  IF c.reel_seen_at IS NULL THEN
    UPDATE public.first_collabs SET reel_check_at = now() + INTERVAL '1 day' WHERE id = c.id;
    RETURN NULL;
  END IF;
  -- Once can be a hiccup at Instagram: look again in an hour before saying anything.
  UPDATE public.first_collabs SET reel_misses = least(reel_misses + 1, 1000), reel_missing_since = coalesce(reel_missing_since, now()),
    reel_check_at = now() + CASE WHEN c.reel_misses = 0 THEN INTERVAL '1 hour' ELSE INTERVAL '6 hours' END WHERE id = c.id;
  IF c.reel_misses = 0 THEN RETURN NULL; END IF;
  IF c.reel_due_at IS NULL THEN
    UPDATE public.first_collabs SET reel_state = 'missing', reel_due_at = now() + make_interval(days => s.grace_days) WHERE id = c.id;
    RETURN 'warn';
  END IF;
  IF c.reel_due_at > now() OR c.reel_misses < 2 THEN RETURN NULL; END IF;
  RETURN public.first_collab_end(c.id);
END;
$$;

-- The reels to look at now. Each is put three hours on, so a run that dies, or an
-- Instagram that does not answer, only means a later look. Never in the quiet hours:
-- what is found is told at once.
CREATE FUNCTION public.first_collab_claim_reels(p_limit INT DEFAULT 20)
RETURNS TABLE (user_id UUID, reel_code TEXT, status TEXT, accepted_at TIMESTAMPTZ, handle_key TEXT)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.first_collabs c SET reel_check_at = now() + INTERVAL '3 hours'
  WHERE c.id IN (
    SELECT x.id FROM public.first_collabs x CROSS JOIN public.nudge_settings n
    WHERE x.reel_check_at <= now() AND x.reel_code IS NOT NULL
      AND extract(hour FROM now() AT TIME ZONE 'Asia/Kolkata') >= n.from_hour AND extract(hour FROM now() AT TIME ZONE 'Asia/Kolkata') < n.until_hour
      AND (x.status = 'counting'
           OR (x.status = 'won' AND coalesce(x.reward_until, x.finished_at + INTERVAL '1 year') > now())
           OR (x.status = 'missed' AND x.reel_state = 'ended' AND x.reward_taken_until > now()))
    ORDER BY x.reel_check_at LIMIT p_limit FOR UPDATE OF x SKIP LOCKED)
  RETURNING c.user_id, c.reel_code, c.status, c.accepted_at, c.handle_key;
$$;

-- People who asked our team to contact them and have had no answer. Marked done as
-- they are handed over, so nobody is written to twice.
CREATE FUNCTION public.first_collab_claim_help(p_limit INT DEFAULT 20)
RETURNS TABLE (id BIGINT, user_id UUID, answered BOOLEAN)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.first_collab_help h SET status = 'done', handled_at = now()
  WHERE h.id IN (
    SELECT x.id FROM public.first_collab_help x CROSS JOIN public.nudge_settings n
    WHERE x.status = 'open'
      AND extract(hour FROM now() AT TIME ZONE 'Asia/Kolkata') >= n.from_hour AND extract(hour FROM now() AT TIME ZONE 'Asia/Kolkata') < n.until_hour
    ORDER BY x.id LIMIT p_limit FOR UPDATE OF x SKIP LOCKED)
  RETURNING h.id, h.user_id,
    EXISTS (SELECT 1 FROM public.ticket_messages m JOIN public.support_tickets t ON t.id = m.ticket_id
             WHERE t.user_id = h.user_id AND m.from_admin AND NOT m.internal AND m.created_at > h.created_at);
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY['first_collab_give(BIGINT, INTERVAL)', 'first_collab_end(BIGINT)', 'first_collab_reel_seen(UUID, TEXT, BOOLEAN, JSONB, BOOLEAN)',
                           'first_collab_claim_reels(INT)', 'first_collab_claim_help(INT)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;

-- ── Reminders ───────────────────────────────────────────────────────────────
-- As in 224, but a reel that is in only needs them when something on it has to be fixed.
CREATE OR REPLACE FUNCTION public.first_collab_gap(c public.first_collabs, p_today DATE)
RETURNS INT LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT CASE
    WHEN c.snooze_until > now() THEN NULL
    WHEN c.status IN ('offered', 'accepted') OR (c.status = 'planned' AND p_today > c.post_on)
      OR (c.status = 'counting' AND (c.reel_state = 'missing' OR c.reel_checks @> '[{"ok": false}]'))
      -- Every day at first, then every second day, then weekly. It never gives up.
      THEN CASE WHEN x.days < 6 THEN 1 WHEN x.days < 15 THEN 2 ELSE 7 END
    WHEN c.status = 'planned' AND p_today >= c.post_on - 1 THEN 1
  END
  FROM (SELECT p_today - (CASE WHEN c.status = 'planned' THEN c.post_on ELSE (c.step_at AT TIME ZONE 'Asia/Kolkata')::DATE END) AS days) x;
$$;
-- Its message asked for the last screenshot, which nobody needs now.
DELETE FROM public.nudge_kinds WHERE key = 'collab_final';

-- ── The console ─────────────────────────────────────────────────────────────
-- Patched in place, as in 273: a piece that is not there exactly once stops the migration.
DROP FUNCTION IF EXISTS pg_temp.change(TEXT, TEXT, TEXT);
CREATE FUNCTION pg_temp.change(p_fn TEXT, p_find TEXT, p_with TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE def TEXT := pg_get_functiondef(('public.' || p_fn)::regproc);
BEGIN
  IF (length(def) - length(replace(def, p_find, ''))) <> length(p_find) THEN
    RAISE EXCEPTION '%: expected exactly one "%"', p_fn, p_find;
  END IF;
  EXECUTE replace(def, p_find, p_with);
END;
$$;

SELECT pg_temp.change('notify_people', $f$WHEN c.status = 'counting' AND now() >= c.count_until THEN 'final' ELSE$f$, 'ELSE');

-- Writing to them in the app is the answer to "please contact me".
SELECT pg_temp.change('first_collab_contacted', $f$'not_interested', 'replied');$f$, $w$'not_interested', 'replied') OR p_channel = 'app';$w$);

-- A phone without notifications is not work for the team: reminders, email and the app
-- itself reach them. Free Pro on a plan that renews by itself still is.
SELECT pg_temp.change('admin_first_collab_report', $f$OR (x.reach <> 'on' AND x.contact_at IS NULL AND x.status NOT IN ('won', 'missed'))$f$,
  $w$OR (x.reward_manual AND x.status = 'won')$w$);
SELECT pg_temp.change('admin_first_collab_report', $f$count(*) FILTER (WHERE reward_manual)$f$, $w$count(*) FILTER (WHERE reward_manual AND status = 'won'),
        'reel_missing', count(*) FILTER (WHERE reel_state = 'missing'), 'reel_ended', count(*) FILTER (WHERE reel_state = 'ended'),
        'reel_up', count(*) FILTER (WHERE status = 'won' AND reel_state = 'up')$w$);
SELECT pg_temp.change('admin_first_collab_report', $f$OR (p_filter = 'proof' AND proof_status = 'pending'))$f$,
  $w$OR (p_filter = 'reel_missing' AND reel_state = 'missing') OR (p_filter = 'reel_ended' AND reel_state = 'ended') OR (p_filter = 'reward' AND reward_manual AND status = 'won'))$w$);
SELECT pg_temp.change('admin_first_collab_report', $f$'won', count(*) FILTER (WHERE status = 'won'))$f$,
  $w$'won', count(*) FILTER (WHERE status = 'won'), 'goal', count(*) FILTER (WHERE goal_reached_at IS NOT NULL))$w$);

DROP FUNCTION pg_temp.change(TEXT, TEXT, TEXT);
