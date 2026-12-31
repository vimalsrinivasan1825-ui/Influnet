-- Migration 266: the owner's control room (/dashboard/admin/control)
--
-- One person sees everything that is going on, and can sign any admin out.
--
--   console_owner      who that person is. ONE row at most. Chosen here when there
--                      is exactly one super admin, otherwise with
--                      scripts/create-admin.mjs --owner. No page can change it.
--   admin_activity     which console page each admin sign-in was on, per minute
--   traffic_minutes    how many requests the server answered, per minute and kind
--   is_admin()         also needs the sign-in to still exist, so signing an admin
--                      out works at once. Before, their key could still read the
--                      database directly for up to an hour.
--
-- Claude (265) now belongs to the owner too, not to every super admin.

SET LOCAL lock_timeout = '5s';

-- ── The owner ────────────────────────────────────────────────────────────────
CREATE TABLE public.console_owner (
  id      BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  user_id UUID NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  set_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.console_owner (user_id)
SELECT p.id FROM public.profiles p
 WHERE p.role = 'admin' AND p.is_super_admin
   AND (SELECT count(*) FROM public.profiles x WHERE x.role = 'admin' AND x.is_super_admin) = 1;

CREATE FUNCTION public.is_console_owner(p_user UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.console_owner o JOIN public.profiles p ON p.id = o.user_id
     WHERE o.user_id = p_user AND p.role = 'admin' AND p.is_super_admin);
$$;

-- For scripts/create-admin.mjs --owner.
CREATE FUNCTION public.set_console_owner(p_user UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user AND role = 'admin' AND is_super_admin) THEN
    RAISE EXCEPTION 'the owner must be a super admin';
  END IF;
  INSERT INTO public.console_owner (user_id) VALUES (p_user)
  ON CONFLICT (id) DO UPDATE SET user_id = excluded.user_id, set_at = now();
  -- What the last owner had connected does not pass to the next one.
  UPDATE public.mcp_connections SET ended_at = now(), ended_reason = 'removed'
   WHERE ended_at IS NULL AND user_id <> p_user;
  INSERT INTO public.admin_audit_log (actor_id, action, target_id, target_type)
  VALUES (NULL, 'console_owner_set', p_user, 'user');
END;
$$;

CREATE OR REPLACE FUNCTION public.mcp_person_ok(p_user UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT (SELECT s.enabled FROM public.mcp_settings s)
     AND public.is_console_owner(p_user)
     AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_user AND (u.banned_until IS NULL OR u.banned_until < now()))
     AND EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = p_user AND f.status = 'verified');
$$;

-- As in 176, and nobody manages the owner from the Team page.
CREATE OR REPLACE FUNCTION public.admin_can_manage(p_actor UUID, p_target UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_actor IS DISTINCT FROM p_target
     AND NOT public.is_console_owner(p_target)
     AND EXISTS (SELECT 1 FROM public.admin_members t WHERE t.user_id = p_target)
     AND CASE coalesce(public.admin_tier_rank(p_actor), 0)
       WHEN 3 THEN true
       WHEN 2 THEN EXISTS (
         SELECT 1
           FROM public.admin_members t
           JOIN public.admin_members a ON a.user_id = p_actor
          WHERE t.user_id = p_target
            AND t.tier = 'staff'
            AND t.created_by = p_actor
            AND public.admin_level_rank(a.permissions ->> 'team') = 2
       )
       ELSE false
     END;
$$;

-- ── Signed out means signed out ──────────────────────────────────────────────
-- As in 264, plus the last condition. A Supabase token always names its sign-in;
-- only mcp_report() (265) states a person without one.
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
     WHERE p.id = auth.uid()
       AND p.role = 'admin'
       AND NOT EXISTS (
         SELECT 1 FROM public.admin_members m
          WHERE m.user_id = p.id AND m.disabled_at IS NOT NULL
       )
       AND (
         coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
         OR NOT EXISTS (
           SELECT 1 FROM auth.mfa_factors f
            WHERE f.user_id = p.id AND f.status = 'verified'
         )
       )
       AND (
         nullif(auth.jwt() ->> 'session_id', '') IS NULL
         OR EXISTS (
           SELECT 1 FROM auth.sessions s
            WHERE s.id = (auth.jwt() ->> 'session_id')::uuid AND s.user_id = p.id
         )
       )
  );
