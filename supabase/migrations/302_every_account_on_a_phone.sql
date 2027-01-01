-- 302: a phone gets the notifications of every account signed in on it, and reminders are
-- held back a little less.
--
-- The owner, 2027-01-01:
--   * Two accounts on one phone: both get their notifications, with the account's name in
--     front. Until now a phone belonged to the account that was open last (156).
--   * Somebody waiting is said after one hour away, not three (pickNudge() has the last word).
--   * A broadcast sent between midnight and 6 AM no longer uses up that day's reminder.
--
-- An app from before this names no other accounts, so there a phone still has one owner.

-- ── 1. One row for each account on a phone ───────────────────────────────────
ALTER TABLE public.push_devices DROP CONSTRAINT push_devices_expo_token_key;
ALTER TABLE public.push_devices ADD CONSTRAINT push_devices_account_phone_key UNIQUE (expo_token, user_id);

-- p_keep: the other accounts still signed in on this phone. It only ever keeps a row that
-- account made itself, so it cannot switch notifications on for anybody else.
DROP FUNCTION public.register_push_device(TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN);
CREATE FUNCTION public.register_push_device(
  p_token       TEXT,
  p_platform    TEXT DEFAULT 'unknown',
  p_app_version TEXT DEFAULT NULL,
  p_os_version  TEXT DEFAULT NULL,
  p_permission  TEXT DEFAULT 'granted',
  p_quiet       BOOLEAN DEFAULT FALSE,
  p_keep        UUID[] DEFAULT '{}'
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid  UUID := auth.uid();
  v_id   UUID;
  v_perm TEXT := CASE WHEN p_permission IN ('granted', 'denied', 'undetermined') THEN p_permission ELSE 'granted' END;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  IF p_token IS NULL OR length(p_token) < 10 OR length(p_token) > 200 THEN
    RAISE EXCEPTION 'invalid token';
  END IF;

  INSERT INTO public.push_devices AS d (user_id, expo_token, platform, app_version, os_version, permission, quiet)
  VALUES (v_uid, p_token,
          CASE WHEN p_platform IN ('ios', 'android') THEN p_platform ELSE 'unknown' END,
          left(p_app_version, 32), left(p_os_version, 32), v_perm, coalesce(p_quiet, FALSE))
  ON CONFLICT (expo_token, user_id) DO UPDATE SET
    platform        = CASE WHEN EXCLUDED.platform <> 'unknown' THEN EXCLUDED.platform ELSE d.platform END,
    app_version     = COALESCE(EXCLUDED.app_version, d.app_version),
    os_version      = COALESCE(EXCLUDED.os_version, d.os_version),
    permission      = EXCLUDED.permission,
    quiet           = EXCLUDED.quiet,
    last_seen_at    = now(),
    disabled_at     = NULL,
    disabled_reason = NULL
  RETURNING id INTO v_id;

  -- An account that is no longer signed in here stops getting this phone.
  UPDATE public.push_devices SET disabled_at = now(), disabled_reason = 'replaced'
   WHERE expo_token = p_token AND user_id <> v_uid AND disabled_at IS NULL
     AND NOT user_id = ANY (coalesce(p_keep, '{}'));
  -- The phone's own setting counts for every account on it.
  UPDATE public.push_devices SET permission = v_perm, quiet = coalesce(p_quiet, FALSE)
   WHERE expo_token = p_token AND user_id <> v_uid AND disabled_at IS NULL;

  -- Compatibility mirror (079).
  UPDATE public.profiles SET expo_push_token = NULL
   WHERE expo_push_token = p_token AND id <> v_uid;
  UPDATE public.profiles SET expo_push_token = p_token WHERE id = v_uid;

  RETURN jsonb_build_object('ok', TRUE, 'device_id', v_id);
END;
$$;
REVOKE ALL ON FUNCTION public.register_push_device(TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_push_device(TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, UUID[]) TO authenticated;

-- ── 2. What counted one account per phone ────────────────────────────────────
-- An earlier file may have left its own in this session (it stopped the release of 2026-12-31).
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

-- A broadcast says the same to everyone, so a phone hears it once: for the account used last
-- on it, of those the broadcast is for.
SELECT pg_temp.change('enqueue_broadcast_run', $f$ON d.user_id = a.user_id AND d.disabled_at IS NULL AND d.permission = 'granted'$f$,
  $w$ON d.user_id = a.user_id AND d.disabled_at IS NULL AND d.permission = 'granted'
     AND NOT EXISTS (SELECT 1 FROM public.push_devices o JOIN _bc_audience oa ON oa.user_id = o.user_id
                      WHERE o.expo_token = d.expo_token AND o.disabled_at IS NULL AND o.permission = 'granted'
                        AND (o.last_seen_at, o.id) > (d.last_seen_at, d.id))$w$);
SELECT pg_temp.change('admin_push_device_stats', $f$'active_devices',   (SELECT count(*) FROM$f$, $w$'active_devices',   (SELECT count(DISTINCT expo_token) FROM$w$);

-- ── 3. Reminders ─────────────────────────────────────────────────────────────
SELECT pg_temp.change('notify_people', $f$BETWEEN now() - INTERVAL '60 days' AND now() - INTERVAL '3 hours'$f$,
  $w$BETWEEN now() - INTERVAL '60 days' AND now() - INTERVAL '1 hour'$w$);

-- At night people sleep through it: a broadcast before 6 AM leaves the day free.
SELECT pg_temp.change('notify_people', $f$'heard_today', EXISTS (SELECT 1 FROM public.broadcast_deliveries d WHERE d.user_id = p.id AND d.channel IN ('push', 'email')
                             AND ((d.status IN ('sent', 'delivered') AND d.sent_at >= p.midnight)$f$,
  $w$'heard_today', EXISTS (SELECT 1 FROM public.broadcast_deliveries d WHERE d.user_id = p.id AND d.channel IN ('push', 'email')
                             AND ((d.status IN ('sent', 'delivered') AND d.sent_at >= p.midnight + INTERVAL '6 hours')$w$);
SELECT pg_temp.change('notify_people', $f$m.created_at >= p.midnight AND m.type NOT IN ('profile_view', 'nudge'))$f$,
  $w$m.created_at >= p.midnight AND m.type NOT IN ('profile_view', 'nudge')
                               AND NOT (m.type = 'announcement' AND m.created_at < p.midnight + INTERVAL '6 hours'))$w$);
