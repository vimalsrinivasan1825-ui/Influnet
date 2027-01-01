-- Migrations 292 and 293: reminders on each person's own day, and a second one when ignored.
-- Runs in one transaction and rolls back. Works at any hour of the day.
\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.person(p_name TEXT, p_role TEXT DEFAULT 'influencer') RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE i UUID := gen_random_uuid();
BEGIN
  INSERT INTO auth.users (id, email) VALUES (i, i || '@t.test');
  INSERT INTO public.profiles (id, email, name, role, is_test_user) VALUES (i, i || '@t.test', p_name, p_role::public.user_role, TRUE)
  ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, name = EXCLUDED.name, is_test_user = TRUE;
  UPDATE public.profiles SET created_at = now() - INTERVAL '40 days', last_active_at = now() - INTERVAL '4 days' WHERE id = i;
  IF p_role = 'influencer' THEN INSERT INTO public.influencer_profiles (user_id) VALUES (i) ON CONFLICT DO NOTHING; END IF;
  RETURN i;
END $$;
-- Used Influnet `p_ago` days ago in these hours.
CREATE FUNCTION pg_temp.used(p_user UUID, p_ago INT, p_hours INT[], p_platform TEXT DEFAULT 'android') RETURNS VOID LANGUAGE sql AS $$
  INSERT INTO public.user_daily_activity (user_id, day_ist, platform, hours_bitmap)
  SELECT p_user, (now() AT TIME ZONE 'Asia/Kolkata')::DATE - p_ago, p_platform, (SELECT sum(1 << h)::INT FROM unnest(p_hours) h);
$$;
CREATE FUNCTION pg_temp.row(p_user UUID, p_reason TEXT, p_slot INT, p_held BOOLEAN DEFAULT FALSE) RETURNS JSONB LANGUAGE sql AS $$
  SELECT jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('user_id', p_user, 'reason', p_reason, 'variant', 0, 'title', 'x', 'channel', 'push', 'held', p_held, 'slot', p_slot)));
$$;
CREATE FUNCTION pg_temp.looked_at(p_user UUID) RETURNS BOOLEAN LANGUAGE sql AS $$
  SELECT EXISTS (SELECT 1 FROM jsonb_array_elements(public.notify_people()) x WHERE (x ->> 'id')::UUID = p_user);
$$;

DO $$
DECLARE
  early uuid := pg_temp.person('Early'); late uuid := pg_temp.person('Late'); fresh uuid := pg_temp.person('Fresh');
  held uuid := pg_temp.person('Held'); brand uuid := pg_temp.person('Brand', 'business_owner');
  h int := extract(hour FROM now() AT TIME ZONE 'Asia/Kolkata')::int;
  p jsonb; o jsonb;
