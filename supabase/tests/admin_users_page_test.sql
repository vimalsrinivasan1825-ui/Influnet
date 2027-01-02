-- Migration 304. Self-checking; rolls back.
BEGIN;
CREATE TEMP TABLE ids (k TEXT PRIMARY KEY, id UUID DEFAULT gen_random_uuid());
INSERT INTO ids (k) VALUES ('asha'), ('ravi'), ('team'), ('robot'), ('owner'), ('stalled'), ('harness');
INSERT INTO auth.users (id, email, last_sign_in_at, raw_user_meta_data)
SELECT id, k || CASE k WHEN 'harness' THEN '@influnet-audit.test' ELSE '@zz304.example' END,
       CASE k WHEN 'asha' THEN now() - INTERVAL '8 days' END, '{"role":"influencer"}' FROM ids;
DELETE FROM public.profiles WHERE id IN (SELECT id FROM ids);
INSERT INTO public.profiles (id, role, email, name, phone, location, created_at, is_test_user, verification_status)
SELECT i.id, v.role::public.user_role, i.k || '@zz304.example', v.name, v.phone, v.location, v.at, v.test, v.status
FROM (VALUES
  ('asha', 'influencer', 'Zz304 Asha Rao', '+919800000304', 'New Delhi, Zz304land', now(), FALSE, 'in_review'),
  ('ravi', 'business_owner', 'Zz304 Ravi', NULL, 'Zz304 Bengal', now() - INTERVAL '10 days', FALSE, 'unverified'),
  ('team', 'admin', 'Zz304 Team', NULL, NULL, now() - INTERVAL '40 days', FALSE, 'unverified'),
  ('owner', 'admin', 'Zz304 Owner', NULL, NULL, now() - INTERVAL '41 days', FALSE, 'unverified'),
  ('robot', 'influencer', 'Zz304 Robot', NULL, NULL, now(), TRUE, 'unverified')
) v(k, role, name, phone, location, at, test, status) JOIN ids i USING (k);
INSERT INTO public.influencer_profiles (user_id, username) SELECT id, 'zz304asharao' FROM ids WHERE k = 'asha'
ON CONFLICT (user_id) DO UPDATE SET username = excluded.username;
INSERT INTO public.business_profiles (user_id, company_name, approval_status) SELECT id, 'Zz304 Tea House', 'approved' FROM ids WHERE k = 'ravi'
ON CONFLICT (user_id) DO UPDATE SET company_name = excluded.company_name, approval_status = excluded.approval_status;

CREATE FUNCTION pg_temp.who(r JSONB) RETURNS TEXT LANGUAGE sql AS
  $$ SELECT coalesce(string_agg(i.k, ',' ORDER BY i.k), '') FROM jsonb_array_elements(r -> 'users') u JOIN ids i ON i.id = (u ->> 'id')::UUID $$;
CREATE FUNCTION pg_temp.is(got TEXT, want TEXT, what TEXT) RETURNS VOID LANGUAGE plpgsql AS
  $$ BEGIN IF got IS DISTINCT FROM want THEN RAISE EXCEPTION '%: got %, want %', what, got, want; END IF; END $$;

