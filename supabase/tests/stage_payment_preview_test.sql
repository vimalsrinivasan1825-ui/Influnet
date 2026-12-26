-- Migrations 220 to 222: message previews, the clean-up job, one paid payment
-- per stage, and which stage may follow which.
-- Run against a throwaway database with every migration applied:
--   psql "$LOCAL_DB" -v ON_ERROR_STOP=1 -f supabase/tests/stage_payment_preview_test.sql
-- Everything happens in one transaction that is rolled back.
BEGIN;

-- The hosted projects have Supabase's default grants; a bare database does not,
-- and without them every refusal below would pass for the wrong reason.
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.campaign_projects, public.project_payments TO authenticated;
GRANT SELECT ON public.conversations, public.conversation_participants TO authenticated;

CREATE FUNCTION pg_temp.ok(p_ok BOOLEAN, p_what TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', p_what; END IF;
  RAISE NOTICE 'ok   %', p_what;
END $$;
CREATE FUNCTION pg_temp.uid(n INT) RETURNS UUID LANGUAGE sql IMMUTABLE AS
$$ SELECT ('00000000-0000-4000-9000-' || lpad(n::text, 12, '0'))::uuid $$;

-- Run p_sql as person p_who through RLS. '' = it changed something, 'none' = it
-- matched no row, anything else = the error.
CREATE FUNCTION pg_temp.try(p_who INT, p_sql TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE v_err TEXT; v_n INT;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(p_who), 'role', 'authenticated')::text, true);
  BEGIN
    SET LOCAL ROLE authenticated;
    EXECUTE p_sql;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_err := CASE WHEN v_n = 0 THEN 'none' ELSE '' END;
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  RETURN v_err;
END $$;
CREATE FUNCTION pg_temp.passes(p_who INT, p_sql TEXT, p_what TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE r TEXT := pg_temp.try(p_who, p_sql);
BEGIN PERFORM pg_temp.ok(r = '', p_what || CASE WHEN r = '' THEN '' ELSE ' [' || r || ']' END); END $$;
CREATE FUNCTION pg_temp.refused(p_who INT, p_sql TEXT, p_like TEXT, p_what TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE r TEXT := pg_temp.try(p_who, p_sql);
BEGIN PERFORM pg_temp.ok(r LIKE p_like, p_what || CASE WHEN r LIKE p_like THEN '' ELSE ' [' || r || ']' END); END $$;

INSERT INTO auth.users (id, email, raw_user_meta_data)
  SELECT pg_temp.uid(n), 'stg' || n || '@influnet-audit.test', '{}' FROM generate_series(1, 2) n;
INSERT INTO public.profiles (id, email, name, role) VALUES
  (pg_temp.uid(1), 'stg1@influnet-audit.test', 'Brand', 'business_owner'),
  (pg_temp.uid(2), 'stg2@influnet-audit.test', 'Creator', 'influencer')
  ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, name = EXCLUDED.name;

-- 1 = brand (owner), 2 = creator. Project 990001 is rebuilt at any stage.
CREATE FUNCTION pg_temp.at(p_stage TEXT, p_flow TEXT DEFAULT 'full', p_progress JSONB DEFAULT '{}') RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM public.campaign_projects WHERE id = 990001;
  INSERT INTO public.campaign_projects (id, title, budget, advance_amount, status, flow_key, is_barter, current_stage, stage_progress,
      owner_user_id, counterparty_user_id, created_by_user_id)
  VALUES (990001, 'T', 5000, 1000, 'active', p_flow, p_flow <> 'full', p_stage, p_progress, pg_temp.uid(1), pg_temp.uid(2), pg_temp.uid(1));
END $$;
CREATE FUNCTION pg_temp.stage() RETURNS TEXT LANGUAGE sql AS
$$ SELECT current_stage || '/' || status FROM public.campaign_projects WHERE id = 990001 $$;
CREATE FUNCTION pg_temp.go(p_to TEXT) RETURNS TEXT LANGUAGE sql AS
$$ SELECT format('UPDATE public.campaign_projects SET current_stage = %L WHERE id = 990001', p_to) $$;
CREATE FUNCTION pg_temp.sign(p_stage TEXT, p_next TEXT) RETURNS TEXT LANGUAGE sql AS
$$ SELECT format('SELECT public.record_stage_signoff(990001, %L, %L)', p_stage, p_next) $$;

-- ── honest projects still go all the way through ──
DO $$
DECLARE e RECORD;
BEGIN
  FOR e IN SELECT * FROM public.project_stage_edges() WHERE leaves_by = 'both' LOOP
    PERFORM pg_temp.at(e.from_stage, e.flow_key);
    PERFORM pg_temp.passes(1, pg_temp.sign(e.from_stage, e.to_stage), e.flow_key || ': brand signs ' || e.from_stage);
    PERFORM pg_temp.ok(pg_temp.stage() = e.from_stage || '/active', '  one signature does not move it');
    PERFORM pg_temp.passes(2, pg_temp.sign(e.from_stage, e.to_stage), '  creator signs');
    PERFORM pg_temp.ok(pg_temp.stage() = e.to_stage || '/active', '  now at ' || e.to_stage);
  END LOOP;
END $$;
SELECT pg_temp.at('sent_for_review');
SELECT pg_temp.passes(1, pg_temp.go('revisions'), 'brand asks for changes');
SELECT pg_temp.passes(2, pg_temp.go('sent_for_review'), 'creator sends it again');
SELECT pg_temp.passes(1, pg_temp.go('final_approval'), 'brand approves');

-- Quick flows finish by both signing the last stage.
SELECT pg_temp.at('quick_delivery', 'short_pay_before');
SELECT pg_temp.passes(1, pg_temp.sign('quick_delivery', 'project_completed'), 'pay first: brand signs delivery');
SELECT pg_temp.passes(2, pg_temp.sign('quick_delivery', 'project_completed'), 'pay first: creator signs delivery');
SELECT pg_temp.ok(pg_temp.stage() = 'project_completed/completed', 'pay first: finished');

-- Skipping needs both.
SELECT pg_temp.at('content_planning');
SELECT pg_temp.passes(1, $q$UPDATE public.campaign_projects SET stage_progress = jsonb_build_object('content_planning',
  jsonb_build_object('status', 'current', 'skip_proposed_by', auth.uid())) WHERE id = 990001$q$, 'brand proposes a skip');
SELECT pg_temp.passes(2, $q$UPDATE public.campaign_projects SET current_stage = 'content_confirmation', stage_progress =
  '{"content_planning":{"status":"skipped","skip_proposed_by":null},"content_confirmation":{"status":"current"}}' WHERE id = 990001$q$, 'creator agrees to the skip');

-- ── one side alone cannot move it ──
SELECT pg_temp.at('advance_payment');
SELECT pg_temp.refused(1, pg_temp.go('content_planning'), 'stage_violation%both sides%', 'brand cannot leave the advance alone');
SELECT pg_temp.refused(2, pg_temp.go('content_planning'), 'stage_violation%both sides%', 'nor can the creator');
SELECT pg_temp.refused(2, pg_temp.go('final_payment'), 'stage_violation%does not lead%', 'no jumping ahead');
SELECT pg_temp.refused(1, pg_temp.go('collaboration_started'), 'stage_violation%does not lead%', 'no going back');
SELECT pg_temp.refused(1, $q$UPDATE public.campaign_projects SET current_stage = 'content_planning', stage_progress =
  '{"advance_payment":{"status":"completed"}}' WHERE id = 990001$q$, 'stage_violation%both sides%', 'marking it completed is not a signature');
SELECT pg_temp.at('content_planning');
SELECT pg_temp.refused(2, format($q$UPDATE public.campaign_projects SET stage_progress = jsonb_build_object('content_planning',
  jsonb_build_object('status', 'current', 'skip_proposed_by', %L)) WHERE id = 990001$q$, pg_temp.uid(1)), 'consent_violation%as yourself%', 'nobody proposes a skip for the other side');
SELECT pg_temp.at('sent_for_review');
SELECT pg_temp.refused(2, pg_temp.go('final_approval'), 'stage_violation%the brand%', 'creator cannot approve their own draft');
SELECT pg_temp.at('revisions');
SELECT pg_temp.refused(1, pg_temp.go('sent_for_review'), 'stage_violation%the creator%', 'brand cannot resubmit for the creator');
SELECT pg_temp.refused(2, pg_temp.go('final_approval'), 'stage_violation%does not lead%', 'changes go back to review first');
SELECT pg_temp.at('final_payment');
SELECT pg_temp.refused(1, pg_temp.go('project_completed'), 'stage_violation%both sides%', 'brand cannot close it alone');
-- The service path (webhooks, admin tools) is not a participant.
UPDATE public.campaign_projects SET current_stage = 'final_approval' WHERE id = 990001;
SELECT pg_temp.ok(pg_temp.stage() = 'final_approval/active', 'the service path is not held to it');

-- ── confirming completion ──
SELECT pg_temp.at('final_payment');
SELECT pg_temp.passes(1, $q$SELECT public.record_completion_confirmation(990001, 'final_payment')$q$, 'brand confirms');
SELECT pg_temp.ok((SELECT owner_confirmed_complete AND NOT counterparty_confirmed_complete FROM public.campaign_projects WHERE id = 990001), '  only its own side is set');
SELECT pg_temp.ok(pg_temp.stage() = 'final_payment/active', '  still open');
SELECT pg_temp.passes(2, $q$SELECT public.record_completion_confirmation(990001, 'final_payment')$q$, 'creator confirms');
SELECT pg_temp.ok(pg_temp.stage() = 'project_completed/completed', '  finished');
SELECT set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(2))::text, true);
SELECT pg_temp.ok(public.record_completion_confirmation(990001, 'final_payment') = '{"ok":true,"both":true,"changed":false}', 'a second tap changes nothing');
SELECT set_config('request.jwt.claims', '', true);
SELECT pg_temp.at('advance_payment');
SELECT set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(1))::text, true);
SELECT pg_temp.ok(public.record_completion_confirmation(990001, 'final_payment') ->> 'ok' = 'false', 'a stale screen is told the stage moved');
SELECT set_config('request.jwt.claims', '', true);

