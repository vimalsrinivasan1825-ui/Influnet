-- Level Up rules (migration 216), including the ways people would try to cheat.
-- Run against a throwaway database with every migration applied:
--   psql "$LOCAL_DB" -v ON_ERROR_STOP=1 -f supabase/tests/level_up_test.sql
-- Everything happens in one transaction that is rolled back.
BEGIN;

CREATE FUNCTION pg_temp.ok(p_ok BOOLEAN, p_what TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', p_what; END IF;
  RAISE NOTICE 'ok   %', p_what;
END $$;
CREATE FUNCTION pg_temp.uid(n INT) RETURNS UUID LANGUAGE sql IMMUTABLE AS
$$ SELECT ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
CREATE FUNCTION pg_temp.person(n INT, r public.user_role, nm TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES (pg_temp.uid(n), 'lvl' || n || '@influnet-audit.test', jsonb_build_object('name', nm, 'role', r));
  INSERT INTO public.profiles (id, email, name, role) VALUES (pg_temp.uid(n), 'lvl' || n || '@influnet-audit.test', nm, r)
    ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, name = EXCLUDED.name;
END $$;
CREATE FUNCTION pg_temp.points(n INT) RETURNS INT LANGUAGE sql AS
$$ SELECT coalesce(sum(points), 0)::INT FROM public.creator_stars WHERE user_id = pg_temp.uid(n) AND revoked_at IS NULL $$;
-- A brand request that arrived p_ago before now and was answered p_took later.
CREATE FUNCTION pg_temp.request(p_brand INT, p_creator INT, p_ago INTERVAL, p_took INTERVAL, p_status public.collab_status)
RETURNS UUID LANGUAGE sql AS $$
  INSERT INTO public.collab_requests (from_user_id, to_user_id, message, status, created_at, first_response_at)
  VALUES (pg_temp.uid(p_brand), pg_temp.uid(p_creator), 'hi', p_status, now() - p_ago, now() - p_ago + p_took) RETURNING id
$$;

SELECT pg_temp.person(1, 'influencer', 'Creator One'), pg_temp.person(2, 'influencer', 'Creator Two');
SELECT pg_temp.person(g, 'business_owner', 'Brand ' || g) FROM generate_series(100, 145) g;
INSERT INTO public.influencer_profiles (user_id, username) VALUES (pg_temp.uid(1), 'lvlone'), (pg_temp.uid(2), 'lvltwo')
  ON CONFLICT (user_id) DO UPDATE SET username = EXCLUDED.username;
INSERT INTO public.business_profiles (user_id, company_name) SELECT pg_temp.uid(g), 'Brand ' || g FROM generate_series(100, 145) g
  ON CONFLICT (user_id) DO UPDATE SET company_name = EXCLUDED.company_name;
UPDATE public.business_profiles SET approval_status = 'approved' WHERE user_id IN (SELECT pg_temp.uid(g) FROM generate_series(100, 145) g);

-- ── the switch ──
UPDATE public.level_up_settings SET enabled = false, started_at = NULL;
SELECT pg_temp.ok(public.level_up_refresh(pg_temp.uid(1), true) IS NULL, 'switched off: the creator gets nothing');
SELECT pg_temp.ok(public.get_creators_level_up(ARRAY[pg_temp.uid(1)]) = '[]'::jsonb, 'switched off: brands see nothing');
SELECT pg_temp.ok(pg_temp.points(1) = 0, 'switched off: no star is written');
UPDATE public.level_up_settings SET enabled = true;
SELECT pg_temp.ok((SELECT started_at IS NOT NULL FROM public.level_up_settings), 'switching on records the start');
UPDATE public.level_up_settings SET started_at = now() - INTERVAL '60 days';

-- ── the ladder ──
SELECT pg_temp.ok(ARRAY(SELECT public.creator_level_for(n) FROM unnest(ARRAY[0,9999,10000,24999,25000,50000,100000,499999,500000,750000,1000000,3000000,5000000,90000000]::BIGINT[]) n)
  = ARRAY[1,1,2,2,3,4,5,5,6,7,8,9,10,10]::SMALLINT[], 'every level boundary');

-- ── opening the app ──
SELECT pg_temp.ok(jsonb_array_length(public.level_up_refresh(pg_temp.uid(1), true) -> 'new_stars') = 1, 'first open of the day pays');
SELECT pg_temp.ok(jsonb_array_length(public.level_up_refresh(pg_temp.uid(1), true) -> 'new_stars') = 0, 'second open of the day does not');
SELECT pg_temp.ok(pg_temp.points(1) = 1, 'one star for the day');
SELECT pg_temp.ok(public.level_up_refresh(pg_temp.uid(100), true) IS NULL, 'a brand has no level up');
SELECT pg_temp.ok(public.level_up_refresh(pg_temp.uid(1), false) -> 'level' = 'null'::jsonb, 'no proven account: no level');

-- ── accounts: typed is not proven ──
UPDATE public.influencer_profiles SET instagram_handle = 'lvlone', youtube_handle = '@LvlOne', facebook_handle = 'lvlone', linkedin_handle = 'lvlone' WHERE user_id = pg_temp.uid(1);
INSERT INTO public.social_snapshots (user_id, platform, handle, follower_count) VALUES
  (pg_temp.uid(1), 'instagram', 'lvlone', 18400), (pg_temp.uid(1), 'youtube', '@lvlone', 9000000), (pg_temp.uid(1), 'linkedin', 'lvlone', 700000);
INSERT INTO public.social_account_claims (user_id, platform, handle, code, status, expires_at, verified_at)
  VALUES (pg_temp.uid(1), 'instagram', 'lvlone', 'x', 'verified', now(), now());
SELECT pg_temp.ok((r ->> 'level')::INT = 2 AND (r ->> 'followers')::BIGINT = 18400, 'an unproven 9M YouTube does not count') FROM public.level_up_refresh(pg_temp.uid(1)) r;
SELECT pg_temp.ok(pg_temp.points(1) = 11, 'Instagram verified: 10 stars');
INSERT INTO public.social_account_claims (user_id, platform, handle, code, status, expires_at, verified_at)
  VALUES (pg_temp.uid(1), 'linkedin', 'lvlone', 'x', 'verified', now(), now()), (pg_temp.uid(1), 'facebook', 'lvlone', 'x', 'verified', now(), now());
SELECT pg_temp.ok((r ->> 'followers')::BIGINT = 18400, 'LinkedIn is a badge account, not a level account') FROM public.level_up_refresh(pg_temp.uid(1)) r;
SELECT pg_temp.ok(pg_temp.points(1) = 31, 'two more networks: 20 stars');
-- A second Instagram after the first: no second payment.
UPDATE public.influencer_profiles SET instagram_handle = 'lvlone2' WHERE user_id = pg_temp.uid(1);
INSERT INTO public.social_account_claims (user_id, platform, handle, code, status, expires_at, verified_at)
  VALUES (pg_temp.uid(1), 'instagram', 'lvlone2', 'x', 'verified', now(), now());
SELECT pg_temp.ok((r ->> 'followers')::BIGINT = 0, 'followers of the old name do not follow the new one') FROM public.level_up_refresh(pg_temp.uid(1)) r;
SELECT pg_temp.ok(pg_temp.points(1) = 31, 'verifying another Instagram pays nothing');
UPDATE public.influencer_profiles SET instagram_handle = 'lvlone' WHERE user_id = pg_temp.uid(1);

-- ── portfolio ──
ALTER TABLE public.creator_portfolio_items DISABLE TRIGGER USER;
INSERT INTO public.creator_portfolio_items (user_id, title, platform, content_url) SELECT pg_temp.uid(1), 'Work ' || g, 'other', 'https://example.com/' || g FROM generate_series(1, 4) g;
SELECT public.level_up_refresh(pg_temp.uid(1));
SELECT pg_temp.ok(pg_temp.points(1) = 35, 'four works: 4 stars');
DELETE FROM public.creator_portfolio_items WHERE user_id = pg_temp.uid(1);
INSERT INTO public.creator_portfolio_items (user_id, title, platform, content_url) SELECT pg_temp.uid(1), 'Again ' || g, 'other', 'https://example.com/' || g FROM generate_series(1, 9) g;
SELECT public.level_up_refresh(pg_temp.uid(1));
SELECT pg_temp.ok(pg_temp.points(1) = 36, 'delete and add again: only the fifth work pays');
SELECT pg_temp.ok((SELECT count(*) FROM public.creator_stars WHERE user_id = pg_temp.uid(1) AND action = 'portfolio') = 5, 'never more than five works');

-- ── replies ──
SELECT pg_temp.request(100, 2, '30 days', '59 minutes', 'accepted'), pg_temp.request(101, 2, '30 days', '61 minutes', 'declined'),
       pg_temp.request(102, 2, '30 days', '5 hours', 'accepted'), pg_temp.request(103, 2, '30 days', '11 hours', 'declined'),
       pg_temp.request(104, 2, '30 days', '13 hours', 'accepted');
SELECT public.level_up_refresh(pg_temp.uid(2));
SELECT pg_temp.ok(pg_temp.points(2) = 5 + 3 + 3 + 1, 'replies pay 5, 3, 3, 1 and nothing after 12 hours; no earns the same as yes');
SELECT pg_temp.request(100, 2, '30 days', '58 minutes', 'declined');
SELECT public.level_up_refresh(pg_temp.uid(2));
SELECT pg_temp.ok(pg_temp.points(2) = 12, 'a second reply to the same brand on the same day pays nothing');
DELETE FROM public.creator_stars WHERE user_id = pg_temp.uid(2); DELETE FROM public.collab_requests WHERE to_user_id = pg_temp.uid(2);
SELECT pg_temp.request(100, 2, INTERVAL '2 hours' + g * INTERVAL '1 second', '1 minute', 'declined') FROM generate_series(1, 6) g;
SELECT public.level_up_refresh(pg_temp.uid(2));
SELECT pg_temp.ok(pg_temp.points(2) = 5, 'six fake requests from one brand on one day pay once');
SELECT public.level_up_refresh(pg_temp.uid(2));
SELECT pg_temp.ok(pg_temp.points(2) = 5, 'and still once when the app asks again');
DELETE FROM public.creator_stars WHERE user_id = pg_temp.uid(2); DELETE FROM public.collab_requests WHERE to_user_id = pg_temp.uid(2);
SELECT pg_temp.request(100 + g, 2, date_trunc('minute', now() - date_trunc('month', now() - INTERVAL '40 days' ) - INTERVAL '10 days'), '1 minute', 'declined') FROM generate_series(0, 44) g;
SELECT public.level_up_refresh(pg_temp.uid(2));
SELECT pg_temp.ok((SELECT count(*) FROM public.creator_stars WHERE user_id = pg_temp.uid(2)) = 30, '45 quick replies in a month: the first 30 pay');
UPDATE public.level_up_settings SET started_at = now() - INTERVAL '1 day';
DELETE FROM public.creator_stars WHERE user_id = pg_temp.uid(2);
SELECT public.level_up_refresh(pg_temp.uid(2));
SELECT pg_temp.ok(pg_temp.points(2) = 0, 'replies from before the launch pay nothing');
DELETE FROM public.collab_requests WHERE to_user_id = pg_temp.uid(2);

-- the clock itself: written once, by the database
INSERT INTO public.collab_requests (id, from_user_id, to_user_id, message, created_at) VALUES (pg_temp.uid(900), pg_temp.uid(100), pg_temp.uid(2), 'hi', now() - INTERVAL '30 minutes');
UPDATE public.collab_requests SET status = 'on_hold' WHERE id = pg_temp.uid(900);
SELECT pg_temp.ok((SELECT first_response_at IS NULL FROM public.collab_requests WHERE id = pg_temp.uid(900)), 'putting on hold is not a reply');
UPDATE public.collab_requests SET status = 'declined' WHERE id = pg_temp.uid(900);
SELECT pg_temp.ok((SELECT first_response_at IS NOT NULL FROM public.collab_requests WHERE id = pg_temp.uid(900)), 'saying no is a reply');
SELECT public.level_up_refresh(pg_temp.uid(2));
UPDATE public.collab_requests SET status = 'pending' WHERE id = pg_temp.uid(900);
UPDATE public.collab_requests SET status = 'declined' WHERE id = pg_temp.uid(900);
SELECT public.level_up_refresh(pg_temp.uid(2));
SELECT pg_temp.ok(pg_temp.points(2) = 5, 'reopen and decline again: paid once');
UPDATE public.collab_requests SET status = 'pending' WHERE id = pg_temp.uid(900);

-- as the creator, straight through the REST API
SELECT set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(2), 'role', 'authenticated')::text, true);
-- Hosted projects grant this by default; a bare local database does not.
GRANT SELECT, UPDATE ON public.collab_requests TO authenticated;
SET LOCAL ROLE authenticated;
UPDATE public.collab_requests SET created_at = now(), first_response_at = now() - INTERVAL '1 hour' WHERE id = '00000000-0000-4000-8000-000000000900';
DO $$ BEGIN
  BEGIN PERFORM 1 FROM public.creator_stars; RAISE EXCEPTION 'FAILED: a client can read the star table';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO public.creator_stars (user_id, action, points, dedupe_key) VALUES (auth.uid(), 'open', 10, 'mine'); RAISE EXCEPTION 'FAILED: a client can write stars';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN UPDATE public.level_up_settings SET enabled = false; RAISE EXCEPTION 'FAILED: a client can flip the switch';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.level_up_refresh(auth.uid(), true); RAISE EXCEPTION 'FAILED: a client can call level_up_refresh';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.get_creators_level_up(ARRAY[auth.uid()]); RAISE EXCEPTION 'FAILED: a client can call get_creators_level_up';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.admin_level_up_report(); RAISE EXCEPTION 'FAILED: a creator can read the console report';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.admin_set_star_removed(1, true, 'x'); RAISE EXCEPTION 'FAILED: a creator can remove stars';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT pg_temp.ok((SELECT created_at < now() - INTERVAL '29 minutes' AND first_response_at = (SELECT max(first_response_at) FROM public.collab_requests WHERE id = pg_temp.uid(900))
  AND first_response_at >= created_at + INTERVAL '29 minutes' FROM public.collab_requests WHERE id = pg_temp.uid(900)), 'a client cannot move either clock');
