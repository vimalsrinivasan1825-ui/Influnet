-- 294: how people answer when we ask for notifications, and quiet iPhones.
--
-- We could count the phones we can reach, but not why the rest are missing: refused,
-- "Not now", or never asked. Each answer is kept from now on. History starts here.
--
-- An iPhone can also take our notifications quietly, without its question: they go
-- straight to the notification list, without a sound or a banner. Such a phone is
-- reachable, so every sender may use it, but it is marked so it can be counted apart.

CREATE TABLE public.push_answers (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  place       TEXT NOT NULL CHECK (place IN ('signup', 'opening', 'verified', 'moment')),
  answer      TEXT NOT NULL CHECK (answer IN ('allowed', 'refused', 'not_now', 'settings')),
  platform    TEXT NOT NULL DEFAULT 'unknown' CHECK (platform IN ('ios', 'android', 'unknown')),
  app_version TEXT CHECK (char_length(app_version) <= 32),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX push_answers_user_idx ON public.push_answers (user_id, created_at DESC);
CREATE INDEX push_answers_time_idx ON public.push_answers (created_at);
-- Written and read by the server only.
ALTER TABLE public.push_answers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_answers FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.push_answers TO service_role;

ALTER TABLE public.push_devices ADD COLUMN IF NOT EXISTS quiet BOOLEAN NOT NULL DEFAULT FALSE;

-- 156's function with p_quiet. A server that does not send it still works.
DROP FUNCTION public.register_push_device(TEXT, TEXT, TEXT, TEXT, TEXT);
CREATE FUNCTION public.register_push_device(
  p_token       TEXT,
  p_platform    TEXT DEFAULT 'unknown',
  p_app_version TEXT DEFAULT NULL,
  p_os_version  TEXT DEFAULT NULL,
  p_permission  TEXT DEFAULT 'granted',
  p_quiet       BOOLEAN DEFAULT FALSE
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_id  UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  IF p_token IS NULL OR length(p_token) < 10 OR length(p_token) > 200 THEN
    RAISE EXCEPTION 'invalid token';
  END IF;

  -- UPSERT by token and REASSIGN the owner: a phone that signed out of one
  -- account and into another must stop receiving the first account's pushes.
  INSERT INTO public.push_devices AS d (user_id, expo_token, platform, app_version, os_version, permission, quiet)
  VALUES (v_uid, p_token,
          CASE WHEN p_platform IN ('ios', 'android') THEN p_platform ELSE 'unknown' END,
          left(p_app_version, 32), left(p_os_version, 32),
          CASE WHEN p_permission IN ('granted', 'denied', 'undetermined') THEN p_permission ELSE 'granted' END,
          coalesce(p_quiet, FALSE))
  ON CONFLICT (expo_token) DO UPDATE SET
    user_id         = EXCLUDED.user_id,
    platform        = CASE WHEN EXCLUDED.platform <> 'unknown' THEN EXCLUDED.platform ELSE d.platform END,
    app_version     = COALESCE(EXCLUDED.app_version, d.app_version),
    os_version      = COALESCE(EXCLUDED.os_version, d.os_version),
    permission      = EXCLUDED.permission,
    quiet           = EXCLUDED.quiet,
    last_seen_at    = now(),
    disabled_at     = NULL,
    disabled_reason = NULL
  RETURNING id INTO v_id;

  -- Compatibility mirror (079). Only for this account; the previous owner of a
  -- reassigned token loses the mirror too.
  UPDATE public.profiles SET expo_push_token = NULL
   WHERE expo_push_token = p_token AND id <> v_uid;
  UPDATE public.profiles SET expo_push_token = p_token WHERE id = v_uid;

  RETURN jsonb_build_object('ok', TRUE, 'device_id', v_id);
END;
$$;
REVOKE ALL ON FUNCTION public.register_push_device(TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_push_device(TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO authenticated;

-- Who joined each day and can be reached now, and how people answered. Test accounts are left out.
CREATE FUNCTION public.admin_push_answers_report(p_from DATE, p_to DATE)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_result JSONB;
BEGIN
  IF NOT public.admin_has_permission('reminders', 'view') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  WITH joined AS (
    SELECT (p.created_at AT TIME ZONE 'Asia/Kolkata')::DATE AS day, p.role, d.loud, d.quiet
    FROM public.profiles p
    CROSS JOIN LATERAL (
      SELECT coalesce(bool_or(NOT x.quiet), FALSE) AS loud, coalesce(bool_and(x.quiet), FALSE) AS quiet
      FROM public.push_devices x WHERE x.user_id = p.id AND x.disabled_at IS NULL AND x.permission = 'granted') d
    WHERE p.role IN ('influencer', 'business_owner') AND NOT coalesce(p.is_test_user, FALSE)
      AND (p.created_at AT TIME ZONE 'Asia/Kolkata')::DATE BETWEEN p_from AND p_to
  ), latest AS (
    -- Their last word in each place, so somebody asked at every opening counts once.
    SELECT DISTINCT ON (a.user_id, a.place) a.place, a.platform, a.answer
    FROM public.push_answers a JOIN public.profiles p ON p.id = a.user_id
    WHERE NOT coalesce(p.is_test_user, FALSE)
      AND (a.created_at AT TIME ZONE 'Asia/Kolkata')::DATE BETWEEN p_from AND p_to
    ORDER BY a.user_id, a.place, a.created_at DESC, a.id DESC
  )
  SELECT jsonb_build_object(
    'joined', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.day DESC) FROM (
      SELECT day, count(*) AS people, count(*) FILTER (WHERE loud) AS loud, count(*) FILTER (WHERE quiet) AS quiet,
             count(*) FILTER (WHERE role = 'business_owner') AS brands, count(*) FILTER (WHERE role = 'business_owner' AND (loud OR quiet)) AS brands_reached
      FROM joined GROUP BY day) x), '[]'),
    'answers', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.place, x.platform) FROM (
      SELECT place, platform, count(*) AS people, count(*) FILTER (WHERE answer = 'allowed') AS allowed, count(*) FILTER (WHERE answer = 'refused') AS refused,
             count(*) FILTER (WHERE answer = 'not_now') AS not_now, count(*) FILTER (WHERE answer = 'settings') AS settings
      FROM latest GROUP BY place, platform) x), '[]')
  ) INTO v_result;
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_push_answers_report(DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_push_answers_report(DATE, DATE) TO authenticated, service_role;

-- Claude may read it like the other reports (265): the list is inside the function.
DO $$
DECLARE src TEXT := pg_get_functiondef('public.mcp_report'::regproc);
BEGIN
  IF src NOT LIKE '%admin_push_answers_report%' THEN
    EXECUTE replace(src, '''admin_push_device_stats'',', '''admin_push_answers_report'', ''admin_push_device_stats'',');
  END IF;
END $$;
