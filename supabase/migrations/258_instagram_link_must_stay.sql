-- 258: the Influnet link has to STAY on Instagram.
--
-- 253 only wrote down whether a verified creator's link is still there. This acts on it:
--   REMINDED  two clear looks, a day apart, both without the link. The app shows a pop-up
--             asking for it back, with the day the verification ends.
--   PAUSED    still gone on that day, on a fresh look. No Verified badge, no applying or
--             accepting, not found by brands, and the page goes back to the usual look.
--   BACK      the link is seen again, by any look or by tapping Verify: all of it returns.
--
-- "Could not tell" never counts, as in 253. The proof itself (social_account_claims) is
-- never cancelled, so the Instagram name, numbers, messages, running projects, payments,
-- stars and level are untouched.
--
-- Nothing happens to anyone until the mode is changed: 'remind' only asks, 'pause' does
-- both. In 'report' it runs for test accounts alone. The mode stays whatever it was.

-- ── 1. What is kept ───────────────────────────────────────────────────────
ALTER TABLE public.instagram_link_settings DROP CONSTRAINT IF EXISTS instagram_link_settings_mode_check;
ALTER TABLE public.instagram_link_settings
  ADD CONSTRAINT instagram_link_settings_mode_check CHECK (mode IN ('off', 'report', 'remind', 'pause')),
  -- Days between the first reminder and the verification ending.
  ADD COLUMN IF NOT EXISTS grace_days INT NOT NULL DEFAULT 7 CHECK (grace_days BETWEEN 7 AND 60),
  -- Nobody is paused before this. Two weeks from the first time 'pause' is chosen, so
  -- creators who verified before this rule hear about it first.
  ADD COLUMN IF NOT EXISTS pause_from TIMESTAMPTZ;
ALTER TABLE public.instagram_link_status
  ADD COLUMN IF NOT EXISTS reminded_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS pause_on TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS paused_at TIMESTAMPTZ,
  -- What the pause took, so exactly that is given back.
  ADD COLUMN IF NOT EXISTS had_badge BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS had_tick BOOLEAN NOT NULL DEFAULT FALSE,
  -- The last thing they were sent a notification about.
  ADD COLUMN IF NOT EXISTS told TEXT CHECK (told IN ('removed', 'paused'));
-- Outlives the row above, so changing the name on the profile is no way around a pause.
ALTER TABLE public.creator_setup ADD COLUMN IF NOT EXISTS link_removed_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.instagram_link_paused(p_user UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.instagram_link_status WHERE user_id = p_user AND paused_at IS NOT NULL);
$$;

-- What may be done about this creator now.
CREATE OR REPLACE FUNCTION public.instagram_link_acts(p_user UUID)
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN s.mode IN ('remind', 'pause') THEN s.mode
              WHEN s.mode = 'report' AND coalesce((SELECT is_test_user FROM public.profiles WHERE id = p_user), FALSE) THEN 'pause'
              ELSE 'none' END
  FROM public.instagram_link_settings s;
$$;

-- ── 2. Proven means proven and still there ────────────────────────────────
CREATE OR REPLACE FUNCTION public.has_verified_instagram_ownership(p_user_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.social_account_claims
    WHERE user_id = p_user_id AND platform = 'instagram' AND status = 'verified'
  ) AND NOT public.instagram_link_paused(p_user_id);
$$;

-- As in 246, plus a paused creator, however they joined.
CREATE OR REPLACE FUNCTION public.instagram_locked(p_user UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.creator_setup WHERE user_id = p_user AND (short OR lost_handle IS NOT NULL OR link_removed_at IS NOT NULL))
     AND NOT public.has_verified_instagram_ownership(p_user);
$$;