SELECT pg_temp.ok(true, 'a client can neither read, write nor call any of it');

-- ── usual reply time and the fast replier badge ──
DELETE FROM public.collab_requests WHERE to_user_id = pg_temp.uid(2);
SELECT pg_temp.request(100 + g, 2, '20 days', '20 minutes', 'accepted') FROM generate_series(1, 4) g;
SELECT pg_temp.ok(NOT (f.request_count = 5), 'four requests') , pg_temp.ok(NOT 'fast_replier' = ANY (public.creator_badges_for(false, f.request_count, f.reply_minutes, 0, NULL, 0, 0, 0)), 'four fast replies: no badge yet')
  FROM public.creator_level_up_facts(ARRAY[pg_temp.uid(2)]) f;
SELECT pg_temp.request(110, 2, '20 days', '20 minutes', 'accepted');
SELECT pg_temp.ok(public.level_up_refresh(pg_temp.uid(2)) -> 'badges' @> '[{"key":"fast_replier","new":true}]', 'five fast replies: fast replier');
INSERT INTO public.collab_requests (from_user_id, to_user_id, message, created_at) SELECT pg_temp.uid(120 + g), pg_temp.uid(2), 'hi', now() - INTERVAL '3 days' FROM generate_series(1, 6) g;
SELECT pg_temp.ok(NOT public.level_up_refresh(pg_temp.uid(2)) -> 'badges' @> '[{"key":"fast_replier"}]', 'ignoring six brands loses it');
SELECT pg_temp.ok((public.get_creators_level_up(ARRAY[pg_temp.uid(2)]) -> 0 ->> 'reply_minutes')::INT = 525600, 'and the brand sees a slow replier');

