-- Answers to the notifications question and quiet phones (294). Run like the others: see README.md.
BEGIN;
DO $$
DECLARE a uuid; b uuid; t uuid; boss uuid; r jsonb; d date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  a := gen_random_uuid(); b := gen_random_uuid(); t := gen_random_uuid(); boss := gen_random_uuid();
  INSERT INTO auth.users (id, email) VALUES (a, 'a294@t.test'), (b, 'b294@t.test'), (t, 't294@t.test'), (boss, 'boss294@t.test');
  INSERT INTO public.profiles (id, email, name, role) VALUES (a, 'a294@t.test', 'A', 'influencer'), (b, 'b294@t.test', 'B', 'business_owner'), (t, 't294@t.test', 'T', 'influencer'), (boss, 'boss294@t.test', 'Boss', 'admin')
  ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, name = EXCLUDED.name;
  UPDATE public.profiles SET is_super_admin = TRUE WHERE id = boss;
  UPDATE public.profiles SET is_test_user = TRUE WHERE id = t;

  PERFORM set_config('request.test.uid', a::text, TRUE);
  PERFORM public.register_push_device(p_token => 'ExponentPushToken[294a]', p_platform => 'ios', p_app_version => '1.0.3', p_os_version => '18', p_permission => 'granted');
  ASSERT (SELECT NOT quiet FROM public.push_devices WHERE user_id = a), 'an older server still registers, and not as quiet';
  PERFORM public.register_push_device(p_token => 'ExponentPushToken[294a]', p_platform => 'ios', p_quiet => TRUE);
  ASSERT (SELECT quiet FROM public.push_devices WHERE user_id = a) AND (SELECT reach FROM public.push_reach(a)) = 'on', 'a quiet phone can be reached';

  INSERT INTO public.push_answers (user_id, place, answer, platform, created_at) VALUES
    (a, 'opening', 'not_now', 'ios', now() - INTERVAL '2 minutes'), (a, 'opening', 'refused', 'ios', now()), (b, 'signup', 'allowed', 'android', now()), (t, 'signup', 'allowed', 'ios', now());

  BEGIN PERFORM public.admin_push_answers_report(d - 1, d); ASSERT FALSE, 'a creator read it';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('request.test.uid', boss::text, TRUE);
  r := public.admin_push_answers_report(d - 1, d);
  ASSERT jsonb_array_length(r -> 'answers') = 2, 'tests are left out ' || r;
  ASSERT (SELECT (x ->> 'refused')::int = 1 AND (x ->> 'not_now')::int = 0 FROM jsonb_array_elements(r -> 'answers') x WHERE x ->> 'place' = 'opening'), 'only the last word counts';
  ASSERT (SELECT (x ->> 'people')::int = 2 AND (x ->> 'quiet')::int = 1 AND (x ->> 'loud')::int = 0 AND (x ->> 'brands')::int = 1 FROM jsonb_array_elements(r -> 'joined') x), 'joined ' || r;
  ASSERT NOT has_table_privilege('authenticated', 'public.push_answers', 'SELECT') AND NOT has_table_privilege('authenticated', 'public.push_answers', 'INSERT'), 'server only';
  RAISE NOTICE 'push answers: all passed';
END $$;
ROLLBACK;
