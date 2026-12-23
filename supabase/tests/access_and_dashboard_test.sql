\set ON_ERROR_STOP on
\pset pager off
-- Migrations 209 (social counts), 210 (login limits), 211 (calls, ads, manual
-- payments). Needs the harness, all migrations, and stub auth.sessions /
-- auth.jwt() — created here when the harness has none. Rolls itself back.
BEGIN;
CREATE TABLE IF NOT EXISTS auth.sessions (id uuid PRIMARY KEY, user_id uuid, created_at timestamptz DEFAULT now());
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS
  $$ SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;

CREATE FUNCTION pg_temp.ok(label text, cond boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
  IF cond IS TRUE THEN RAISE NOTICE 'PASS  %', label; ELSE RAISE EXCEPTION 'FAIL  %', label; END IF; END $$;
CREATE FUNCTION pg_temp.refused(label text, stmt text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
  BEGIN EXECUTE stmt; EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS  %', label; RETURN; END;
  RAISE EXCEPTION 'FAIL  % — allowed', label; END $$;
-- Claim as account p_user from session p_sid.
CREATE FUNCTION pg_temp.claim(p_user uuid, p_sid uuid, p_platform text) RETURNS jsonb LANGUAGE plpgsql AS $$ BEGIN
  PERFORM set_config('request.test.uid', p_user::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('session_id', p_sid)::text, true);
  RETURN public.claim_account_session(p_platform, '1.0.2', 'Test'); END $$;

INSERT INTO auth.users (id, email) VALUES
  ('a9000000-0000-0000-0000-000000000001', 'acc.super@test.com'),
  ('a9000000-0000-0000-0000-000000000002', 'acc.creator@test.com'),
  ('a9000000-0000-0000-0000-000000000003', 'acc.other@test.com');
INSERT INTO public.profiles (id, role, email, name) VALUES
  ('a9000000-0000-0000-0000-000000000002', 'influencer', 'acc.creator@test.com', 'Acc Creator'),
  ('a9000000-0000-0000-0000-000000000003', 'influencer', 'acc.other@test.com', 'Acc Other');
SELECT public.provision_admin('a9000000-0000-0000-0000-000000000001', 'acc.super@test.com', 'Super', true);
\set C '''a9000000-0000-0000-0000-000000000002'''
\set O '''a9000000-0000-0000-0000-000000000003'''

-- ── 209 ───────────────────────────────────────────────────────────────────
INSERT INTO public.influencer_profiles (user_id, username, instagram_handle, instagram_followers, linkedin_handle, threads_handle)
VALUES (:C, 'acc_creator', 'accgram', 5000, 'Acc-Person', 'accthreads');
INSERT INTO public.creator_social_counts (user_id, platform, handle, followers) VALUES
  (:C, 'linkedin', 'acc-person', 9000), (:C, 'instagram', 'accgram', 999999), (:C, 'threads', 'old_handle', 7);
SELECT pg_temp.ok('biggest network first', (public.get_creator_socials(:C) -> 0 ->> 'platform') = 'linkedin');
SELECT pg_temp.ok('self-reported count is labelled', (public.get_creator_socials(:C) -> 0 ->> 'source') = 'self');
SELECT pg_temp.ok('a measured count beats a typed one', (public.get_creator_socials(:C) -> 1 ->> 'followers')::int = 5000);
SELECT pg_temp.ok('a count typed for an old handle is dropped', (public.get_creator_socials(:C) -> 2 ->> 'followers') IS NULL);
SELECT pg_temp.ok('nobody unknown leaks', public.get_creator_socials(gen_random_uuid()) = '[]'::jsonb);

-- ── 210 ───────────────────────────────────────────────────────────────────
INSERT INTO auth.sessions (id, user_id, created_at) VALUES
  ('b9000000-0000-0000-0000-000000000001', :C, now() - interval '3 days'),
  ('b9000000-0000-0000-0000-000000000002', :C, now() - interval '2 days'),
  ('b9000000-0000-0000-0000-000000000003', :C, now() - interval '1 day'),
  ('b9000000-0000-0000-0000-000000000009', :O, now());
SELECT pg_temp.ok('switched off: a second phone is fine',
  (pg_temp.claim(:C, 'b9000000-0000-0000-0000-000000000001', 'ios') ->> 'ok')::bool
  AND (pg_temp.claim(:C, 'b9000000-0000-0000-0000-000000000002', 'android') ->> 'ok')::bool);
SELECT pg_temp.ok('both are listed', jsonb_array_length(public.my_account_access() -> 'sessions') = 2);

SELECT pg_temp.claim(:C, 'b9000000-0000-0000-0000-000000000001', 'ios') \gset x_
SELECT public.register_push_device('ExponentPushToken[old-phone]', 'ios') \gset x_

UPDATE public.account_access_settings SET enforced = TRUE;
SELECT pg_temp.ok('a browser does not cost the phone its place',
  (pg_temp.claim(:C, 'b9000000-0000-0000-0000-000000000003', 'web') ->> 'ok')::bool);
SELECT pg_temp.ok('the older phone was signed out',
  NOT EXISTS (SELECT 1 FROM auth.sessions WHERE id = 'b9000000-0000-0000-0000-000000000001'));
SELECT pg_temp.ok('and stops getting notifications',
  (SELECT disabled_at IS NOT NULL FROM public.push_devices WHERE expo_token = 'ExponentPushToken[old-phone]'));
SELECT pg_temp.ok('the newer phone stays',
  EXISTS (SELECT 1 FROM auth.sessions WHERE id = 'b9000000-0000-0000-0000-000000000002'));
SELECT pg_temp.ok('the old phone is told why',
  pg_temp.claim(:C, 'b9000000-0000-0000-0000-000000000001', 'ios') = '{"ok": false, "reason": "replaced"}');

-- An override lets a second phone in; an expired one does not.
INSERT INTO public.account_access_grants (user_id, mobile_limit, web_limit) VALUES (:C, 2, 1);
INSERT INTO auth.sessions (id, user_id) VALUES ('b9000000-0000-0000-0000-000000000004', :C);
SELECT pg_temp.claim(:C, 'b9000000-0000-0000-0000-000000000004', 'ios') \gset x_
SELECT pg_temp.ok('granted: two phones together', (SELECT count(*) FROM auth.sessions WHERE user_id = :C) = 3);
UPDATE public.account_access_grants SET expires_at = now() - interval '1 minute';
SELECT pg_temp.claim(:C, 'b9000000-0000-0000-0000-000000000004', 'ios') \gset x_
SELECT pg_temp.ok('expired grant falls back to one', NOT EXISTS (SELECT 1 FROM auth.sessions WHERE id = 'b9000000-0000-0000-0000-000000000002'));
INSERT INTO public.subscriptions (user_id, tier, status, current_period_end, manual) VALUES (:C, 'pro', 'active', now() + interval '10 days', true);
SELECT pg_temp.ok('Pro raises the limit', (public.account_login_limits(:C) ->> 'mobile')::int = 3);

-- Someone else's sessions are out of reach.
SELECT pg_temp.claim(:O, 'b9000000-0000-0000-0000-000000000009', 'web') \gset x_
SELECT pg_temp.ok('cannot end another account''s session', NOT public.end_account_session('b9000000-0000-0000-0000-000000000004'));
SELECT pg_temp.ok('cannot rename another account''s session', NOT public.rename_account_session('b9000000-0000-0000-0000-000000000004', 'x'));
SELECT pg_temp.ok('sees only its own', jsonb_array_length(public.my_account_access() -> 'sessions') = 1);
SELECT pg_temp.refused('a customer cannot open the admin list', 'SELECT public.admin_account_access()');
SELECT pg_temp.refused('or the calls report', 'SELECT public.admin_calls_report(NULL, NULL)');
SELECT pg_temp.refused('or ad spend', 'SELECT public.admin_ad_spend_report(NULL, NULL)');
SELECT pg_temp.refused('or manual payments', 'SELECT public.admin_manual_payments_report(NULL, NULL)');
SELECT pg_temp.ok('can end its own', public.end_account_session('b9000000-0000-0000-0000-000000000009'));

SET LOCAL ROLE authenticated;
SELECT pg_temp.refused('clients cannot read sessions', 'SELECT * FROM public.account_sessions');
SELECT pg_temp.refused('clients cannot grant themselves access', 'INSERT INTO public.account_access_grants (user_id, mobile_limit, web_limit) VALUES (auth.uid(), 9, 9)');
SELECT pg_temp.refused('clients cannot switch enforcement', 'UPDATE public.account_access_settings SET enforced = false');
SELECT pg_temp.refused('clients cannot write follower counts', 'DELETE FROM public.creator_social_counts');
SELECT pg_temp.refused('clients cannot call the internal close', 'SELECT public.close_account_session(gen_random_uuid(), ''removed'')');
SELECT pg_temp.refused('clients cannot read payments', 'SELECT * FROM public.manual_payments');
RESET ROLE;

-- ── 211 ───────────────────────────────────────────────────────────────────
SELECT set_config('request.test.uid', 'a9000000-0000-0000-0000-000000000001', true) \gset x_
INSERT INTO public.manual_payments (user_id, payer_name, purpose, amount_paise, method, reference, paid_on, pro_until)
VALUES (:C, 'Acc Creator', 'pro', 49900, 'upi', 'UTR1', (now() AT TIME ZONE 'Asia/Kolkata')::date, now() + interval '10 days');
INSERT INTO public.manual_payments (payer_name, purpose, amount_paise, method, paid_on, voided_at)
VALUES ('Mistake', 'other', 100000, 'cash', (now() AT TIME ZONE 'Asia/Kolkata')::date, now());
INSERT INTO public.ad_spend (spent_on, platform, amount_paise, clicks) VALUES ((now() AT TIME ZONE 'Asia/Kolkata')::date, 'meta', 500000, 100);
INSERT INTO public.admin_calls (contact_name, outcome, follow_up_on, called_at) VALUES ('Lead', 'call_back', current_date - 1, now());
\set D '(now() AT TIME ZONE ''Asia/Kolkata'')::date'
SELECT pg_temp.ok('voided money is not counted', (public.admin_manual_payments_report(:D, :D) -> 'summary' ->> 'amount_paise')::int = 49900);
SELECT pg_temp.ok('payment history includes it', (public.admin_payments_ledger(:D, :D) -> 'summary' ->> 'manual_paise')::int = 49900);
SELECT pg_temp.ok('split-up adds up to the total',
  (SELECT sum((x ->> 'amount_paise')::bigint) FROM jsonb_array_elements(public.admin_payments_ledger(:D, :D) -> 'split' -> 'method') x)
  = (public.admin_payments_ledger(:D, :D) -> 'summary' ->> 'total_paise')::bigint);
SELECT pg_temp.ok('ledger search finds a UTR', (public.admin_payments_ledger(:D, :D, 'manual', NULL, 'utr1') ->> 'total')::int = 1);
SELECT pg_temp.ok('Pro paid by hand is offline', (public.admin_pro_subscribers(p_pay_mode => 'offline') ->> 'total')::int = 1);
UPDATE public.manual_payments SET voided_at = now();
SELECT pg_temp.ok('and becomes granted once voided', (public.admin_pro_subscribers(p_pay_mode => 'granted') ->> 'total')::int = 1);
SELECT pg_temp.ok('ads: cost per click', (public.admin_ad_spend_report(:D, :D) -> 'by_platform' -> 0 ->> 'cost_per_click_paise')::int = 5000);
SELECT pg_temp.ok('calls: overdue follow-up counted', (public.admin_calls_report(:D, :D) -> 'summary' ->> 'due')::int = 1);
SELECT pg_temp.ok('access list answers', (public.admin_account_access('acc.creator') ->> 'total')::int = 1);
SELECT pg_temp.ok('admin can sign a device out', public.admin_end_account_session('b9000000-0000-0000-0000-000000000004') = :C);
ROLLBACK;