-- ── ratings ──
INSERT INTO public.campaign_projects (id, title, owner_user_id, counterparty_user_id, created_by_user_id, status) OVERRIDING SYSTEM VALUE
  SELECT 990000 + g, 'P' || g, pg_temp.uid(100 + g), pg_temp.uid(2), pg_temp.uid(100 + g), 'active' FROM generate_series(1, 4) g;
ALTER TABLE public.campaign_projects DISABLE TRIGGER USER;
UPDATE public.campaign_projects SET status = 'completed' WHERE id BETWEEN 990001 AND 990003;
ALTER TABLE public.campaign_projects ENABLE TRIGGER USER;
ALTER TABLE public.reviews DISABLE TRIGGER USER;
DELETE FROM public.creator_stars WHERE user_id = pg_temp.uid(2);
INSERT INTO public.reviews (project_id, from_user_id, to_user_id, rating) VALUES
  (990001, pg_temp.uid(101), pg_temp.uid(2), 5), (990002, pg_temp.uid(102), pg_temp.uid(2), 4), (990003, pg_temp.uid(103), pg_temp.uid(2), 5), (990004, pg_temp.uid(104), pg_temp.uid(2), 5);
SELECT pg_temp.ok(r -> 'badges' @> '[{"key":"first_collab"},{"key":"top_rated"}]', '4.7 from three brands: top rated and first collab') FROM public.level_up_refresh(pg_temp.uid(2)) r;
SELECT pg_temp.ok((SELECT sum(points) FROM public.creator_stars WHERE user_id = pg_temp.uid(2) AND action = 'rated') = 28, 'ratings pay 10 + 8 + 10; an unfinished project pays nothing');

