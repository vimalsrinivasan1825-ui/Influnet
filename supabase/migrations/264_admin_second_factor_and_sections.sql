-- Migration 264: two admin rules the database did not enforce (audit 2026-12-31)
--
-- 1. Two-factor was only checked in the API. withAdmin refuses an admin who has
--    an authenticator app but signed in with the password alone. The database
--    did not: with that same password-only token, calling an admin_* function
--    directly through PostgREST returned every customer's email and phone. The
--    password was enough after all. is_admin() now asks for the second factor
--    too, so every admin function and policy built on it does.
--
--    An admin who has NOT set up an authenticator is unaffected here, exactly
--    as in the API (ADMIN_REQUIRE_MFA decides about them).
--
-- 2. Sections were only checked in the API for TABLES. Migration 196 moved the
--    functions to admin_has_permission(), but the row policies still said
--    is_admin(): a staff member holding only Feedback (view) could read the
--    audit log, support threads and reports, and delete requests and projects,
--    directly and without an audit entry.

-- ── 1. Second factor ─────────────────────────────────────────────────────────
-- is_admin() sits under the policies of almost every table. If this role cannot
-- read auth.mfa_factors the function would fail for everybody, so stop here.
DO $$
BEGIN
  IF NOT has_table_privilege(current_user, 'auth.mfa_factors', 'SELECT') THEN
    RAISE EXCEPTION '264: % cannot read auth.mfa_factors; is_admin() was left unchanged', current_user;
  END IF;
END $$;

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
  );
$$;

-- ── 2. Sections on table policies ────────────────────────────────────────────
-- No console screen reads or writes these tables as the caller (the routes use
-- the service role after withAdmin), so this closes the side door only.
-- 'developer' is not a grantable section: only a super admin passes it.
ALTER POLICY admin_audit_log_select ON public.admin_audit_log
  USING ((SELECT public.admin_has_permission('team', 'view')));

ALTER POLICY admin_issues_select ON public.admin_issues
  USING ((SELECT public.admin_has_permission('developer', 'view')));
ALTER POLICY admin_issues_insert ON public.admin_issues
  WITH CHECK ((SELECT public.admin_has_permission('developer', 'manage')));
ALTER POLICY admin_issues_update ON public.admin_issues
  USING ((SELECT public.admin_has_permission('developer', 'manage')))
  WITH CHECK ((SELECT public.admin_has_permission('developer', 'manage')));
ALTER POLICY admin_issues_delete ON public.admin_issues
  USING ((SELECT public.admin_has_permission('developer', 'manage')));
ALTER POLICY rate_limit_stats_select ON public.rate_limit_stats
  USING ((SELECT public.admin_has_permission('developer', 'view')));

ALTER POLICY business_profiles_update_admin ON public.business_profiles
  USING ((SELECT public.admin_has_permission('approvals', 'manage')))
  WITH CHECK ((SELECT public.admin_has_permission('approvals', 'manage')));

ALTER POLICY campaign_projects_select_admin ON public.campaign_projects
  USING ((SELECT public.admin_has_permission('projects', 'view')));
ALTER POLICY campaign_projects_delete_admin ON public.campaign_projects
  USING ((SELECT public.admin_has_permission('projects', 'manage')));

ALTER POLICY collab_requests_select_admin ON public.collab_requests
  USING ((SELECT public.admin_has_permission('requests', 'view')));
ALTER POLICY collab_requests_update_admin ON public.collab_requests
  USING ((SELECT public.admin_has_permission('requests', 'manage')))
  WITH CHECK ((SELECT public.admin_has_permission('requests', 'manage')));
ALTER POLICY collab_requests_delete_admin ON public.collab_requests
  USING ((SELECT public.admin_has_permission('requests', 'manage')));

ALTER POLICY profiles_select_admin ON public.profiles
  USING ((SELECT public.admin_has_permission('users', 'view')));