DO $$
DECLARE o UUID := (SELECT id FROM ids WHERE k = 'owner'); r JSONB; a JSONB; b JSONB;
BEGIN
  PERFORM pg_temp.is(pg_temp.who(public.admin_users_page(p_search => 'zz304')), 'asha,owner,ravi,team', 'everyone real');
  r := public.admin_users_page(p_search => 'zz304', p_hide_user => o);
  PERFORM pg_temp.is(pg_temp.who(r), 'asha,ravi,team', 'the owner is hidden');
  PERFORM pg_temp.is((r -> 'roles')::TEXT, '{"all": 3, "admin": 1, "influencer": 1, "business_owner": 1}', 'tab counts');
  PERFORM pg_temp.is(pg_temp.who(public.admin_users_page(p_kind => 'test', p_search => 'zz304')), 'robot', 'test side');
  r := public.admin_users_page(p_role => 'influencer', p_search => 'zz304', p_hide_user => o);
  PERFORM pg_temp.is(pg_temp.who(r) || (r ->> 'total') || (r #>> '{roles,all}'), 'asha13', 'role narrows the list, not the tabs');
  PERFORM pg_temp.is(pg_temp.who(public.admin_users_page(p_status => 'waiting', p_search => 'zz304')), 'asha', 'waiting');
  PERFORM pg_temp.is(pg_temp.who(public.admin_users_page(p_status => 'verified', p_search => 'zz304')), 'ravi', 'approved business');
  PERFORM pg_temp.is(pg_temp.who(public.admin_users_page(p_status => 'none', p_search => 'zz304')), '', 'team has no status');
  PERFORM pg_temp.is(pg_temp.who(public.admin_users_page(p_joined => 'today', p_search => 'zz304')), 'asha', 'joined today');
  PERFORM pg_temp.is(pg_temp.who(public.admin_users_page(p_joined => '30', p_search => 'zz304')), 'asha,ravi', 'joined in 30 days');
  PERFORM pg_temp.is(pg_temp.who(public.admin_users_page(p_seen => 'away7', p_search => 'zz304')), 'asha', 'away 7 days');
  PERFORM pg_temp.is(pg_temp.who(public.admin_users_page(p_seen => '7', p_search => 'zz304')), '', 'seen in 7 days');
  PERFORM pg_temp.is(pg_temp.who(public.admin_users_page(p_seen => 'never', p_search => 'zz304', p_hide_user => o)), 'ravi,team', 'never seen');
  PERFORM pg_temp.is(pg_temp.who(public.admin_users_page(p_state => 'Zz304land')), 'asha', 'state is after the comma');
  PERFORM pg_temp.is(pg_temp.who(public.admin_users_page(p_search => ' @Zz304AshaRao ')), 'asha', 'username');
  PERFORM pg_temp.is(pg_temp.who(public.admin_users_page(p_search => 'zz304 tea house')), 'ravi', 'company');
  PERFORM pg_temp.is(pg_temp.who(public.admin_users_page(p_search => '9800000304')), 'asha', 'phone');
  PERFORM pg_temp.is(pg_temp.who(public.admin_users_page(p_search => 'asha@zz304')), 'asha', 'email');
  PERFORM pg_temp.is(pg_temp.who(public.admin_users_page(p_search => 'zz304%')), '', 'a percent sign is only a percent sign');

  -- Hidden from the searcher: no guessing it letter by letter.
  PERFORM pg_temp.is(pg_temp.who(public.admin_users_page(p_search => 'asha@zz304', p_hidden => '{email}')), '', 'hidden email');
  PERFORM pg_temp.is(pg_temp.who(public.admin_users_page(p_search => '9800000304', p_hidden => '{phone}')), '', 'hidden phone');
  r := public.admin_users_page(p_search => 'zz304', p_state => 'Zz304land', p_hidden => '{location}', p_hide_user => o);
  PERFORM pg_temp.is(pg_temp.who(r) || (r ->> 'states'), 'asha,ravi,team[]', 'hidden location');

  -- Two pages: nobody twice, nobody missing.
  a := public.admin_users_page(p_search => 'zz304', p_limit => 2);
  b := public.admin_users_page(p_search => 'zz304', p_limit => 2, p_offset => 2);
  PERFORM pg_temp.is(pg_temp.who(a) || '|' || pg_temp.who(b) || '|' || (b ->> 'total'), 'asha,ravi|owner,team|4', 'paging');

  r := public.admin_users_page();
  PERFORM pg_temp.is((SELECT string_agg(i.k, ',') FROM jsonb_array_elements(r -> 'orphans') x JOIN ids i ON i.id = (x ->> 'id')::UUID), 'stalled', 'stalled signups, without our robots');
  PERFORM pg_temp.is(has_function_privilege('authenticated', 'public.admin_users_page(text,text,text,text,text,text,text,text[],uuid,int,int)', 'execute')::TEXT, 'false', 'not for people');
END $$;
\echo 'admin_users_page: ok'
ROLLBACK;
