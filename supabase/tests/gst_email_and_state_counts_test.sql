-- Migration 307: 18% GST on Pro, a creator's public email, and the two dashboard counts.
\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.why(p_sql TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN EXECUTE p_sql; RETURN 'allowed'; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.person(p_name TEXT, p_role TEXT DEFAULT 'influencer', p_place TEXT DEFAULT NULL, p_test BOOLEAN DEFAULT FALSE) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE i UUID := gen_random_uuid();
BEGIN
  INSERT INTO auth.users (id, email) VALUES (i, i || '@t.test');
  INSERT INTO public.profiles (id, email, name, role, is_test_user, location) VALUES (i, i || '@t.test', p_name, p_role::public.user_role, p_test, p_place)
  ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, name = EXCLUDED.name, is_test_user = EXCLUDED.is_test_user, location = EXCLUDED.location;
  IF p_role = 'influencer' THEN
    INSERT INTO public.influencer_profiles (user_id, username) VALUES (i, 'u' || left(replace(i::text, '-', ''), 12)) ON CONFLICT (user_id) DO NOTHING;
  END IF;
  RETURN i;
END $$;

DO $$
DECLARE a uuid := pg_temp.person('Asha'); b uuid := pg_temp.person('Bala'); c uuid := pg_temp.person('Chitra'); r uuid; j jsonb;
BEGIN
  ASSERT (SELECT pro_gst_percent = 18 FROM public.billing_settings), '18 percent by default';
  j := public.pro_terms_for(a);
  ASSERT (j->>'paise')::int = 117882 AND (j->>'gst_paise')::int = 17982 AND (j->>'normal_paise')::int = 117882, '999 + 18% = 1178.82, got ' || j::text;
  UPDATE public.pro_offer SET enabled = TRUE, max_customers = 1000;
  j := public.pro_terms_for(a);
  ASSERT (j->>'offer')::bool AND (j->>'paise')::int = 117882 AND (j->>'days')::int = 365, 'the offer too ' || j::text;

  ASSERT pg_temp.why(format('SELECT public.record_pro_order(''g_x'', %L, 99900, ''INR'', 365, TRUE)', a)) = 'offer_over', 'without GST is refused';
  PERFORM public.record_pro_order('g_a', a, 117882, 'INR', 365, TRUE);
  ASSERT (SELECT amount_paise = 117882 AND gst_paise = 17982 FROM public.pro_orders WHERE razorpay_order_id = 'g_a'), 'the GST is written down';
  ASSERT (public.pro_terms_for(a)->>'gst_paise')::int = 17982, 'an open order says its GST';

  -- Asked for before GST: they keep what they were promised.
  INSERT INTO public.subscription_requests (user_id, months, offer_paise, offer_days) VALUES (b, 12, 99900, 365) RETURNING id INTO r;
  ASSERT (public.claim_pro_offer(r)->>'paise')::int = 99900 AND (public.pro_terms_for(b)->>'gst_paise')::int = 0, 'an old request stays at 999';
  INSERT INTO public.subscription_requests (user_id, months) VALUES (c, 1) RETURNING id INTO r;
  ASSERT (public.claim_pro_offer(r)->>'paise')::int = 117882, 'a new request has the GST';
  ASSERT NOT has_function_privilege('authenticated', 'public.pro_gst_on(integer)', 'EXECUTE')
     AND NOT has_function_privilege('authenticated', 'public.pro_terms_for(uuid)', 'EXECUTE')
     AND NOT has_function_privilege('authenticated', 'public.claim_pro_offer(uuid)', 'EXECUTE')
     AND NOT has_function_privilege('authenticated', 'public.record_pro_order(text,uuid,integer,text,integer,boolean)', 'EXECUTE'), 'server only, still';

  -- The email.
  ASSERT public.get_public_email(a) IS NULL, 'hidden until they say so';
  UPDATE public.influencer_profiles SET public_email = 'hello@asha.in' WHERE user_id = a;
  ASSERT public.get_public_email(a) = 'hello@asha.in' AND public.get_public_email(b) IS NULL, 'theirs only';
  ASSERT pg_temp.why(format('UPDATE public.influencer_profiles SET public_email = ''x"><b>@a.in'' WHERE user_id = %L', a)) LIKE '%check constraint%', 'only an address';
  ASSERT has_function_privilege('anon', 'public.get_public_email(uuid)', 'EXECUTE'), 'the public page can read it';
  ASSERT has_column_privilege('authenticated', 'public.influencer_profiles', 'public_email', 'UPDATE')
     AND NOT has_column_privilege('anon', 'public.influencer_profiles', 'public_email', 'UPDATE'), 'and only they write it';
END $$;

DO $$
DECLARE adm uuid := pg_temp.person('Boss', 'admin'); k uuid := pg_temp.person('K', 'influencer', 'Kochi, Testland'); k2 uuid := pg_temp.person('K2', 'influencer', 'Testland');
  t uuid := pg_temp.person('T', 'influencer', 'Kochi, Testland', TRUE); j jsonb; before jsonb;
BEGIN
  ASSERT pg_temp.why('SELECT public.admin_creators_by_state()') = 'forbidden' AND pg_temp.why('SELECT public.admin_instagram_link_counts()') = 'forbidden', 'staff only';
  UPDATE public.profiles SET is_super_admin = TRUE WHERE id = adm;
  INSERT INTO auth.sessions (id, user_id) VALUES (gen_random_uuid(), adm);
  PERFORM set_config('request.test.uid', adm::text, TRUE);
  j := public.admin_creators_by_state();
  ASSERT (SELECT (x->>'creators')::int = 2 FROM jsonb_array_elements(j->'rows') x WHERE x->>'state' = 'Testland'), 'two creators, no test account ' || j::text;
  ASSERT (j->>'total')::int = (SELECT sum((x->>'creators')::int) FROM jsonb_array_elements(j->'rows') x), 'the rows add up';
  ASSERT (public.admin_users_page(p_role => 'influencer', p_state => 'Testland')->>'total')::int = 2, 'the Users page finds the same two';

  before := public.admin_instagram_link_counts();
  INSERT INTO public.social_account_claims (user_id, platform, handle, code, status, verified_at, expires_at)
  VALUES (k, 'instagram', 'k_test_307', 'c1', 'verified', now(), now()), (k2, 'instagram', 'k2_test_307', 'c2', 'verified', now(), now()), (t, 'instagram', 't_test_307', 'c3', 'verified', now(), now());
  INSERT INTO public.instagram_link_status (user_id, handle, state, last_checked_at, next_check_at, verified_at) VALUES (k, 'k_test_307', 'ok', now(), now(), now())
  ON CONFLICT (user_id) DO UPDATE SET state = 'ok', last_checked_at = now();
  j := public.admin_instagram_link_counts();
  ASSERT (j->>'proven')::int - (before->>'proven')::int = 2, 'proven, without the test account ' || j::text;
  ASSERT (j->>'checked')::int - (before->>'checked')::int = 1 AND (j->>'has_link')::int - (before->>'has_link')::int = 1, 'one checked, one has it ' || j::text;
END $$;
ROLLBACK;
\echo ALL PASSED