$$;

-- ── What is going on ─────────────────────────────────────────────────────────
-- Both are added up in memory and written every 15 seconds (lib/traffic-log.ts).
-- Numbers only: no address, no customer, no query.
CREATE TABLE public.admin_activity (
  minute     TIMESTAMPTZ NOT NULL,
  session_id UUID NOT NULL,
  user_id    UUID NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  page       TEXT NOT NULL CHECK (char_length(page) <= 120),
  requests   INT NOT NULL,
  PRIMARY KEY (session_id, minute, page)
);
CREATE INDEX admin_activity_minute_idx ON public.admin_activity (minute);

CREATE TABLE public.traffic_minutes (
  minute   TIMESTAMPTZ NOT NULL,
  kind     TEXT NOT NULL CHECK (kind IN ('website', 'phone_website', 'api_ios', 'api_android', 'api_web', 'api_other', 'admin', 'claude', 'server_error')),
  requests INT NOT NULL,
  PRIMARY KEY (minute, kind)
);

CREATE FUNCTION public.record_traffic(p_traffic JSONB, p_admin JSONB)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.traffic_minutes (minute, kind, requests)
  SELECT r.minute, r.kind, r.requests
    FROM jsonb_to_recordset(p_traffic) r(minute TIMESTAMPTZ, kind TEXT, requests INT)
   ORDER BY 1, 2
  ON CONFLICT (minute, kind) DO UPDATE SET requests = traffic_minutes.requests + excluded.requests;

  INSERT INTO public.admin_activity (minute, session_id, user_id, page, requests)
  SELECT r.minute, r.session_id, r.user_id, r.page, r.requests
    FROM jsonb_to_recordset(p_admin) r(minute TIMESTAMPTZ, session_id UUID, user_id UUID, page TEXT, requests INT)
    JOIN public.profiles p ON p.id = r.user_id
   ORDER BY 2, 1, 4
  ON CONFLICT (session_id, minute, page) DO UPDATE SET requests = admin_activity.requests + excluded.requests;

  DELETE FROM public.traffic_minutes WHERE minute < now() - interval '30 days';
  DELETE FROM public.admin_activity  WHERE minute < now() - interval '30 days';
END;
$$;