BEGIN
  ASSERT (SELECT from_hour = 6 AND usual_hour = 9 AND per_day = 2 FROM public.nudge_settings), 'the new hours are set';

  -- 1. Their own morning: the first hour of each day, not the busiest one.
  FOR i IN 1..5 LOOP PERFORM pg_temp.used(early, i, ARRAY[6, 13, 20]); PERFORM pg_temp.used(late, i, ARRAY[11, 13]); END LOOP;
  PERFORM pg_temp.used(early, 6, ARRAY[0, 1]);              -- one night, still up: not a morning
  PERFORM pg_temp.used(late, 1, ARRAY[10], 'web');          -- the same day on a second device
  PERFORM pg_temp.used(fresh, 1, ARRAY[7]); PERFORM pg_temp.used(fresh, 2, ARRAY[7]);
  ASSERT public.nudge_usual_hour(early) = 6, 'early: ' || coalesce(public.nudge_usual_hour(early)::text, 'null');
  ASSERT public.nudge_usual_hour(late) = 11, 'late: ' || coalesce(public.nudge_usual_hour(late)::text, 'null');
  ASSERT public.nudge_usual_hour(fresh) IS NULL, 'two days are too few to know';
  ASSERT public.nudge_evening_hour(early) = 20 AND public.nudge_evening_hour(late) IS NULL, 'evenings';

  -- 2. The facts.
  p := public.notify_people(early) -> 0;
  ASSERT (p ->> 'usual_hour')::int = 6 AND (p ->> 'evening_hour')::int = 20 AND p -> 'sent_today' = '[]' AND p ->> 'heard_today' = 'false', 'facts ' || p;
  SELECT x INTO o FROM jsonb_array_elements(p -> 'options') x WHERE x ->> 'reason' = 'away';
  ASSERT (o #>> '{detail,days}')::int = 4 AND (o #>> '{detail,count}')::int = 0, 'away ' || coalesce(o::text, 'missing');
  UPDATE public.profiles SET last_active_at = now() - INTERVAL '1 day' WHERE id = late;
  ASSERT NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.notify_people(late) -> 0 -> 'options') x WHERE x ->> 'reason' = 'away'), 'a day off is not away';

  -- 3. Two a day at most, whoever asks, and an old server that names no slot gets one.
  ASSERT (SELECT count(*) FROM public.notify_claim(pg_temp.row(early, 'star', NULL))) = 1, 'the first';
  ASSERT (SELECT count(*) FROM public.notify_claim(pg_temp.row(early, 'viewed', NULL))) = 0, 'an old server stops at one';
  ASSERT (SELECT count(*) FROM public.notify_claim(pg_temp.row(early, 'viewed', 2))) = 1, 'the second';
  ASSERT (SELECT count(*) FROM public.notify_claim(pg_temp.row(early, 'setup', 2))) = 0, 'never a third';
  p := public.notify_people(early) -> 0;
  ASSERT jsonb_array_length(p -> 'sent_today') = 2 AND p ->> 'heard_today' = 'false' AND p ->> 'told_today' = 'reminder', 'both are known ' || p;
  PERFORM public.notify_claim(pg_temp.row(held, 'star', 1, TRUE)); PERFORM public.notify_claim(pg_temp.row(held, 'viewed', 2, TRUE)); PERFORM public.notify_claim(pg_temp.row(held, 'setup', 2, TRUE));
  ASSERT (SELECT count(*) FROM public.nudge_held WHERE user_id = held) = 2 AND NOT EXISTS (SELECT 1 FROM public.nudge_log WHERE user_id = held), 'held back the same way';

  -- 3b. What was only written down says so (297), so it can be left out when they are let in.
  ASSERT (SELECT count(*) = 2 AND bool_and((x ->> 'held')::BOOLEAN) FROM jsonb_array_elements(public.notify_people(held) -> 0 -> 'history') x), 'written down, never sent';
  ASSERT (SELECT count(*) > 0 AND NOT bool_or((x ->> 'held')::BOOLEAN) FROM jsonb_array_elements(public.notify_people(early) -> 0 -> 'history') x), 'really sent';
  ASSERT (SELECT share_percent = 100 FROM public.nudge_settings), 'everyone, until a share is set';
  ASSERT (SELECT chosen = '{}' FROM public.nudge_settings), 'nobody is chosen by name';

  -- 4. The timer looks again only in the second half of the day, and never after two.
  UPDATE public.nudge_settings SET mode = 'test', from_hour = 0, until_hour = 24, usual_hour = 0;
  DELETE FROM public.user_daily_activity;
  UPDATE public.profiles SET last_active_at = now() - INTERVAL '4 days' WHERE id = late;
  ASSERT pg_temp.looked_at(late), 'nothing sent yet';
  PERFORM public.notify_claim(pg_temp.row(late, 'star', 1));
  ASSERT pg_temp.looked_at(late) = (h >= 15), 'after the first, at ' || h;
  UPDATE public.nudge_settings SET per_day = 1;
  ASSERT NOT pg_temp.looked_at(late), 'one a day when it is set to one';
  UPDATE public.nudge_settings SET per_day = 2;
  ASSERT NOT pg_temp.looked_at(early) AND NOT pg_temp.looked_at(held), 'two is the end of it';

  -- Looked at before the hour turned in India (at half past in UTC): look again (293).
  UPDATE public.nudge_settings SET per_day = 2;
  INSERT INTO public.nudge_seen (user_id, at) VALUES (fresh, date_trunc('hour', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata' - INTERVAL '1 minute')
  ON CONFLICT (user_id) DO UPDATE SET at = EXCLUDED.at;
  ASSERT pg_temp.looked_at(fresh), 'a new hour in India';
  UPDATE public.nudge_seen SET at = now() WHERE user_id = fresh;
  ASSERT NOT pg_temp.looked_at(fresh), 'once an hour';
  -- Three days away is three calendar days, so it reaches them in their own hour.
  UPDATE public.profiles SET last_active_at = (now() AT TIME ZONE 'Asia/Kolkata')::DATE::TIMESTAMP AT TIME ZONE 'Asia/Kolkata' - INTERVAL '2 days 1 minute' WHERE id = fresh;
  ASSERT EXISTS (SELECT 1 FROM jsonb_array_elements(public.notify_people(fresh) -> 0 -> 'options') x WHERE x ->> 'reason' = 'away'), 'three days ago, late in the evening';

  -- 5. A live notice is heard, our own reminder in the bell is not.
  INSERT INTO public.notifications (user_id, type, title) VALUES (fresh, 'nudge', 'x');
  ASSERT public.notify_people(fresh) -> 0 ->> 'heard_today' = 'false', 'the reminder itself';
  INSERT INTO public.notifications (user_id, type, title) VALUES (fresh, 'message', 'x');
  ASSERT public.notify_people(fresh) -> 0 ->> 'heard_today' = 'true', 'a message';

  -- 6. Coming back is the goal of the ones that only ask for that.
  UPDATE public.nudge_log SET reason = 'morning', returned_at = now() WHERE user_id = late;
  PERFORM public.nudge_mark_goals();
  ASSERT (SELECT acted_at IS NOT NULL FROM public.nudge_log WHERE user_id = late), 'came back after a good morning';
  ASSERT NOT public.nudge_goal_met('one_place', late, NULL, now() - INTERVAL '1 day'), 'no request yet';

  -- 7. The older Instagram job still takes the first place of the day, without an error.
  PERFORM * FROM public.claim_instagram_verify_later(10);

  ASSERT (SELECT count(*) FROM public.nudge_kinds WHERE key IN ('morning', 'streak_tonight', 'away', 'one_place', 'quieter') AND mode = 'test') = 5, 'new messages reach test accounts only';
  ASSERT NOT has_function_privilege('authenticated', 'public.nudge_evening_hour(uuid)', 'EXECUTE') AND NOT has_function_privilege('authenticated', 'public.nudge_usual_hour(uuid)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.notify_claim(jsonb, uuid[])', 'EXECUTE'), 'nobody reads another person''s hours';
  RAISE NOTICE 'personal mornings: all passed (at % in India)', h;
END $$;
ROLLBACK;
