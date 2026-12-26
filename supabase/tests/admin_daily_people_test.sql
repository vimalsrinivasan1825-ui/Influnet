\set ON_ERROR_STOP on
\set QUIET on
\pset pager off
\o /dev/null

-- Migration 219: the people behind a daily number, and customer platforms.
--   * for every metric and day, the list is exactly as long as the number
--   * names need Customers or Users access, not Analytics alone
--   * a deleted account is listed without a link
--   * platform counts and the platform filter agree
--
-- Run after the harness + all migrations (see README). Rolled back at the end.

BEGIN;
CREATE OR REPLACE FUNCTION t_check(label text, cond boolean) RETURNS void
LANGUAGE plpgsql AS $$ BEGIN
  IF cond IS TRUE THEN RAISE NOTICE 'PASS  %', label;
  ELSE RAISE EXCEPTION 'FAIL  %', label; END IF;
END $$;

INSERT INTO auth.users (id, email)
SELECT ('b9000000-0000-0000-0000-00000000000' || n)::uuid, 'daily' || n || '@test.com' FROM generate_series(1, 6) n;
SELECT public.provision_admin('b9000000-0000-0000-0000-000000000001', 'daily1@test.com', 'Super', true);
SELECT public.provision_admin('b9000000-0000-0000-0000-000000000002', 'daily2@test.com', 'Analyst');
UPDATE public.admin_members SET tier = 'staff', permissions = '{"analytics":"view"}' WHERE user_id = 'b9000000-0000-0000-0000-000000000002';

SET LOCAL session_replication_role = replica;  -- fixtures only: skip unrelated triggers
INSERT INTO public.profiles (id, role, email, name, phone, created_at, verified_at) VALUES
  ('b9000000-0000-0000-0000-000000000003', 'influencer',     'daily3@test.com', 'Asha',  '+919800000003', now(), now()),
  ('b9000000-0000-0000-0000-000000000004', 'business_owner', 'daily4@test.com', 'Ravi',  '+919800000004', now() - interval '1 day', NULL),
  ('b9000000-0000-0000-0000-000000000005', 'influencer',     'daily5@test.com', 'Quiet', NULL, now() - interval '40 days', NULL);
INSERT INTO public.user_daily_activity (user_id, day_ist, platform, first_seen_at, last_seen_at)
SELECT u::uuid, (now() AT TIME ZONE 'Asia/Kolkata')::date - ago, pl, now() - make_interval(days => ago), now() - make_interval(days => ago)
FROM (VALUES ('b9000000-0000-0000-0000-000000000003', 0, 'ios'), ('b9000000-0000-0000-0000-000000000003', 0, 'web'),
             ('b9000000-0000-0000-0000-000000000003', 3, 'web'), ('b9000000-0000-0000-0000-000000000004', 0, 'android'),
             ('b9000000-0000-0000-0000-000000000005', 20, 'unknown')) v(u, ago, pl);
INSERT INTO public.deleted_accounts (user_id, role, deleted_via, city) VALUES (gen_random_uuid(), 'influencer', 'admin', 'Chennai');
INSERT INTO public.collab_requests (id, from_user_id, to_user_id, status, created_at, updated_at) VALUES
  ('b9000000-0000-0000-0000-0000000000a1', 'b9000000-0000-0000-0000-000000000004', 'b9000000-0000-0000-0000-000000000003', 'accepted', now() - interval '1 day', now());
INSERT INTO public.project_proposals (collab_request_id, proposed_by, title, status) VALUES
  ('b9000000-0000-0000-0000-0000000000a1', 'b9000000-0000-0000-0000-000000000004', 'T', 'pending');
INSERT INTO public.campaign_projects (id, owner_user_id, counterparty_user_id, title, status, completed_at) OVERRIDING SYSTEM VALUE VALUES
  (990001, 'b9000000-0000-0000-0000-000000000004', 'b9000000-0000-0000-0000-000000000003', 'P', 'completed', now());
INSERT INTO public.campaigns (id, business_user_id, title, status, published_at) VALUES
  ('b9000000-0000-0000-0000-0000000000c1', 'b9000000-0000-0000-0000-000000000004', 'C', 'live', now());
INSERT INTO public.campaign_applications (campaign_id, creator_user_id, pitch) VALUES
  ('b9000000-0000-0000-0000-0000000000c1', 'b9000000-0000-0000-0000-000000000003', 'Hi');
INSERT INTO public.project_payments (project_id, stage_key, amount, status, payer_id, paid_at) VALUES
  (990001, 'advance_payment', 1000, 'paid', 'b9000000-0000-0000-0000-000000000004', now());
INSERT INTO public.pro_orders (razorpay_order_id, user_id, amount_paise, status, paid_at) VALUES
  ('order_daily_1', 'b9000000-0000-0000-0000-000000000003', 100, 'paid', now());
