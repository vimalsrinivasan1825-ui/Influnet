-- Migration 272: the owner's login is private
--
-- One account, the console owner (266), holds everything plus the technical pages.
-- Every other admin, super admins included, must not see that it exists. The audit
-- log stays complete: rows are hidden from other people, never skipped or changed.
--
--   1. The owner is chosen by hand only. 266 picked the only super admin by itself,
--      which on the live database could be a shared account. Undone here.
--   2. The owner needs the authenticator app for everything, not only the control room.
--   3. The technical sections ('developer', and now the error log) are the owner's.
--   4. What other admins read, directly or through a report, leaves the owner out.
--
-- app_private is not served by PostgREST, so nobody can ask it who the owner is.

SET LOCAL lock_timeout = '5s';

-- ── 1. Chosen by hand only ───────────────────────────────────────────────────
-- set_console_owner() writes 'console_owner_set'. 266's own pick wrote nothing.
DELETE FROM public.console_owner o
 WHERE NOT EXISTS (SELECT 1 FROM public.admin_audit_log l
                    WHERE l.action = 'console_owner_set' AND l.target_id = o.user_id);

-- As in 266, and the owner's own use of the console is not customer activity.
CREATE OR REPLACE FUNCTION public.set_console_owner(p_user UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user AND role = 'admin' AND is_super_admin) THEN
    RAISE EXCEPTION 'the owner must be a super admin';
  END IF;
  INSERT INTO public.console_owner (user_id) VALUES (p_user)
  ON CONFLICT (id) DO UPDATE SET user_id = excluded.user_id, set_at = now();
  UPDATE public.mcp_connections SET ended_at = now(), ended_reason = 'removed'
   WHERE ended_at IS NULL AND user_id <> p_user;
  DELETE FROM public.user_daily_activity WHERE user_id = p_user;
  INSERT INTO public.admin_audit_log (actor_id, action, target_id, target_type)
  VALUES (NULL, 'console_owner_set', p_user, 'user');
END;
$$;

-- ── Who is hidden from the person asking ─────────────────────────────────────
-- The owner's id, or an id nobody has when the owner is asking, when there is no
-- owner, and when the server itself is asking (it hides on the way out, lib/api.ts).
CREATE FUNCTION app_private.hidden_admin()
RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(
    (SELECT o.user_id FROM public.console_owner o WHERE auth.uid() IS NOT NULL AND o.user_id <> auth.uid()),
    '00000000-0000-0000-0000-000000000000'::uuid);
$$;
REVOKE ALL ON FUNCTION app_private.hidden_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.hidden_admin() TO authenticated, service_role;

CREATE FUNCTION app_private.owner_is_asking()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_console_owner(auth.uid());
$$;
REVOKE ALL ON FUNCTION app_private.owner_is_asking() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.owner_is_asking() TO authenticated, service_role;

-- Names for "added by" columns. The owner's changes read "Influnet team".
CREATE VIEW app_private.member_names AS
SELECT p.id, CASE WHEN p.id = (SELECT app_private.hidden_admin()) THEN 'Influnet team' ELSE p.name END AS name
  FROM public.profiles p;
REVOKE ALL ON app_private.member_names FROM PUBLIC, anon, authenticated, service_role;

-- A report without the owner's id or email anywhere in it.
CREATE FUNCTION app_private.without_owner(p JSONB)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id    UUID := app_private.hidden_admin();
  v_email TEXT;
  t       TEXT;
BEGIN
  SELECT email INTO v_email FROM public.profiles WHERE id = v_id;
  IF NOT FOUND THEN RETURN p; END IF;
  t := replace(p::text, to_json(v_id)::text, 'null');
  IF v_email IS NOT NULL THEN t := replace(t, to_json(v_email)::text, 'null'); END IF;
  RETURN t::jsonb;
END;
$$;
REVOKE ALL ON FUNCTION app_private.without_owner(JSONB) FROM PUBLIC, anon, authenticated;

-- ── 2. The authenticator app, always ─────────────────────────────────────────
-- As in 266, plus: for the owner, "no factor set up yet" is not a way in.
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
         OR (NOT EXISTS (
               SELECT 1 FROM auth.mfa_factors f
                WHERE f.user_id = p.id AND f.status = 'verified')
             AND NOT EXISTS (SELECT 1 FROM public.console_owner o WHERE o.user_id = p.id))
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

