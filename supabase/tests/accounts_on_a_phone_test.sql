-- Migration 302: every account signed in on a phone gets its notifications, and a broadcast
-- at night leaves the day free. Runs in one transaction and rolls back.
\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.person(p_name TEXT) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE i UUID := gen_random_uuid();
BEGIN
  INSERT INTO auth.users (id, email) VALUES (i, i || '@t.test');
  INSERT INTO public.profiles (id, email, name, role, is_test_user) VALUES (i, i || '@t.test', p_name, 'influencer', TRUE)
  ON CONFLICT (id) DO UPDATE SET role = 'influencer', name = EXCLUDED.name, is_test_user = TRUE;
  INSERT INTO public.influencer_profiles (user_id) VALUES (i) ON CONFLICT DO NOTHING;
  RETURN i;
END $$;
CREATE FUNCTION pg_temp.act(p_user UUID) RETURNS VOID LANGUAGE sql AS $$
  SELECT set_config('request.test.uid', p_user::TEXT, TRUE), set_config('request.jwt.claims', jsonb_build_object('sub', p_user)::TEXT, TRUE);
$$;
-- Who gets what is sent to this phone.
CREATE FUNCTION pg_temp.hears(p_token TEXT) RETURNS TEXT LANGUAGE sql AS $$
  SELECT coalesce(string_agg(p.name, ',' ORDER BY p.name), '') FROM public.push_devices d JOIN public.profiles p ON p.id = d.user_id
  WHERE d.expo_token = p_token AND d.disabled_at IS NULL AND d.permission = 'granted';
$$;

DO $$
DECLARE
  a uuid := pg_temp.person('A'); b uuid := pg_temp.person('B'); c uuid := pg_temp.person('C');
  t text := 'ExponentPushToken[one-phone]'; night timestamptz; bc uuid; p jsonb; n int;
BEGIN
  -- An old app names nobody: the phone moves to the account that is open.
  PERFORM pg_temp.act(a); PERFORM public.register_push_device(t, 'android');
  PERFORM pg_temp.act(b); PERFORM public.register_push_device(t, 'android');
  ASSERT pg_temp.hears(t) = 'B', 'old app: ' || pg_temp.hears(t);

  -- Naming an account cannot switch it back on. Opening it does.
  PERFORM public.register_push_device(t, 'android', p_keep => ARRAY[a]);
  ASSERT pg_temp.hears(t) = 'B', 'only the account itself can join: ' || pg_temp.hears(t);
  PERFORM pg_temp.act(a); PERFORM public.register_push_device(t, 'android', p_keep => ARRAY[b]);
  ASSERT pg_temp.hears(t) = 'A,B', 'both: ' || pg_temp.hears(t);

  -- Turned off in the phone's settings counts for both, and on again too.
  PERFORM public.register_push_device(t, 'android', p_permission => 'denied', p_keep => ARRAY[b]);
  ASSERT pg_temp.hears(t) = '', 'off for both';
  PERFORM public.register_push_device(t, 'android', p_keep => ARRAY[b]);
  ASSERT pg_temp.hears(t) = 'A,B', 'on for both';

  -- One broadcast, one sound.
  UPDATE public.push_devices SET last_seen_at = now() - INTERVAL '1 day' WHERE user_id = b;
  CREATE TEMP TABLE _bc_audience (user_id uuid) ON COMMIT DROP;
  INSERT INTO _bc_audience VALUES (a), (b), (c);
  SELECT count(*) INTO n FROM _bc_audience x JOIN public.push_devices d ON d.user_id = x.user_id AND d.disabled_at IS NULL AND d.permission = 'granted'
     AND NOT EXISTS (SELECT 1 FROM public.push_devices o JOIN _bc_audience oa ON oa.user_id = o.user_id
                      WHERE o.expo_token = d.expo_token AND o.disabled_at IS NULL AND o.permission = 'granted' AND (o.last_seen_at, o.id) > (d.last_seen_at, d.id));
  ASSERT n = 1, 'the phone rings once, not ' || n;
  ASSERT pg_get_functiondef('public.enqueue_broadcast_run'::regproc) LIKE '%o.expo_token = d.expo_token%', 'and the real one has the same rule';

  -- Signing out stops that account only.
  PERFORM public.unregister_push_device(t);
  ASSERT pg_temp.hears(t) = 'B', 'signed out: ' || pg_temp.hears(t);
  -- Somebody else signs in, and the app says nobody is left.
  PERFORM pg_temp.act(c); PERFORM public.register_push_device(t, 'android', p_keep => '{}');
  ASSERT pg_temp.hears(t) = 'C', 'handed on: ' || pg_temp.hears(t);

  -- A broadcast at night leaves the day free, one in the day does not.
  night := (now() AT TIME ZONE 'Asia/Kolkata')::DATE::TIMESTAMP AT TIME ZONE 'Asia/Kolkata' + INTERVAL '5 minutes';
  INSERT INTO public.notifications (user_id, type, title, created_at) VALUES (c, 'announcement', 'x', night);
  ASSERT public.notify_people(c) -> 0 ->> 'heard_today' = 'false', 'the card of a night broadcast';
  UPDATE public.notifications SET created_at = night + INTERVAL '7 hours' WHERE user_id = c;
  ASSERT public.notify_people(c) -> 0 ->> 'heard_today' = 'true', 'the card of a day broadcast';
  DELETE FROM public.notifications WHERE user_id = c;
  INSERT INTO public.notifications (user_id, type, title, created_at) VALUES (c, 'message', 'x', night);
  ASSERT public.notify_people(c) -> 0 ->> 'heard_today' = 'true', 'a person writing at night still counts';
  ASSERT pg_get_functiondef('public.notify_people'::regproc) LIKE '%d.sent_at >= p.midnight + INTERVAL ''6 hours''%', 'the push of a night broadcast';

  ASSERT NOT has_function_privilege('anon', 'public.register_push_device(text,text,text,text,text,boolean,uuid[])', 'EXECUTE'), 'signed in only';
  RAISE NOTICE 'accounts on a phone: all passed';
END $$;
ROLLBACK;