SET LOCAL session_replication_role = origin;

SELECT set_config('request.test.uid', 'b9000000-0000-0000-0000-000000000001', true);

DO $$
DECLARE d JSONB; k TEXT; n INT; hit INT;
BEGIN
  FOREACH k IN ARRAY ARRAY['signups_creators','signups_businesses','verified','deletions','dau','wau','mau','new_active',
    'requests_sent','requests_accepted','proposals_sent','projects_created','projects_completed','campaigns_published',
    'applications','payments_paid','pro_paid'] LOOP
    hit := 0;
    FOR d IN SELECT * FROM jsonb_array_elements(public.admin_daily_metrics((now() AT TIME ZONE 'Asia/Kolkata')::date - 30, (now() AT TIME ZONE 'Asia/Kolkata')::date)) LOOP
      n := (public.admin_daily_people((d->>'day')::date, k)->>'total')::int;
      IF n <> (d->>k)::int THEN RAISE EXCEPTION 'FAIL  % on %: number %, list %', k, d->>'day', d->>k, n; END IF;
      hit := hit + n;
    END LOOP;
    PERFORM t_check(k || ': list matches the number on all 31 days (' || hit || ' rows)', hit > 0);
  END LOOP;
END $$;

SELECT t_check('a request names both sides', (r->>'name', r->>'other_name') = ('Ravi', 'Asha'))
  FROM (SELECT public.admin_daily_people((now() AT TIME ZONE 'Asia/Kolkata')::date, 'requests_accepted')->'rows'->0 AS r) x;
SELECT t_check('a deleted account has no link, but keeps role and city', r->>'user_id' IS NULL AND r->>'role' = 'influencer' AND r->>'city' = 'Chennai')
  FROM (SELECT public.admin_daily_people((now() AT TIME ZONE 'Asia/Kolkata')::date, 'deletions')->'rows'->0 AS r) x;
SELECT t_check('pages do not overlap', (a->0->>'user_id') <> (b->0->>'user_id') AND jsonb_array_length(a) = 1)
  FROM (SELECT public.admin_daily_people((now() AT TIME ZONE 'Asia/Kolkata')::date, 'mau', 1, 0)->'rows' AS a,
               public.admin_daily_people((now() AT TIME ZONE 'Asia/Kolkata')::date, 'mau', 1, 1)->'rows' AS b) x;

SELECT t_check('platform counts per role',
    (s->'influencer'->>'ios', s->'influencer'->>'web', s->'influencer'->>'android', s->'influencer'->>'unknown', s->'business_owner'->>'android') = ('1', '1', '0', '1', '1'))
  FROM (SELECT public.admin_customer_tracking(p_search => 'daily')->'summary'->'by_role' AS s) x;
SELECT t_check('filter ' || p, (public.admin_customer_tracking(p_search => 'daily', p_platform => p)->>'total')::int = want)
  FROM (VALUES ('ios', 1), ('web', 1), ('android', 1), ('unknown', 1)) v(p, want);
SELECT t_check('first platform used comes first', r->'platforms' = '["web", "ios"]' AND r ? 'created_at')
  FROM (SELECT public.admin_customer_tracking(p_search => 'daily3')->'rows'->0 AS r) x;

-- Analytics alone: the totals, never the names.
SELECT set_config('request.test.uid', 'b9000000-0000-0000-0000-000000000002', true);
SELECT t_check('analytics-only staff still read the totals', jsonb_array_length(public.admin_daily_metrics(current_date, current_date)) = 1);
CREATE FUNCTION t_opens() RETURNS boolean LANGUAGE plpgsql AS $$ BEGIN
  PERFORM public.admin_daily_people(current_date, 'dau'); RETURN true;
EXCEPTION WHEN insufficient_privilege THEN RETURN false; END $$;
SELECT t_check('analytics-only staff cannot open the people', NOT t_opens());
UPDATE public.admin_members SET permissions = '{"analytics":"view","customers":"view"}' WHERE user_id = 'b9000000-0000-0000-0000-000000000002';
SELECT t_check('with Customers they can', t_opens());
SELECT set_config('request.test.uid', 'b9000000-0000-0000-0000-000000000003', true);
SELECT t_check('a creator cannot', NOT t_opens());
SELECT t_check('nobody signed in can call the inner query', NOT has_function_privilege('authenticated', 'public.daily_metric_events(date,text)', 'execute')
  AND NOT has_function_privilege('anon', 'public.admin_daily_people(date,text,int,int)', 'execute')
  AND NOT has_function_privilege('anon', 'public.admin_customer_tracking(text,text,text,text,text,int,text,int,int,text)', 'execute'));
ROLLBACK;