-- ── 3. Pausing and giving back ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.instagram_link_pause(p_user UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.instagram_link_status st SET paused_at = now(), reminded_at = coalesce(st.reminded_at, now()),
    had_badge = coalesce((SELECT verification_status = 'verified' FROM public.profiles WHERE id = p_user), FALSE),
    had_tick = coalesce((SELECT is_verified FROM public.influencer_profiles WHERE user_id = p_user), FALSE)
   WHERE st.user_id = p_user AND st.paused_at IS NULL;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM public.creator_setup_begin(p_user, FALSE);
  UPDATE public.creator_setup SET link_removed_at = now(), verify_from = now() WHERE user_id = p_user;
  UPDATE public.profiles SET verification_status = 'unverified' WHERE id = p_user AND verification_status = 'verified';
  UPDATE public.influencer_profiles SET is_verified = FALSE WHERE user_id = p_user AND is_verified;
END;
$$;

CREATE OR REPLACE FUNCTION public.instagram_link_restore(p_user UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.instagram_link_status%ROWTYPE;
BEGIN
  UPDATE public.creator_setup SET link_removed_at = NULL WHERE user_id = p_user AND link_removed_at IS NOT NULL;
  SELECT * INTO r FROM public.instagram_link_status WHERE user_id = p_user AND paused_at IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN FALSE; END IF;
  UPDATE public.instagram_link_status SET paused_at = NULL, reminded_at = NULL, pause_on = NULL, told = NULL,
    had_badge = FALSE, had_tick = FALSE WHERE user_id = p_user;
  -- A person at Influnet may have turned them down meanwhile; that stands.
  IF r.had_badge THEN
    UPDATE public.profiles SET verification_status = 'verified' WHERE id = p_user AND verification_status <> 'rejected';
  END IF;
  IF r.had_tick THEN UPDATE public.influencer_profiles SET is_verified = TRUE WHERE user_id = p_user; END IF;
  RETURN TRUE;
END;
$$;

-- Proving an Instagram, the same one or another, ends a pause. A trigger, because
-- several routes end here. The old badge is not given for a different account.
CREATE OR REPLACE FUNCTION public.instagram_link_proved()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.instagram_link_status SET had_badge = FALSE, had_tick = FALSE
   WHERE user_id = NEW.user_id AND paused_at IS NOT NULL AND handle <> public.social_handle_key(NEW.handle);
  PERFORM public.instagram_link_restore(NEW.user_id);
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS social_claims_link_ins ON public.social_account_claims;
CREATE TRIGGER social_claims_link_ins AFTER INSERT ON public.social_account_claims
  FOR EACH ROW WHEN (NEW.platform = 'instagram' AND NEW.status = 'verified') EXECUTE FUNCTION public.instagram_link_proved();
DROP TRIGGER IF EXISTS social_claims_link_upd ON public.social_account_claims;
CREATE TRIGGER social_claims_link_upd AFTER UPDATE OF status ON public.social_account_claims
  FOR EACH ROW WHEN (NEW.platform = 'instagram' AND NEW.status = 'verified' AND OLD.status IS DISTINCT FROM 'verified')
  EXECUTE FUNCTION public.instagram_link_proved();

-- ── 4. An answer, as in 253, plus the reminder and the pause ──────────────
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

-- As in 253, but a paused row stays.
CREATE OR REPLACE FUNCTION public.instagram_link_fill(p_respread BOOLEAN DEFAULT FALSE)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_days INT;
BEGIN
  SELECT rotation_days INTO v_days FROM public.instagram_link_settings;
  DELETE FROM public.instagram_link_status s
   WHERE NOT EXISTS (SELECT 1 FROM public.instagram_link_claims(s.user_id) c WHERE c.handle = s.handle)
     -- 258: typing another name on the profile does not end a pause; proving one does.
     AND NOT (s.paused_at IS NOT NULL AND EXISTS (SELECT 1 FROM public.social_account_claims c
                WHERE c.user_id = s.user_id AND c.platform = 'instagram' AND c.status = 'verified'));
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

-- As in 253: paid batches also run in the new modes.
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
  IF s.mode = 'off' OR NOT s.paid_on OR s.halted_at IS NOT NULL THEN RETURN NULL; END IF;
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

-- ── 5. What the app shows, and who is sent a notification ─────────────────
-- NULL when there is nothing to say. `state` is 'removed' (asked for it back) or 'paused'.
CREATE OR REPLACE FUNCTION public.instagram_link_for_app(p_user UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'state', CASE WHEN st.paused_at IS NOT NULL THEN 'paused' ELSE 'removed' END,
    'handle', st.handle,
    -- Only promised where it will really happen.
    'days_left', CASE WHEN st.paused_at IS NULL AND public.instagram_link_acts(p_user) = 'pause'
      THEN greatest(0, (st.pause_on AT TIME ZONE 'Asia/Kolkata')::DATE - (now() AT TIME ZONE 'Asia/Kolkata')::DATE) END)
  FROM public.instagram_link_status st
  WHERE st.user_id = p_user
    AND EXISTS (SELECT 1 FROM public.social_account_claims c WHERE c.user_id = p_user AND c.platform = 'instagram' AND c.status = 'verified')
    AND (st.paused_at IS NOT NULL OR (st.reminded_at IS NOT NULL AND public.instagram_link_acts(p_user) <> 'none'));
$$;

-- One notification for being asked and one for the pause. Marked as it is read, so two
-- servers never both send it.
CREATE OR REPLACE FUNCTION public.instagram_link_take_news(p_user UUID)
RETURNS TEXT LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.instagram_link_status st SET told = x.state
  FROM (SELECT public.instagram_link_for_app(p_user) ->> 'state' AS state) x
  WHERE st.user_id = p_user AND x.state IS NOT NULL AND st.told IS DISTINCT FROM x.state
  RETURNING st.told;
$$;

-- As in 247, plus `link`.
CREATE OR REPLACE FUNCTION public.creator_setup_state(p_user UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'short', coalesce(c.short, FALSE),
    'locked', public.instagram_locked(p_user),
    'verified', public.has_verified_instagram_ownership(p_user),
    'handle', ip.instagram_handle,
    'lost_handle', CASE WHEN public.instagram_locked(p_user) THEN c.lost_handle END,
    'days_left', (SELECT d.days_left FROM public.instagram_deadline(p_user) d),
    'flagged', coalesce((SELECT d.flagged FROM public.instagram_deadline(p_user) d), FALSE),
    'link', public.instagram_link_for_app(p_user),
    'verify_stars', CASE WHEN public.level_up_enabled() AND NOT EXISTS (
        SELECT 1 FROM public.creator_stars s WHERE s.user_id = p_user AND s.dedupe_key = 'verify:instagram') THEN 10 ELSE 0 END,
    'items', (SELECT jsonb_agg(jsonb_build_object('key', i.key, 'done', i.done, 'stars',
        CASE WHEN public.level_up_enabled() AND NOT i.key = ANY (coalesce(c.had, '{}'))
              AND NOT EXISTS (SELECT 1 FROM public.creator_stars s WHERE s.user_id = p_user AND s.dedupe_key = 'setup:' || i.key)
             THEN i.stars ELSE 0 END) ORDER BY i.stars DESC, i.key)
      FROM public.creator_setup_items(p_user) i))
  FROM public.influencer_profiles ip
  LEFT JOIN public.creator_setup c ON c.user_id = ip.user_id
  WHERE ip.user_id = p_user;
$$;

-- ── 6. The name goes to whoever proves it ─────────────────────────────────
-- As in 215.
CREATE OR REPLACE FUNCTION public.initiate_social_claim(p_platform text, p_handle text, p_code text, p_ttl_seconds integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  uid uuid := auth.uid();
  cid uuid;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF p_platform NOT IN ('instagram', 'youtube', 'linkedin', 'website', 'facebook', 'twitter') THEN
    RAISE EXCEPTION 'Invalid platform: %', p_platform;
  END IF;
  IF p_handle IS NULL OR length(btrim(p_handle)) = 0 THEN
    RAISE EXCEPTION 'Handle is required';
  END IF;

  SELECT id INTO cid FROM public.social_account_claims
  WHERE user_id = uid AND platform = p_platform AND handle = p_handle AND status = 'verified';
  IF cid IS NOT NULL THEN
    RETURN jsonb_build_object('claim_id', cid, 'status', 'verified');
  END IF;

  -- Refuse if this handle is already verified by a DIFFERENT user.
  IF EXISTS (
    SELECT 1 FROM public.social_account_claims
    WHERE platform = p_platform AND handle = p_handle
      AND status = 'verified' AND user_id <> uid
      -- 258: a holder who took their link away does not keep the name from its owner.
      AND NOT (p_platform = 'instagram' AND public.instagram_link_paused(user_id))
  ) THEN
    RAISE EXCEPTION 'This % account is already verified by another Influnet account', p_platform
      USING ERRCODE = 'raise_exception';
  END IF;

  INSERT INTO public.social_account_claims (user_id, platform, handle, code, status, attempts, expires_at, verified_at, updated_at)
  VALUES (uid, p_platform, p_handle, p_code, 'pending', 0, now() + make_interval(secs => p_ttl_seconds), NULL, now())
  ON CONFLICT (user_id, platform, handle) DO UPDATE
    SET code = EXCLUDED.code,
        status = 'pending',
        attempts = 0,
        expires_at = EXCLUDED.expires_at,
        verified_at = NULL,
        last_attempt_at = NULL,
        proof = NULL,
        updated_at = now()
  RETURNING id INTO cid;

  RETURN jsonb_build_object('claim_id', cid, 'status', 'pending');
END;
$$;

-- As in 185.
CREATE OR REPLACE FUNCTION public.confirm_social_claim(
  p_user_id  uuid,
  p_platform text,
  p_handle   text,
  p_matched  boolean,
  p_proof    jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_status text;
  new_attempts integer;
BEGIN
  IF p_user_id IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  -- 258: a proven owner takes the name from a holder whose link is gone.
  IF p_matched AND p_platform = 'instagram' THEN
    UPDATE public.social_account_claims c SET status = 'revoked', updated_at = now()
    WHERE c.platform = p_platform AND c.handle = p_handle AND c.status = 'verified' AND c.user_id <> p_user_id
      AND public.instagram_link_paused(c.user_id)
      AND EXISTS (SELECT 1 FROM public.social_account_claims m WHERE m.user_id = p_user_id AND m.platform = p_platform
                    AND m.handle = p_handle AND m.status = 'pending' AND m.expires_at > now());
  END IF;

  UPDATE public.social_account_claims
    SET attempts = attempts + 1,
        last_attempt_at = now(),
        status = CASE WHEN p_matched THEN 'verified' ELSE status END,
        verified_at = CASE WHEN p_matched THEN now() ELSE verified_at END,
        proof = CASE WHEN p_matched THEN p_proof ELSE proof END,
        updated_at = now()
  WHERE user_id = p_user_id AND platform = p_platform AND handle = p_handle
    AND status = 'pending' AND expires_at > now()
  RETURNING status, attempts INTO new_status, new_attempts;

  IF new_status IS NULL THEN
    RAISE EXCEPTION 'No pending, unexpired verification to confirm — start again'
      USING ERRCODE = 'no_data_found';
  END IF;

  RETURN jsonb_build_object('status', new_status, 'attempts', new_attempts, 'matched', p_matched);
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'This % account was just verified by another Influnet account', p_platform
      USING ERRCODE = 'raise_exception';
END;
$$;

-- As in 218, with the "Instagram confirmed" mark following the pause.
CREATE OR REPLACE FUNCTION public.get_public_influencer(p_slug text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID;
  v_name TEXT;
  v_location TEXT;
  v_verified BOOLEAN;
  v_ownership_verified BOOLEAN;
  v_creating_since SMALLINT;
  v_ip public.influencer_profiles%ROWTYPE;
  v_proven TEXT[];
  v_counts JSONB;
  needle TEXT;
  v_slug TEXT;
BEGIN
  needle := lower(trim(coalesce(p_slug, '')));
  IF needle = '' THEN
    RETURN NULL;
  END IF;

  -- Primary: dedicated username
  SELECT p.id, p.name, p.location, p.verified_badge, p.creating_since
  INTO v_user_id, v_name, v_location, v_verified, v_creating_since
  FROM public.profiles p
  INNER JOIN public.influencer_profiles ip ON ip.user_id = p.id
  WHERE p.role = 'influencer'
    AND ip.username IS NOT NULL
    AND ip.username <> ''
    AND lower(ip.username) = needle
  LIMIT 1;

  -- Legacy: custom profile_slug (hyphen slugs)
  IF v_user_id IS NULL THEN
    v_slug := regexp_replace(needle, '[^a-z0-9]+', '-', 'g');
    IF v_slug <> '' THEN
      SELECT p.id, p.name, p.location, p.verified_badge, p.creating_since
      INTO v_user_id, v_name, v_location, v_verified, v_creating_since
      FROM public.influencer_profiles ip
      INNER JOIN public.profiles p ON p.id = ip.user_id
      WHERE p.role = 'influencer'
        AND ip.profile_slug IS NOT NULL
        AND ip.profile_slug <> ''
        AND btrim(regexp_replace(lower(btrim(coalesce(ip.profile_slug, ''))), '[^a-z0-9]+', '-', 'g'), '-') = v_slug
      LIMIT 1;
    END IF;
  END IF;

  IF v_user_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_ip FROM public.influencer_profiles WHERE user_id = v_user_id;

  -- Which of this creator's networks they have proven, and what we measured on
  -- those same accounts. Everything unproven is left out of the answer.
  SELECT coalesce(array_agg(c.platform), '{}') INTO v_proven
  FROM public.social_account_claims c
  WHERE c.user_id = v_user_id AND c.status = 'verified'
    AND c.handle = CASE c.platform
      WHEN 'instagram' THEN public.social_handle_key(v_ip.instagram_handle)
      WHEN 'youtube'   THEN public.social_handle_key(v_ip.youtube_handle)
      WHEN 'facebook'  THEN public.social_handle_key(v_ip.facebook_handle)
      WHEN 'twitter'   THEN public.social_handle_key(v_ip.twitter_handle)
      WHEN 'linkedin'  THEN public.social_handle_key(v_ip.linkedin_handle)
    END;
  -- 258: not said of someone whose link is gone. Their page and numbers stay.
  v_ownership_verified := 'instagram' = ANY (v_proven) AND NOT public.instagram_link_paused(v_user_id);

  SELECT coalesce(jsonb_object_agg(s.platform, s.follower_count), '{}'::jsonb) INTO v_counts
  FROM public.social_snapshots s
  WHERE s.user_id = v_user_id AND s.platform = ANY (v_proven)
    AND public.social_account_proven(s.user_id, s.platform, s.handle);

  RETURN jsonb_build_object(
    'userId', v_user_id,
    'name', v_name,
    'location', v_location,
    'city', v_ip.city,
    'state', v_ip.state,
    'username', v_ip.username,
    'profileSlug', coalesce(v_ip.username, v_slug),
    'headline', v_ip.headline,
    'bio', v_ip.bio,
    'niche', coalesce(v_ip.niche, '[]'::jsonb),
    'avatarUrl', v_ip.avatar_url,
    'coverImageUrl', v_ip.cover_image_url,
    'availabilityStatus', v_ip.availability_status,
    'audienceDemographics', coalesce(v_ip.audience_demographics, '{}'::jsonb),
    'pastCollaborations', coalesce(v_ip.past_collaborations, '[]'::jsonb),
    'isVerified', coalesce(v_verified, false),
    'ownershipVerified', coalesce(v_ownership_verified, false),
    'creatingSince', v_creating_since,
    -- 1, 5 or 10 (top percent by Instagram followers), else null.
    'followerRank', public.get_creator_rank(v_user_id),
    'instagramHandle', CASE WHEN 'instagram' = ANY (v_proven) THEN v_ip.instagram_handle END,
    'youtubeHandle', CASE WHEN 'youtube' = ANY (v_proven) THEN v_ip.youtube_handle END,
    'twitterHandle', CASE WHEN 'twitter' = ANY (v_proven) THEN v_ip.twitter_handle END,
    'facebookHandle', CASE WHEN 'facebook' = ANY (v_proven) THEN v_ip.facebook_handle END,
    'linkedinHandle', CASE WHEN 'linkedin' = ANY (v_proven) THEN v_ip.linkedin_handle END,
    'tiktokHandle', NULL,
    'instagramFollowers', coalesce((v_counts->>'instagram')::bigint, 0),
    'youtubeSubscribers', coalesce((v_counts->>'youtube')::bigint, 0),
    'tiktokFollowers', 0,
    'facebookFollowers', coalesce((v_counts->>'facebook')::bigint, 0),
    'engagementRate', CASE WHEN 'instagram' = ANY (v_proven) THEN v_ip.engagement_rate END,
    'mediaKitUrl', v_ip.media_kit_url,
    'portfolio', coalesce(v_ip.portfolio, '[]'::jsonb),
    'pricingMin', v_ip.pricing_min,
    'pricingMax', v_ip.pricing_max,
    'priceNegotiable', v_ip.price_negotiable,
    'links', v_ip.profile_links,
    'collabTypes', coalesce(v_ip.collab_types, '[]'::jsonb),
    'priceRange', v_ip.price_range,
    'languages', coalesce(v_ip.languages, '[]'::jsonb)
  );
END;
$function$;

-- ── 7. The console ────────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.instagram_link_set(UUID, TEXT, BOOLEAN, NUMERIC, BOOLEAN);
CREATE FUNCTION public.instagram_link_set(
  p_by UUID, p_mode TEXT DEFAULT NULL, p_paid_on BOOLEAN DEFAULT NULL, p_daily_cap_usd NUMERIC DEFAULT NULL,
  p_resume BOOLEAN DEFAULT FALSE, p_grace_days INT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_was TEXT; v_user UUID;
BEGIN
  SELECT mode INTO v_was FROM public.instagram_link_settings FOR UPDATE;
  UPDATE public.instagram_link_settings SET
    mode = coalesce(p_mode, mode),
    paid_on = coalesce(p_paid_on, paid_on),
    daily_cap_usd = coalesce(p_daily_cap_usd, daily_cap_usd),
    grace_days = coalesce(p_grace_days, grace_days),
    pause_from = CASE WHEN p_mode = 'pause' THEN coalesce(pause_from, now() + INTERVAL '14 days') ELSE pause_from END,
    halted_at = CASE WHEN p_resume THEN NULL ELSE halted_at END,
    halted_reason = CASE WHEN p_resume THEN NULL ELSE halted_reason END,
    updated_by = p_by, updated_at = now();
  IF p_mode IS NULL OR p_mode = v_was THEN RETURN; END IF;
  IF v_was = 'off' THEN PERFORM public.instagram_link_fill(TRUE); END IF;
  -- Those already known to be missing are looked at first, then asked.
  IF p_mode IN ('remind', 'pause') THEN
    UPDATE public.instagram_link_status SET next_check_at = now() WHERE state IN ('missing', 'would_pause') AND paused_at IS NULL;
  END IF;
  -- Anything softer gives back what a pause took.
  IF p_mode <> 'pause' THEN
    FOR v_user IN SELECT st.user_id FROM public.instagram_link_status st WHERE st.paused_at IS NOT NULL
                     AND public.instagram_link_acts(st.user_id) <> 'pause' ORDER BY st.user_id
    LOOP PERFORM public.instagram_link_restore(v_user); END LOOP;
  END IF;
  -- A date set under other rules is worked out again.
  UPDATE public.instagram_link_status SET reminded_at = NULL, pause_on = NULL, told = NULL
   WHERE paused_at IS NULL AND reminded_at IS NOT NULL AND v_was <> p_mode;
END;
$$;

-- One creator. extend: seven more days. restore: give it back without the link, and
-- start again. remove / pause: try the pop-ups out, on a test account only.
CREATE OR REPLACE FUNCTION public.instagram_link_one(p_username TEXT, p_action TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_user UUID; v_test BOOLEAN; c RECORD; v_mode TEXT;
BEGIN
  SELECT ip.user_id, coalesce(p.is_test_user, FALSE) INTO v_user, v_test
  FROM public.influencer_profiles ip JOIN public.profiles p ON p.id = ip.user_id
  WHERE lower(ip.username) = lower(btrim(p_username, ' @'));
  IF v_user IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'not_found'); END IF;
  IF p_action = 'find' THEN RETURN jsonb_build_object('ok', TRUE, 'user_id', v_user); END IF;
  SELECT mode INTO v_mode FROM public.instagram_link_settings;
  IF v_mode = 'off' THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'off'); END IF;
  IF p_action IN ('remove', 'pause') AND NOT v_test THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'test_only'); END IF;
  SELECT * INTO c FROM public.instagram_link_claims(v_user) LIMIT 1;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'not_verified'); END IF;
  INSERT INTO public.instagram_link_status (user_id, handle, verified_at, next_check_at)
  VALUES (v_user, c.handle, c.verified_at, public.instagram_link_next(c.verified_at)) ON CONFLICT (user_id) DO NOTHING;

  IF p_action = 'extend' THEN
    UPDATE public.instagram_link_status SET pause_on = greatest(pause_on, now()) + INTERVAL '7 days',
      next_check_at = greatest(pause_on, now()) + INTERVAL '7 days'
     WHERE user_id = v_user AND reminded_at IS NOT NULL AND paused_at IS NULL;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'nothing_to_do'); END IF;
  ELSIF p_action = 'restore' THEN
    PERFORM public.instagram_link_restore(v_user);
    UPDATE public.instagram_link_status SET state = 'new', missing_count = 0, missing_since = NULL, last_missing_at = NULL,
      reminded_at = NULL, pause_on = NULL, told = NULL, next_check_at = now() + INTERVAL '7 days' WHERE user_id = v_user;
  ELSIF p_action IN ('remove', 'pause') THEN
    UPDATE public.instagram_link_status SET state = CASE p_action WHEN 'pause' THEN 'would_pause' ELSE 'missing' END,
      missing_count = greatest(missing_count, CASE p_action WHEN 'pause' THEN 3 ELSE 2 END),
      missing_since = coalesce(missing_since, now()), last_missing_at = now(),
      reminded_at = coalesce(reminded_at, now()), pause_on = coalesce(pause_on, now() + (SELECT make_interval(days => grace_days) FROM public.instagram_link_settings))
     WHERE user_id = v_user;
    IF p_action = 'pause' THEN PERFORM public.instagram_link_pause(v_user); END IF;
  ELSE RETURN jsonb_build_object('ok', FALSE, 'reason', 'unknown_action');
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'user_id', v_user);
END;
$$;

-- As in 253, plus who was asked and who is paused.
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
        'reminded', count(*) FILTER (WHERE reminded_at IS NOT NULL AND paused_at IS NULL), 'paused', count(*) FILTER (WHERE paused_at IS NOT NULL),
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
               st.last_checked_at, st.last_reason, st.pause_on, st.paused_at,
               EXISTS (SELECT 1 FROM public.campaign_projects cp
                        WHERE (cp.counterparty_user_id = st.user_id OR cp.owner_user_id = st.user_id) AND cp.status = 'active'
                          AND EXISTS (SELECT 1 FROM public.project_payments pp WHERE pp.project_id = cp.id AND pp.status = 'paid')) AS paid_project
        FROM st JOIN public.influencer_profiles ip ON ip.user_id = st.user_id
        WHERE st.paused_at IS NOT NULL OR st.state IN ('missing_once', 'missing', 'would_pause', 'old_link')
        ORDER BY st.paused_at NULLS LAST, st.missing_since NULLS LAST LIMIT 100) x)
  ) INTO v;
  RETURN v;
END;
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'instagram_link_paused(uuid)', 'instagram_link_acts(uuid)', 'instagram_link_pause(uuid)', 'instagram_link_restore(uuid)',
    'instagram_link_proved()', 'instagram_link_for_app(uuid)', 'instagram_link_take_news(uuid)',
    'instagram_link_set(uuid, text, boolean, numeric, boolean, integer)', 'instagram_link_one(text, text)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END;
$$;