-- ── 3. Technical sections belong to the owner ────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_has_permission(p_section TEXT, p_level TEXT DEFAULT 'view')
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN NOT public.is_admin() THEN false
    WHEN p_section IN ('developer', 'errors') THEN public.is_console_owner(auth.uid())
    WHEN (SELECT p.is_super_admin FROM public.profiles p WHERE p.id = auth.uid()) THEN true
    ELSE EXISTS (
      SELECT 1 FROM public.admin_members m
       WHERE m.user_id = auth.uid()
         AND public.admin_level_rank(m.permissions ->> p_section) >= public.admin_level_rank(p_level)
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.admin_delegable_modules()
RETURNS TEXT[] LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT ARRAY[
    'overview', 'calls', 'ad_spend', 'manual_payments',
    'founder', 'activity', 'analytics', 'customers', 'app_activity',
    'campaigns', 'projects', 'requests', 'marketplace',
    'payments', 'subscribers',
    'broadcasts', 'reminders', 'leads', 'early_access', 'events', 'level_up', 'first_collab',
    'approvals', 'users', 'access', 'support', 'moderation', 'feedback',
    'report_builder', 'otp',
    'team'
  ]::TEXT[];
$$;
UPDATE public.admin_members SET permissions = permissions - 'errors' WHERE permissions ? 'errors';

-- ── 4a. Rows read directly ───────────────────────────────────────────────────
DROP POLICY profiles_select_admin ON public.profiles;
CREATE POLICY profiles_select_admin ON public.profiles FOR SELECT TO authenticated
  USING ((SELECT public.admin_has_permission('users', 'view')) AND id <> (SELECT app_private.hidden_admin()));

-- What only the owner can do is hidden by name as well: a row written before this
-- account became the owner, or after another one took over, says the same thing.
CREATE FUNCTION app_private.owner_action(p_action TEXT)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE AS $$
  SELECT p_action LIKE 'mcp\_%' OR p_action LIKE 'scheduled\_job\_%'
      OR p_action IN ('console_owner_set', 'admin_sessions_ended', 'service_plan_changed',
                      'email_test_sent', 'email_settings_changed', 'issue_created', 'issue_updated', 'issue_deleted');
$$;
GRANT EXECUTE ON FUNCTION app_private.owner_action(TEXT) TO authenticated, service_role;

DROP POLICY admin_audit_log_select ON public.admin_audit_log;
CREATE POLICY admin_audit_log_select ON public.admin_audit_log FOR SELECT TO authenticated
  USING ((SELECT public.admin_has_permission('team', 'view'))
    AND ((SELECT app_private.owner_is_asking())
      OR (actor_id IS DISTINCT FROM (SELECT app_private.hidden_admin())
          AND target_id IS DISTINCT FROM (SELECT app_private.hidden_admin())
          AND NOT app_private.owner_action(action))));

-- Who answered is for the console only, where the owner's name is left out.
-- A column added to one of these tables later needs its own grant.
DO $$
DECLARE r RECORD; cols TEXT;
BEGIN
  FOR r IN SELECT * FROM (VALUES ('support_tickets', 'assigned_to'), ('ticket_messages', 'author_id'),
                                 ('subscriptions', 'granted_by'), ('subscription_requests', 'handled_by'),
                                 ('verification_checks', 'decided_by')) v(tab, col) LOOP
    SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) INTO cols FROM pg_attribute
     WHERE attrelid = format('public.%I', r.tab)::regclass AND attnum > 0 AND NOT attisdropped AND attname <> r.col;
    EXECUTE format('REVOKE SELECT ON public.%I FROM anon, authenticated', r.tab);
    EXECUTE format('GRANT SELECT (%s) ON public.%I TO authenticated', cols, r.tab);
  END LOOP;
END $$;

-- ── 4b. Reports ──────────────────────────────────────────────────────────────
-- Each function as it stands, with only the line named here changed. A line that is
-- not there exactly once stops the migration instead of quietly missing one.
-- Replacing one of these later: keep app_private.member_names and without_owner().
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

DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('admin_ad_spend_report',        'p', 'a.created_by'),
    ('admin_broadcast_detail',       'p', 'b.created_by'),
    ('admin_broadcast_detail',       'ap', 'b.approved_by'),
    ('admin_broadcasts',             'cb', 'b.created_by'),
    ('admin_calls_report',           'b', 'c.called_by'),
    ('admin_crm_leads',              'o', 'f.owner_id'),
    ('admin_first_collab_report',    'owner', 'fu.assigned_to'),
    ('admin_level_up_history',       'a', 's.revoked_by'),
    ('admin_manual_payments_report', 'r', 'm.recorded_by')) v(fn, al, col) LOOP
    PERFORM pg_temp.change(r.fn, format('LEFT JOIN public.profiles %s ON %s.id = %s', r.al, r.al, r.col),
                                 format('LEFT JOIN app_private.member_names %s ON %s.id = %s', r.al, r.al, r.col));
  END LOOP;
  FOR r IN SELECT unnest(ARRAY['admin_ad_spend_report', 'admin_broadcast_detail', 'admin_broadcasts', 'admin_calls_report',
                               'admin_crm_leads', 'admin_first_collab_report', 'admin_manual_payments_report']) AS fn LOOP
    PERFORM pg_temp.change(r.fn, 'RETURN v_result;', 'RETURN app_private.without_owner(v_result);');
  END LOOP;

  PERFORM pg_temp.change('first_collab_team', 'WHERE p.role = ''admin''',
    'WHERE p.role = ''admin'' AND p.id <> (SELECT app_private.hidden_admin())');
  PERFORM pg_temp.change('first_collab_contact_log', 'public.profiles p ON p.id = a.called_by', 'app_private.member_names p ON p.id = a.called_by');
  PERFORM pg_temp.change('first_collab_contact_log', 'public.profiles p ON p.id = c.made_by', 'app_private.member_names p ON p.id = c.made_by');

  -- What was done to an account stays in its history; who did it does not name the owner.
  PERFORM pg_temp.change('admin_get_user_journey', 'CASE WHEN v_team THEN al.ip_address END',
    'CASE WHEN v_team AND al.actor_id IS DISTINCT FROM app_private.hidden_admin() THEN al.ip_address END');
  PERFORM pg_temp.change('admin_get_user_journey', 'CASE WHEN v_team THEN al.actor_email END',
    'CASE WHEN v_team AND al.actor_id IS DISTINCT FROM app_private.hidden_admin() THEN al.actor_email END');
  PERFORM pg_temp.change('admin_get_user_journey', 'AND (al.action <> ''user_viewed'' OR v_team)',
    'AND (al.action <> ''user_viewed'' OR (v_team AND al.actor_id IS DISTINCT FROM app_private.hidden_admin()))');

  PERFORM pg_temp.change('get_platform_activity', E'FROM events e\n  WHERE e.at IS NOT NULL',
    E'FROM events e\n  WHERE e.at IS NOT NULL AND e.actor_id IS DISTINCT FROM (SELECT app_private.hidden_admin())');
  PERFORM pg_temp.change('get_platform_pulse', 'FROM public.profiles WHERE created_at >= v_since)',
    'FROM public.profiles WHERE created_at >= v_since AND role <> ''admin'')');

  -- "People active today" lists names. Admin use has its own record (admin_activity).
  PERFORM pg_temp.change('touch_activity', 'IF v_uid IS NULL THEN',
    'IF v_uid IS NULL OR EXISTS (SELECT 1 FROM public.console_owner o WHERE o.user_id = v_uid) THEN');
END $$;
DROP FUNCTION pg_temp.change(TEXT, TEXT, TEXT);

-- Who to leave out of the console's own lists. The service key only.
CREATE OR REPLACE FUNCTION public.console_owner_identity()
RETURNS TABLE (id uuid, email text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT o.user_id, u.email::text FROM public.console_owner o JOIN auth.users u ON u.id = o.user_id $$;
REVOKE ALL ON FUNCTION public.console_owner_identity() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.console_owner_identity() TO service_role;