-- Requests by time, and who is using the app right now. p_hours: 1, 24 or 168.
CREATE FUNCTION public.owner_traffic(p_hours INT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH win AS (
    SELECT least(greatest(p_hours, 1), 720) AS hours,
           CASE WHEN p_hours <= 1 THEN interval '1 minute' WHEN p_hours <= 24 THEN interval '1 hour' ELSE interval '1 day' END AS step
  ), slots AS (
    SELECT g AS at, g + win.step AS until
      FROM win, generate_series(
        date_bin(win.step, now() - make_interval(hours => win.hours) + win.step, timestamptz '2020-01-01 00:00+05:30'),
        now(), win.step) g
  ), mine AS (
    SELECT t.* FROM public.traffic_minutes t WHERE t.minute >= (SELECT min(at) FROM slots)
  )
  SELECT jsonb_build_object(
    'series', (SELECT jsonb_agg(jsonb_build_object('at', x.at, 'requests', x.requests, 'errors', x.errors) ORDER BY x.at)
                 FROM (SELECT s.at,
                              coalesce(sum(m.requests) FILTER (WHERE m.kind <> 'server_error'), 0) AS requests,
                              coalesce(sum(m.requests) FILTER (WHERE m.kind = 'server_error'), 0) AS errors
                         FROM slots s LEFT JOIN mine m ON m.minute >= s.at AND m.minute < s.until GROUP BY s.at) x),
    'kinds', (SELECT coalesce(jsonb_object_agg(k.kind, k.n), '{}'::jsonb)
                FROM (SELECT kind, sum(requests) AS n FROM mine GROUP BY kind) k),
    'since', (SELECT min(minute) FROM public.traffic_minutes),
    'people', (SELECT jsonb_build_object(
        'signed_in', count(*),
        'last_hour', count(DISTINCT a.user_id) FILTER (WHERE a.last_seen_at > now() - interval '1 hour'),
        'ios', count(*) FILTER (WHERE a.platform = 'ios'),
        'android', count(*) FILTER (WHERE a.platform = 'android'),
        'web', count(*) FILTER (WHERE a.platform = 'web'))
      FROM public.account_sessions a JOIN auth.sessions s ON s.id = a.session_id WHERE a.ended_at IS NULL),
    'database_bytes', pg_database_size(current_database()),
    'database_connections', (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()));
$$;

-- Every admin sign-in that still works.
CREATE FUNCTION public.owner_admin_sessions()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.last_seen_at DESC), '[]'::jsonb) FROM (
    SELECT s.id AS session_id, p.id AS user_id, p.name, p.email::text AS email,
           CASE WHEN public.is_console_owner(p.id) THEN 'owner'
                WHEN p.is_super_admin THEN 'super' ELSE coalesce(m.tier, 'admin') END AS tier,
           (s.aal::text = 'aal2') AS two_step, s.user_agent, host(s.ip) AS ip, s.created_at,
           greatest(s.created_at, s.refreshed_at AT TIME ZONE 'UTC', a.last_at) AS last_seen_at,
           coalesce(a.minutes_today, 0) AS minutes_today, coalesce(a.minutes, 0) AS minutes,
           coalesce(a.requests, 0) AS requests, coalesce(pg.pages, '[]'::jsonb) AS pages
      FROM auth.sessions s
      JOIN public.profiles p ON p.id = s.user_id AND p.role = 'admin'
      LEFT JOIN public.admin_members m ON m.user_id = p.id
      LEFT JOIN LATERAL (
        SELECT max(v.minute) AS last_at, sum(v.requests) AS requests, count(DISTINCT v.minute) AS minutes,
               count(DISTINCT v.minute) FILTER (WHERE (v.minute AT TIME ZONE 'Asia/Kolkata')::date = (now() AT TIME ZONE 'Asia/Kolkata')::date) AS minutes_today
          FROM public.admin_activity v WHERE v.session_id = s.id) a ON true
      LEFT JOIN LATERAL (
        SELECT jsonb_agg(jsonb_build_object('page', q.page, 'minutes', q.minutes, 'requests', q.requests, 'last_at', q.last_at) ORDER BY q.last_at DESC) AS pages
          FROM (SELECT v.page, count(*) AS minutes, sum(v.requests) AS requests, max(v.minute) AS last_at
                  FROM public.admin_activity v WHERE v.session_id = s.id GROUP BY v.page ORDER BY 4 DESC LIMIT 40) q) pg ON true
     WHERE s.not_after IS NULL OR s.not_after > now()) x;
$$;

-- Ends admin sign-ins only. A customer's login is not the owner's to end here.
CREATE FUNCTION public.owner_end_admin_sessions(p_sessions UUID[])
RETURNS INT LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH gone AS (
    DELETE FROM auth.sessions s USING public.profiles p
     WHERE s.id = ANY (p_sessions) AND p.id = s.user_id AND p.role = 'admin' RETURNING s.id)
  SELECT count(*)::int FROM gone;
$$;

DO $$
DECLARE t TEXT; f TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['console_owner', 'admin_activity', 'traffic_minutes'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated, service_role', t);
  END LOOP;
  FOREACH f IN ARRAY ARRAY['is_console_owner(uuid)', 'set_console_owner(uuid)', 'record_traffic(jsonb, jsonb)',
      'owner_traffic(int)', 'owner_admin_sessions()', 'owner_end_admin_sessions(uuid[])'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;