ALTER POLICY product_feedback_select ON public.product_feedback
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.admin_has_permission('feedback', 'view')));
ALTER POLICY product_feedback_update_admin ON public.product_feedback
  USING ((SELECT public.admin_has_permission('feedback', 'manage')))
  WITH CHECK ((SELECT public.admin_has_permission('feedback', 'manage')));

ALTER POLICY support_tickets_select_own ON public.support_tickets
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.admin_has_permission('support', 'view')));
ALTER POLICY support_tickets_update ON public.support_tickets
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.admin_has_permission('support', 'manage')))
  WITH CHECK (user_id = (SELECT auth.uid()) OR (SELECT public.admin_has_permission('support', 'manage')));
ALTER POLICY ticket_messages_select ON public.ticket_messages
  USING (
    (SELECT public.admin_has_permission('support', 'view'))
    OR (internal = false AND EXISTS (
      SELECT 1 FROM public.support_tickets t
       WHERE t.id = ticket_messages.ticket_id AND t.user_id = (SELECT auth.uid())))
  );
ALTER POLICY ticket_messages_insert ON public.ticket_messages
  WITH CHECK (
    author_id = (SELECT auth.uid())
    AND (
      (SELECT public.admin_has_permission('support', 'manage'))
      OR (internal = false AND from_admin = false AND EXISTS (
        SELECT 1 FROM public.support_tickets t
         WHERE t.id = ticket_messages.ticket_id AND t.user_id = (SELECT auth.uid())))
    )
  );

ALTER POLICY user_reports_select_own ON public.user_reports
  USING (reporter_id = (SELECT auth.uid()) OR (SELECT public.admin_has_permission('moderation', 'view')));
ALTER POLICY user_reports_update_admin ON public.user_reports
  USING ((SELECT public.admin_has_permission('moderation', 'manage')))
  WITH CHECK ((SELECT public.admin_has_permission('moderation', 'manage')));
ALTER POLICY user_blocks_select_own ON public.user_blocks
  USING (blocker_id = (SELECT auth.uid()) OR (SELECT public.admin_has_permission('moderation', 'view')));

ALTER POLICY email_domain_claims_select_own ON public.email_domain_claims
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.admin_has_permission('approvals', 'view')));
ALTER POLICY social_claims_select_own ON public.social_account_claims
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.admin_has_permission('approvals', 'view')));
ALTER POLICY verification_checks_select_own ON public.verification_checks
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.admin_has_permission('approvals', 'view')));
ALTER POLICY verification_jobs_select_own ON public.verification_jobs
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.admin_has_permission('approvals', 'view')));

-- ── The six older reports 196 did not cover ──────────────────────────────────
-- Same body, one guard swapped. Fails loudly if a body no longer has the guard.
DO $$
DECLARE
  f    RECORD;
  def  TEXT;
  done TEXT;
BEGIN
  FOR f IN SELECT * FROM (VALUES
    ('get_admin_engagement_stats', 'analytics'),
    ('get_admin_funnel',           'analytics'),
    ('get_admin_growth_series',    'analytics'),
    ('get_admin_support_stats',    'support'),
    ('get_platform_activity',      'activity'),
    ('get_platform_pulse',         'activity')
  ) AS t(name, section) LOOP
    SELECT pg_get_functiondef(p.oid) INTO STRICT def
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = f.name;
    done := regexp_replace(def, '(public\.)?is_admin\(\)',
                           format('public.admin_has_permission(%L, %L)', f.section, 'view'), 'g');
    IF done = def AND def !~ 'admin_has_permission' THEN
      RAISE EXCEPTION '264: % has no is_admin() guard to replace', f.name;
    END IF;
    EXECUTE done;
  END LOOP;
END $$;

-- Refused a signed-out caller already; now they cannot be called at all.
REVOKE EXECUTE ON FUNCTION public.admin_creator_applications_report(TEXT, TEXT, TEXT, INT, INT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_decide_verification(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_user_activity(UUID, INT, INT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_user_signins(UUID, INT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_revoke_social_claim(UUID) FROM PUBLIC, anon;