-- ── celebrations happen once ──
SELECT pg_temp.ok((r ->> 'celebrated_level')::INT = 0 AND (r ->> 'level')::INT = 2, 'level 2 is waiting to be celebrated') FROM public.level_up_refresh(pg_temp.uid(1)) r;
SELECT public.level_up_seen(pg_temp.uid(1), 9, ARRAY['verified']);
SELECT pg_temp.ok((r ->> 'celebrated_level')::INT = 2, 'marking level 9 seen only marks the level held') FROM public.level_up_refresh(pg_temp.uid(1)) r;
SELECT pg_temp.ok(r -> 'badges' @> '[{"key":"verified","new":false},{"key":"everywhere","new":true}]', 'a seen badge is not new again') FROM public.level_up_refresh(pg_temp.uid(1)) r;

-- ── the team ──
SELECT pg_temp.person(300, 'admin', 'Super'), pg_temp.person(301, 'admin', 'Staff view'), pg_temp.person(302, 'admin', 'Staff none');
UPDATE public.profiles SET is_super_admin = true WHERE id = pg_temp.uid(300);
INSERT INTO public.admin_members (user_id, tier, permissions, created_by) VALUES
  (pg_temp.uid(301), 'staff', '{"level_up":"view"}', pg_temp.uid(300)), (pg_temp.uid(302), 'staff', '{"users":"manage"}', pg_temp.uid(300));
