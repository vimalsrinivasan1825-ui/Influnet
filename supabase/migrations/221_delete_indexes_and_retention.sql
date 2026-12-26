-- 221: indexes for account/project deletion, and a clean-up for tables that
-- only ever grow (DATABASE_ARCHITECTURE_REVIEW_2026-12-26.md, fixes 5 and 6).

-- ── 1. Foreign keys Postgres checks when a profile or project is deleted ────
-- Without these each check reads the whole referencing table.
CREATE INDEX IF NOT EXISTS project_activity_actor_idx         ON public.project_activity (actor_user_id);
CREATE INDEX IF NOT EXISTS project_stage_entries_author_idx   ON public.project_stage_entries (author_user_id);
CREATE INDEX IF NOT EXISTS project_stage_items_done_by_idx    ON public.project_stage_items (done_by);
CREATE INDEX IF NOT EXISTS project_payments_payer_idx         ON public.project_payments (payer_id);
CREATE INDEX IF NOT EXISTS project_proposals_proposed_by_idx  ON public.project_proposals (proposed_by);
CREATE INDEX IF NOT EXISTS reviews_from_user_idx              ON public.reviews (from_user_id);
CREATE INDEX IF NOT EXISTS profile_views_viewer_idx           ON public.profile_views (viewer_user_id);
CREATE INDEX IF NOT EXISTS profile_visits_visitor_idx         ON public.profile_visits (visitor_user_id);
CREATE INDEX IF NOT EXISTS business_profile_views_viewer_idx  ON public.business_profile_views (viewer_user_id);
CREATE INDEX IF NOT EXISTS campaign_projects_conversation_idx ON public.campaign_projects (conversation_id);
CREATE INDEX IF NOT EXISTS user_reports_project_idx           ON public.user_reports (project_id);
CREATE INDEX IF NOT EXISTS manual_payments_project_idx        ON public.manual_payments (project_id);
CREATE INDEX IF NOT EXISTS shoot_reminders_project_idx        ON public.shoot_reminders (project_id);
CREATE INDEX IF NOT EXISTS shoot_reminders_personal_idx       ON public.shoot_reminders (personal_project_id);
CREATE INDEX IF NOT EXISTS verification_jobs_user_idx         ON public.verification_jobs (user_id);

-- ── 2. Retention ────────────────────────────────────────────────────────────
-- One call removes at most p_batch rows per table and says how many, so the
-- daily job repeats short transactions instead of holding one long one.
--
-- Profile views and visits are NOT here on purpose. Creators' lifetime totals
-- count those rows, so they need daily totals to fall back on first; the
-- oldest will not reach the 13-month mark before August 2027.
CREATE OR REPLACE FUNCTION public.purge_old_rows(p_batch INT DEFAULT 5000)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_batch INT := least(greatest(coalesce(p_batch, 5000), 1), 20000);
  v_notifications INT;
  v_searches INT;
  v_sessions INT;
  v_deliveries INT;
BEGIN
  -- Unread ones stay: they are still waiting for someone.
  DELETE FROM public.notifications WHERE id IN (
    SELECT id FROM public.notifications
     WHERE read_at IS NOT NULL AND created_at < now() - INTERVAL '180 days' LIMIT v_batch);
  GET DIAGNOSTICS v_notifications = ROW_COUNT;

  DELETE FROM public.search_events WHERE id IN (
    SELECT id FROM public.search_events
     WHERE created_at < now() - INTERVAL '90 days' LIMIT v_batch);
  GET DIAGNOSTICS v_searches = ROW_COUNT;

  DELETE FROM public.account_sessions WHERE session_id IN (
    SELECT session_id FROM public.account_sessions
     WHERE ended_at < now() - INTERVAL '90 days' LIMIT v_batch);
  GET DIAGNOSTICS v_sessions = ROW_COUNT;

  DELETE FROM public.broadcast_deliveries WHERE id IN (
    SELECT id FROM public.broadcast_deliveries
     WHERE created_at < now() - INTERVAL '180 days'
       AND status NOT IN ('queued', 'deferred', 'sending') LIMIT v_batch);
  GET DIAGNOSTICS v_deliveries = ROW_COUNT;

  RETURN jsonb_build_object(
    'notifications', v_notifications, 'search_events', v_searches,
    'account_sessions', v_sessions, 'broadcast_deliveries', v_deliveries,
    'more', greatest(v_notifications, v_searches, v_sessions, v_deliveries) >= v_batch);
END;
$$;
REVOKE ALL ON FUNCTION public.purge_old_rows(INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_old_rows(INT) TO service_role;