-- ── one paid payment per stage ──
INSERT INTO public.project_payments (project_id, payer_id, stage_key, amount, status, paid_at)
  VALUES (990001, pg_temp.uid(1), 'advance_payment', 1000, 'paid', now()), (990001, pg_temp.uid(1), 'final_payment', 4000, 'paid', now());
DO $$ BEGIN
  INSERT INTO public.project_payments (project_id, payer_id, stage_key, amount, status) VALUES (990001, pg_temp.uid(1), 'advance_payment', 1000, 'paid');
  RAISE EXCEPTION 'FAILED: a second paid payment was accepted';
EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'ok   a second paid payment for a stage is refused'; END $$;
INSERT INTO public.project_payments (project_id, payer_id, stage_key, amount, status) VALUES
  (990001, pg_temp.uid(1), 'advance_payment', 1000, 'duplicate'), (990001, pg_temp.uid(1), 'advance_payment', 1000, 'created');
SELECT pg_temp.ok(TRUE, 'duplicates and new orders can sit beside it');

-- ── last message on the conversation ──
INSERT INTO public.conversations (id) VALUES (pg_temp.uid(50));
INSERT INTO public.conversation_participants (conversation_id, user_id) VALUES (pg_temp.uid(50), pg_temp.uid(1)), (pg_temp.uid(50), pg_temp.uid(2));
CREATE FUNCTION pg_temp.preview() RETURNS TEXT LANGUAGE sql AS
$$ SELECT coalesce(last_message_preview, '-') FROM public.conversations WHERE id = pg_temp.uid(50) $$;
INSERT INTO public.messages (conversation_id, sender_user_id, body, created_at) VALUES (pg_temp.uid(50), pg_temp.uid(1), 'first', now() - INTERVAL '2 days');
SELECT pg_temp.ok(pg_temp.preview() = 'first', 'the first message shows, even one older than the chat row');
INSERT INTO public.messages (conversation_id, sender_user_id, body, created_at) VALUES (pg_temp.uid(50), pg_temp.uid(2), repeat('x', 500), now() + INTERVAL '3 days');
SELECT pg_temp.ok(length(pg_temp.preview()) = 200, 'long messages are cut');
SELECT pg_temp.ok((SELECT last_message_at <= now() FROM public.conversations WHERE id = pg_temp.uid(50)), 'a future date does not pin a chat to the top');
INSERT INTO public.messages (conversation_id, sender_user_id, body, created_at) VALUES (pg_temp.uid(50), pg_temp.uid(1), 'late', now() - INTERVAL '1 day');
SELECT pg_temp.ok(pg_temp.preview() <> 'late', 'a late delivery of an older message does not replace a newer one');
SELECT pg_temp.refused(1, format('UPDATE public.conversations SET last_message_preview = %L WHERE id = %L', 'fake', pg_temp.uid(50)), 'permission denied%', 'a participant cannot write the preview');
DELETE FROM public.conversation_participants WHERE conversation_id = pg_temp.uid(50) AND user_id = pg_temp.uid(2);
SELECT pg_temp.ok(pg_temp.preview() = '-', 'a departed account''s words go with it');