CREATE TEMP TABLE star AS SELECT id, points FROM public.creator_stars WHERE user_id = pg_temp.uid(1) AND dedupe_key = 'verify:instagram';
GRANT SELECT ON star TO authenticated;
CREATE TEMP TABLE before AS SELECT pg_temp.points(1) AS n;
SELECT set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(301), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  PERFORM public.admin_level_up_report();
  BEGIN PERFORM public.admin_set_star_removed((SELECT id FROM star), true, 'x'); RAISE EXCEPTION 'FAILED: view-only staff can remove stars';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-000000000302', 'role', 'authenticated')::text, true);
DO $$ BEGIN
  BEGIN PERFORM public.admin_level_up_report(); RAISE EXCEPTION 'FAILED: staff without the section can read it';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-000000000300', 'role', 'authenticated')::text, true);
SELECT public.admin_set_star_removed((SELECT id FROM star), true, 'Fake account') IS NOT NULL AS removed;
RESET ROLE;
SELECT pg_temp.ok(pg_temp.points(1) = (SELECT n FROM before) - 10, 'a removed star leaves the total');
SELECT public.level_up_refresh(pg_temp.uid(1));
SELECT pg_temp.ok(pg_temp.points(1) = (SELECT n FROM before) - 10, 'and cannot be earned again');
SELECT pg_temp.ok((SELECT revoked_by = pg_temp.uid(300) AND revoke_reason = 'Fake account' FROM public.creator_stars WHERE id = (SELECT id FROM star)), 'with who and why on record');
SET LOCAL ROLE authenticated;
SELECT pg_temp.ok((r -> 'summary' ->> 'removed')::INT = 1 AND (r ->> 'total')::INT >= 2, 'the console report adds up') FROM public.admin_level_up_report() r;
SELECT pg_temp.ok((public.admin_level_up_history('00000000-0000-4000-8000-000000000001') ->> 'total')::INT >= 9, 'and lists every star');
SELECT public.admin_set_star_removed((SELECT id FROM star), false) IS NOT NULL AS restored;
RESET ROLE;
SELECT pg_temp.ok(pg_temp.points(1) = (SELECT n FROM before), 'a mistake can be put back');

ROLLBACK;
