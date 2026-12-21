-- 210: one phone and one browser per account, unless the plan or Influnet says more.
--
-- Every login is an auth.sessions row. account_sessions mirrors it with what
-- auth does not know: is this a phone or a browser, and what the account owner
-- calls it. The API reports each live session through claim_account_session(),
-- which identifies the session from the caller's own signed token — nothing
-- here is taken from the client except a display label and the platform.
--
-- When an account goes over its limit the NEWEST login stays and the oldest is
-- signed out by deleting its auth.sessions row, so its next request is refused
-- by auth itself. (Its current access token can still read the database
-- directly until it expires, at most an hour; every API route refuses at once.)
--
-- Limits, first match wins:
--   1. account_access_grants  what a super admin gave this account
--   2. the Pro numbers        while the account is on Pro
--   3. the standard numbers
--
-- `enforced` starts FALSE: sessions are recorded and listed, nobody is signed
-- out until a super admin switches it on.

CREATE TABLE IF NOT EXISTS public.account_access_settings (
  id           BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  enforced     BOOLEAN NOT NULL DEFAULT FALSE,
  free_mobile  INT NOT NULL DEFAULT 1 CHECK (free_mobile BETWEEN 1 AND 50),
  free_web     INT NOT NULL DEFAULT 1 CHECK (free_web BETWEEN 1 AND 50),
  pro_mobile   INT NOT NULL DEFAULT 3 CHECK (pro_mobile BETWEEN 1 AND 50),
  pro_web      INT NOT NULL DEFAULT 3 CHECK (pro_web BETWEEN 1 AND 50),
  updated_by   UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO public.account_access_settings (id) VALUES (TRUE) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.account_access_grants (
  user_id      UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  mobile_limit INT NOT NULL CHECK (mobile_limit BETWEEN 1 AND 50),
  web_limit    INT NOT NULL CHECK (web_limit BETWEEN 1 AND 50),
  note         TEXT CHECK (note IS NULL OR char_length(note) <= 500),
  expires_at   TIMESTAMPTZ,
  granted_by   UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.account_sessions (
  session_id   UUID PRIMARY KEY,
  user_id      UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  surface      TEXT NOT NULL CHECK (surface IN ('mobile', 'web')),
  platform     TEXT NOT NULL CHECK (platform IN ('ios', 'android', 'web')),
  app_version  TEXT,
  device       TEXT CHECK (device IS NULL OR char_length(device) <= 80),
  label        TEXT CHECK (label IS NULL OR char_length(label) <= 40),
  signed_in_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at     TIMESTAMPTZ,
  end_reason   TEXT CHECK (end_reason IS NULL OR end_reason IN ('replaced', 'removed', 'signed_out'))
);
CREATE INDEX IF NOT EXISTS account_sessions_user_live_idx
  ON public.account_sessions (user_id, surface, signed_in_at DESC) WHERE ended_at IS NULL;

ALTER TABLE public.account_access_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_access_grants   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_sessions        ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_access_settings, public.account_access_grants, public.account_sessions
  FROM anon, authenticated;
GRANT ALL ON public.account_access_settings, public.account_access_grants, public.account_sessions
  TO service_role;

-- ── The limit for one account ──────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.account_login_limits(p_user UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN g.user_id IS NOT NULL THEN jsonb_build_object(
      'mobile', g.mobile_limit, 'web', g.web_limit, 'source', 'granted', 'expires_at', g.expires_at)
    WHEN public.current_tier(p_user) = 'pro' THEN jsonb_build_object(
      'mobile', s.pro_mobile, 'web', s.pro_web, 'source', 'pro', 'expires_at', NULL)
    ELSE jsonb_build_object(
      'mobile', s.free_mobile, 'web', s.free_web, 'source', 'standard', 'expires_at', NULL)
  END || jsonb_build_object('enforced', s.enforced)
  FROM public.account_access_settings s
  LEFT JOIN public.account_access_grants g
    ON g.user_id = p_user AND (g.expires_at IS NULL OR g.expires_at > now());
$$;
REVOKE ALL ON FUNCTION public.account_login_limits(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_login_limits(UUID) TO service_role;

-- Which login registered a phone for push, so ending that login also stops its
-- notifications. A trigger, because the registering RPC (156) is called by every
-- installed app version. Rows from before this fill in when the app next opens.
ALTER TABLE public.push_devices ADD COLUMN IF NOT EXISTS session_id UUID;
CREATE OR REPLACE FUNCTION public.push_device_set_session()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF auth.uid() = NEW.user_id THEN
    NEW.session_id := nullif(auth.jwt() ->> 'session_id', '')::UUID;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS push_device_session ON public.push_devices;
CREATE TRIGGER push_device_session BEFORE INSERT OR UPDATE OF user_id, last_seen_at ON public.push_devices
  FOR EACH ROW EXECUTE FUNCTION public.push_device_set_session();

-- End one session for good. Internal: callers do their own authorisation.
CREATE OR REPLACE FUNCTION public.close_account_session(p_session UUID, p_reason TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.account_sessions SET ended_at = now(), end_reason = p_reason
   WHERE session_id = p_session AND ended_at IS NULL;
  UPDATE public.push_devices SET disabled_at = now(), disabled_reason = 'signed_out'
   WHERE session_id = p_session AND disabled_at IS NULL;
  DELETE FROM auth.sessions WHERE id = p_session;
END;
$$;
REVOKE ALL ON FUNCTION public.close_account_session(UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- ── Called by the API for the caller's own session ─────────────────────────
CREATE OR REPLACE FUNCTION public.claim_account_session(
  p_platform TEXT,
  p_version  TEXT DEFAULT NULL,
  p_device   TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid    UUID := auth.uid();
  v_sid    UUID := nullif(auth.jwt() ->> 'session_id', '')::UUID;
  v_row    public.account_sessions%ROWTYPE;
  v_limits JSONB;
  v_born   TIMESTAMPTZ;
  v_role   TEXT;
  v_old    RECORD;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  IF v_sid IS NULL THEN RETURN jsonb_build_object('ok', TRUE); END IF;

  -- One claim at a time per account, or two logins at once could each see the
  -- other as the older one.
  PERFORM pg_advisory_xact_lock(hashtextextended('account_sessions:' || v_uid::TEXT, 0));

  SELECT * INTO v_row FROM public.account_sessions WHERE session_id = v_sid AND user_id = v_uid;
  IF v_row.ended_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', FALSE, 'reason', v_row.end_reason);
  END IF;

  IF v_row.session_id IS NOT NULL THEN
    UPDATE public.account_sessions SET
      last_seen_at = now(),
      app_version  = coalesce(left(p_version, 32), app_version),
      device       = coalesce(left(p_device, 80), device)
    WHERE session_id = v_sid;
  ELSE
    IF p_platform IS NULL OR p_platform NOT IN ('ios', 'android', 'web') THEN
      RETURN jsonb_build_object('ok', TRUE);
    END IF;
    -- Influnet's own team is not a customer account.
    SELECT role::TEXT INTO v_role FROM public.profiles WHERE id = v_uid;
    IF v_role IS NULL OR v_role = 'admin' THEN RETURN jsonb_build_object('ok', TRUE); END IF;

    SELECT created_at INTO v_born FROM auth.sessions WHERE id = v_sid AND user_id = v_uid;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'signed_out'); END IF;

    INSERT INTO public.account_sessions (session_id, user_id, surface, platform, app_version, device, signed_in_at)
    VALUES (v_sid, v_uid, CASE WHEN p_platform = 'web' THEN 'web' ELSE 'mobile' END, p_platform,
            left(p_version, 32), left(p_device, 80), coalesce(v_born, now()));
    DELETE FROM public.account_sessions WHERE user_id = v_uid AND ended_at < now() - INTERVAL '90 days';
  END IF;

  -- Sessions that signed themselves out do not hold a place.
  UPDATE public.account_sessions a SET ended_at = now(), end_reason = 'signed_out'
   WHERE a.user_id = v_uid AND a.ended_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM auth.sessions s WHERE s.id = a.session_id);

  v_limits := public.account_login_limits(v_uid);
  IF (v_limits ->> 'enforced')::BOOLEAN THEN
    FOR v_old IN
      SELECT session_id FROM (
        SELECT session_id, surface,
               row_number() OVER (PARTITION BY surface ORDER BY signed_in_at DESC, session_id) AS n
        FROM public.account_sessions WHERE user_id = v_uid AND ended_at IS NULL
      ) x
      WHERE n > (v_limits ->> surface)::INT
    LOOP
      PERFORM public.close_account_session(v_old.session_id, 'replaced');
    END LOOP;
    SELECT * INTO v_row FROM public.account_sessions WHERE session_id = v_sid;
    IF v_row.ended_at IS NOT NULL THEN
      RETURN jsonb_build_object('ok', FALSE, 'reason', v_row.end_reason);
    END IF;
  END IF;

  RETURN jsonb_build_object('ok', TRUE);
END;
$$;
REVOKE ALL ON FUNCTION public.claim_account_session(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_account_session(TEXT, TEXT, TEXT) TO authenticated;

-- Why was this session ended? Answered to the API for an already-refused token.
CREATE OR REPLACE FUNCTION public.account_session_end_reason(p_session UUID, p_user UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT end_reason FROM public.account_sessions
  WHERE session_id = p_session AND user_id = p_user AND ended_at IS NOT NULL;
$$;
REVOKE ALL ON FUNCTION public.account_session_end_reason(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_session_end_reason(UUID, UUID) TO service_role;

-- ── The account owner's own view and controls ──────────────────────────────
CREATE OR REPLACE FUNCTION public.my_account_access()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'limits', public.account_login_limits(auth.uid()),
    'sessions', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'session_id', a.session_id, 'surface', a.surface, 'platform', a.platform,
        'app_version', a.app_version, 'device', a.device, 'label', a.label,
        'signed_in_at', a.signed_in_at, 'last_seen_at', a.last_seen_at,
        'is_current', a.session_id::TEXT = (auth.jwt() ->> 'session_id')
      ) ORDER BY a.surface, a.signed_in_at DESC)
      FROM public.account_sessions a
      JOIN auth.sessions s ON s.id = a.session_id
      WHERE a.user_id = auth.uid() AND a.ended_at IS NULL), '[]'::jsonb))
  WHERE auth.uid() IS NOT NULL;
$$;
REVOKE ALL ON FUNCTION public.my_account_access() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_account_access() TO authenticated;

CREATE OR REPLACE FUNCTION public.rename_account_session(p_session UUID, p_label TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.account_sessions SET label = nullif(left(btrim(coalesce(p_label, '')), 40), '')
   WHERE session_id = p_session AND user_id = auth.uid() AND ended_at IS NULL;
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.rename_account_session(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rename_account_session(UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.end_account_session(p_session UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM 1 FROM public.account_sessions
   WHERE session_id = p_session AND user_id = auth.uid() AND ended_at IS NULL;
  IF NOT FOUND THEN RETURN FALSE; END IF;
  PERFORM public.close_account_session(p_session, 'removed');
  RETURN TRUE;
END;
$$;
REVOKE ALL ON FUNCTION public.end_account_session(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.end_account_session(UUID) TO authenticated;

-- ── Admin console: Access section ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_account_access(
  p_search TEXT DEFAULT NULL,
  p_filter TEXT DEFAULT NULL,   -- granted | over
  p_limit  INT DEFAULT 50,
  p_offset INT DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit  INT := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset INT := greatest(coalesce(p_offset, 0), 0);
  v_q      TEXT := nullif(lower(btrim(coalesce(p_search, ''))), '');
  v_result JSONB;
BEGIN
  IF NOT public.admin_has_permission('access', 'view') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  WITH live AS (
    SELECT a.user_id,
           count(*) FILTER (WHERE a.surface = 'mobile') AS mobile_used,
           count(*) FILTER (WHERE a.surface = 'web')    AS web_used,
           max(a.last_seen_at) AS last_seen_at
    FROM public.account_sessions a
    JOIN auth.sessions s ON s.id = a.session_id
    WHERE a.ended_at IS NULL GROUP BY 1
  ),
  base AS (
    SELECT p.id AS user_id, p.name, p.email, p.role::TEXT AS role,
           coalesce(l.mobile_used, 0) AS mobile_used, coalesce(l.web_used, 0) AS web_used,
           l.last_seen_at, g.note, g.expires_at, (g.user_id IS NOT NULL) AS granted,
           public.account_login_limits(p.id) AS lim
    FROM public.profiles p
    LEFT JOIN live l ON l.user_id = p.id
    LEFT JOIN public.account_access_grants g ON g.user_id = p.id
    WHERE p.role::TEXT <> 'admin'
      AND (v_q IS NOT NULL OR l.user_id IS NOT NULL OR g.user_id IS NOT NULL)
      AND (v_q IS NULL OR lower(coalesce(p.name, '')) LIKE '%' || v_q || '%'
                       OR lower(coalesce(p.email, '')) LIKE '%' || v_q || '%')
  ),
  marked AS (
    SELECT *, (mobile_used > (lim ->> 'mobile')::INT OR web_used > (lim ->> 'web')::INT) AS over_limit
    FROM base
  ),
  filtered AS (
    SELECT * FROM marked
    WHERE p_filter IS NULL OR (p_filter = 'granted' AND granted) OR (p_filter = 'over' AND over_limit)
  )
  SELECT jsonb_build_object(
    'settings', (SELECT to_jsonb(s) - 'id' - 'updated_by' FROM public.account_access_settings s),
    'summary', jsonb_build_object(
      'accounts_signed_in', (SELECT count(*) FROM live),
      'phones',   (SELECT coalesce(sum(mobile_used), 0) FROM live),
      'browsers', (SELECT coalesce(sum(web_used), 0) FROM live),
      'over_limit', (SELECT count(*) FROM marked WHERE over_limit),
      'granted',  (SELECT count(*) FROM public.account_access_grants WHERE expires_at IS NULL OR expires_at > now()),
      'signed_out_7d', (SELECT count(*) FROM public.account_sessions
                         WHERE end_reason = 'replaced' AND ended_at > now() - INTERVAL '7 days')),
    'total', (SELECT count(*) FROM filtered),
    'rows', coalesce((SELECT jsonb_agg(
               (to_jsonb(f) - 'lim') || jsonb_build_object(
                 'mobile_limit', (f.lim ->> 'mobile')::INT, 'web_limit', (f.lim ->> 'web')::INT,
                 'source', f.lim ->> 'source',
                 'sessions', coalesce((SELECT jsonb_agg(jsonb_build_object(
                    'session_id', a.session_id, 'platform', a.platform, 'device_name', a.device,
                    'label', a.label, 'last_seen_at', a.last_seen_at) ORDER BY a.surface, a.signed_in_at DESC)
                    FROM public.account_sessions a JOIN auth.sessions s ON s.id = a.session_id
                    WHERE a.user_id = f.user_id AND a.ended_at IS NULL), '[]'::jsonb))
               ORDER BY f.over_limit DESC, f.last_seen_at DESC NULLS LAST, f.user_id)
             FROM (SELECT * FROM filtered ORDER BY over_limit DESC, last_seen_at DESC NULLS LAST, user_id
                   LIMIT v_limit OFFSET v_offset) f), '[]'::jsonb)
  ) INTO v_result;
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_account_access(TEXT, TEXT, INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_account_access(TEXT, TEXT, INT, INT) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_end_account_session(p_session UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_user UUID;
BEGIN
  IF NOT public.admin_has_permission('access', 'manage') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  SELECT user_id INTO v_user FROM public.account_sessions WHERE session_id = p_session AND ended_at IS NULL;
  IF v_user IS NULL THEN RETURN NULL; END IF;
  PERFORM public.close_account_session(p_session, 'removed');
  RETURN v_user;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_end_account_session(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_end_account_session(UUID) TO authenticated;