-- ── clean-up ──
INSERT INTO public.notifications (user_id, type, title, created_at, read_at) VALUES
  (pg_temp.uid(1), 'collab_request', 'old read',   now() - INTERVAL '200 days', now() - INTERVAL '199 days'),
  (pg_temp.uid(1), 'collab_request', 'old unread', now() - INTERVAL '200 days', NULL),
  (pg_temp.uid(1), 'collab_request', 'new read',   now() - INTERVAL '20 days', now());
INSERT INTO public.search_events (surface, created_at) VALUES ('discover', now() - INTERVAL '91 days'), ('discover', now() - INTERVAL '89 days');
INSERT INTO public.account_sessions (session_id, user_id, surface, platform, ended_at) VALUES
  (pg_temp.uid(60), pg_temp.uid(1), 'web', 'web', now() - INTERVAL '91 days'), (pg_temp.uid(61), pg_temp.uid(1), 'web', 'web', NULL);
SELECT pg_temp.ok((public.purge_old_rows(1) ->> 'more')::BOOLEAN, 'a full batch says there may be more');
SELECT pg_temp.ok(public.purge_old_rows() ->> 'more' = 'false', 'then it is done');
SELECT pg_temp.ok((SELECT array_agg(title ORDER BY title) = '{new read,old unread}' FROM public.notifications WHERE user_id = pg_temp.uid(1)), 'unread and recent notifications stay');
SELECT pg_temp.ok((SELECT count(*) = 1 FROM public.search_events), 'recent searches stay');
SELECT pg_temp.ok((SELECT count(*) = 1 FROM public.account_sessions WHERE user_id = pg_temp.uid(1)), 'open sessions stay');
SELECT pg_temp.refused(1, 'SELECT public.purge_old_rows()', 'permission denied%', 'signed-in people cannot run the clean-up');

\echo all passed
ROLLBACK;
