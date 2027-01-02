-- Migrations 280 and 281: the Pro offer (a year for the price of a month, for the
-- first N customers) and the reports that read it. Runs in one transaction and
-- rolls back. Two people paying at the same instant is pro_year_offer_race.sh.
\set ON_ERROR_STOP on
BEGIN;
-- The amounts here are before GST; gst_email_and_state_counts_test.sql has the GST.
UPDATE public.billing_settings SET pro_gst_percent = 0;
-- "What does this raise?" as a value, so a refusal can be asserted in one line.
CREATE FUNCTION pg_temp.why(p_sql TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN EXECUTE p_sql; RETURN 'allowed'; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.person(p_name TEXT, p_role TEXT DEFAULT 'influencer', p_test BOOLEAN DEFAULT FALSE) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE i UUID := gen_random_uuid();
BEGIN
  INSERT INTO auth.users (id, email) VALUES (i, i || '@t.test');
  INSERT INTO public.profiles (id, email, name, role, is_test_user) VALUES (i, i || '@t.test', p_name, p_role::public.user_role, p_test)
  ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, name = EXCLUDED.name, is_test_user = EXCLUDED.is_test_user;
  RETURN i;
END $$;
-- What the webhook does with a captured payment (lib/payments/subscription.ts).
CREATE FUNCTION pg_temp.pay(p_order TEXT, p_user UUID, p_at TIMESTAMPTZ DEFAULT now()) RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE o public.pro_orders%ROWTYPE;
BEGIN
  SELECT * INTO o FROM public.pro_orders WHERE razorpay_order_id = p_order;
  PERFORM public.settle_pro_order(p_order, p_user, 'paid', 'pay_' || p_order, o.amount_paise, 'INR', NULL);
  RETURN public.apply_billing_event('payment.captured:pay_' || p_order, p_user, 'payment.captured', '{}', 'active', 'pro',
    now() + make_interval(days => o.period_days), NULL, FALSE, NULL, NULL, p_at);
END $$;

DO $$
DECLARE
  adm uuid := pg_temp.person('Admin', 'admin');
  a uuid := pg_temp.person('Asha'); b uuid := pg_temp.person('Bala'); c uuid := pg_temp.person('Chitra');
  d uuid := pg_temp.person('Dev');  t uuid := pg_temp.person('Tester', 'influencer', TRUE);
  shop uuid := pg_temp.person('Shop', 'business_owner');
  r uuid; j jsonb; e timestamptz;
BEGIN
  -- Off until somebody turns it on.
  ASSERT (SELECT NOT enabled AND price_paise = 99900 AND period_days = 365 AND max_customers = 1000 FROM public.pro_offer), 'starts off, at the owner''s numbers';
  j := public.pro_terms_for(a);
  ASSERT NOT (j->>'offer')::bool AND (j->>'days')::int = 30 AND (j->>'paise')::int = 99900, 'off: a month at the normal price ' || j;
  ASSERT pg_temp.why(format('SELECT public.record_pro_order(''o_early'', %L, 99900, ''INR'', 365, TRUE)', a)) = 'offer_over', 'off: no order at the offer';

  UPDATE public.pro_offer SET enabled = TRUE, max_customers = 2;
  j := public.pro_terms_for(a);
  ASSERT (j->>'offer')::bool AND (j->>'days')::int = 365 AND (j->>'paise')::int = 99900, 'on: a year ' || j;
  ASSERT NOT (public.pro_terms_for(shop)->>'offer')::bool, 'a brand is never offered Pro';
  UPDATE public.pro_offer SET ends_at = now() - interval '1 minute';
  ASSERT NOT (public.pro_terms_for(a)->>'offer')::bool, 'an end date ends it';
  UPDATE public.pro_offer SET ends_at = now() + interval '1 day';

  -- The amount and the length are the server's: anything else is refused.
  ASSERT pg_temp.why(format('SELECT public.record_pro_order(''o_x'', %L, 100, ''INR'', 365, TRUE)', a)) = 'offer_over', 'a different amount is refused';
  ASSERT pg_temp.why(format('SELECT public.record_pro_order(''o_x'', %L, 99900, ''INR'', 700, TRUE)', a)) = 'offer_over', 'a longer time is refused';

  -- Online: opening the checkout holds a place, paying gives 365 days.
  PERFORM public.record_pro_order('o_a', a, 99900, 'INR', 365, TRUE);
  ASSERT (SELECT paid = 0 AND held = 1 FROM public.pro_offer_taken()), 'an open checkout holds a place';
  ASSERT public.pro_terms_for(a)->>'order_id' = 'o_a', 'paying again uses the same order, so nobody pays twice';
  j := pg_temp.pay('o_a', a);
  ASSERT (j->>'applied')::bool, 'payment applied ' || j;
  SELECT current_period_end INTO e FROM public.subscriptions
   WHERE user_id = a AND tier = 'pro' AND status = 'active' AND provider = 'razorpay' AND NOT manual AND auto_renewing = FALSE AND starts_at = now();
  ASSERT e = now() + interval '365 days', '365 days from today ' || coalesce(e::text, 'none');
  ASSERT public.current_tier(a) = 'pro', 'and Pro is on';
  -- Razorpay sends the same payment twice, under two names.
  PERFORM public.apply_billing_event('order.paid:pay_o_a', a, 'order.paid', '{}', 'active', 'pro', now() + interval '365 days', NULL, FALSE, NULL, NULL, now());
  ASSERT (SELECT current_period_end = e FROM public.subscriptions WHERE user_id = a), 'the second message adds nothing';
  -- A card that fails later never ends a year that is paid.
  j := public.apply_billing_event('payment.failed:late', a, 'payment.failed', '{}', 'halted', 'pro', NULL, now() + interval '5 days', FALSE, NULL, NULL, now() + interval '1 second');
  ASSERT j->>'reason' = 'plan_still_on' AND public.current_tier(a) = 'pro', 'a late failure leaves the plan on ' || j;
  ASSERT NOT (public.pro_terms_for(a)->>'offer')::bool, 'one offer each: the next payment is at the normal price';

  -- By hand: asking holds a place, approving gives 365 days and books the money.
  INSERT INTO public.subscription_requests (user_id, months) VALUES (b, 1) RETURNING id INTO r;
  j := public.claim_pro_offer(r);
  ASSERT (j->>'paise')::int = 99900 AND (j->>'days')::int = 365 AND (j->>'months')::int = 12, 'the request is for a year ' || j;
  ASSERT public.claim_pro_offer(r) = j, 'asking twice changes nothing';
  ASSERT (SELECT paid = 1 AND held = 1 FROM public.pro_offer_taken()), 'and holds the last place';

  -- Full: the next person pays the normal price, and nothing lets them in.
  j := public.pro_terms_for(c);
  ASSERT NOT (j->>'offer')::bool AND (j->>'days')::int = 30, 'full: back to a month ' || j;
  ASSERT pg_temp.why(format('SELECT public.record_pro_order(''o_c'', %L, 99900, ''INR'', 365, TRUE)', c)) = 'offer_over', 'full: no order';
  INSERT INTO public.subscription_requests (user_id, months) VALUES (c, 1);
  ASSERT pg_temp.why(format('SELECT public.claim_pro_offer(%L)', (SELECT id FROM public.subscription_requests WHERE user_id = c))) = 'offer_over', 'full: no request either';
  UPDATE public.subscription_requests SET status = 'cancelled' WHERE user_id = c;

  -- Switched off while they were deciding: what was promised still stands.
  UPDATE public.pro_offer SET enabled = FALSE;
  ASSERT (public.pro_terms_for(b)->>'days')::int = 365, 'an open request keeps the year online too';
  j := public.approve_subscription_request(r, adm, 99900, 'upi', 'YEAR-REF');
  ASSERT (j->>'ends_at')::timestamptz = now() + interval '365 days', 'approval gives 365 days ' || j;
  ASSERT (SELECT offer AND period_days = 365 AND pro_until = now() + interval '365 days' FROM public.manual_payments WHERE reference = 'YEAR-REF'), 'and is written down as a year';
  ASSERT (SELECT paid = 2 AND held = 0 FROM public.pro_offer_taken()), 'two customers';
  UPDATE public.pro_offer SET enabled = TRUE;

  -- A checkout left open past its 30 minutes frees the place, and is still honoured.
  UPDATE public.pro_offer SET max_customers = 3;
  PERFORM public.record_pro_order('o_c', c, 99900, 'INR', 365, TRUE);
  ASSERT NOT (public.pro_terms_for(d)->>'offer')::bool, 'the third place is held';
  UPDATE public.pro_orders SET created_at = now() - interval '31 minutes' WHERE razorpay_order_id = 'o_c';
  ASSERT (public.pro_terms_for(d)->>'offer')::bool, 'then free again';
  PERFORM public.record_pro_order('o_d', d, 99900, 'INR', 365, TRUE);
  PERFORM pg_temp.pay('o_d', d);
  PERFORM pg_temp.pay('o_c', c);
  ASSERT (SELECT current_period_end = now() + interval '365 days' FROM public.subscriptions WHERE user_id = c), 'paid late, still a year';
  ASSERT NOT (public.pro_offer_state()->>'open')::bool, 'and the offer is closed';

  -- Test accounts see it and never use up a place.
  UPDATE public.pro_offer SET max_customers = 5;
  PERFORM public.record_pro_order('o_t', t, 99900, 'INR', 365, TRUE);
  PERFORM pg_temp.pay('o_t', t);
  ASSERT (SELECT paid = 4 AND held = 0 FROM public.pro_offer_taken()), 'a test account is not counted';
  -- A payment taken back frees its place.
  UPDATE public.manual_payments SET voided_at = now() WHERE reference = 'YEAR-REF';
  ASSERT (SELECT paid = 3 FROM public.pro_offer_taken()), 'a voided payment is not a customer';
  UPDATE public.manual_payments SET voided_at = NULL WHERE reference = 'YEAR-REF';

  -- Closed to everyone who is signed in.
  ASSERT NOT has_table_privilege('authenticated', 'public.pro_offer', 'SELECT'), 'nobody can read the limit';
  ASSERT NOT has_function_privilege('authenticated', 'public.pro_terms_for(uuid)', 'EXECUTE')
     AND NOT has_function_privilege('authenticated', 'public.claim_pro_offer(uuid)', 'EXECUTE')
     AND NOT has_function_privilege('authenticated', 'public.record_pro_order(text,uuid,integer,text,integer,boolean)', 'EXECUTE')
     AND NOT has_function_privilege('authenticated', 'public.settle_pro_order(text,uuid,text,text,integer,text,text,integer,boolean)', 'EXECUTE')
     AND NOT has_function_privilege('anon', 'public.pro_offer_state()', 'EXECUTE'), 'or call the functions';
END $$;

-- The normal price still works as it did, including for the old server code.
DO $$
DECLARE a uuid := pg_temp.person('Old'); r uuid; adm uuid := pg_temp.person('Admin 2', 'admin'); j jsonb;
BEGIN
  UPDATE public.pro_offer SET enabled = FALSE;
  PERFORM public.record_pro_order('o_old', a, 99900, 'INR');
  ASSERT (SELECT period_days = 30 AND NOT offer FROM public.pro_orders WHERE razorpay_order_id = 'o_old'), 'four arguments: 30 days';
  ASSERT public.pro_terms_for(a)->>'order_id' = 'o_old', 'an open normal order is reused too';
  UPDATE public.pro_offer SET enabled = TRUE, max_customers = 1000;
  ASSERT public.pro_terms_for(a)->>'order_id' IS NULL AND (public.pro_terms_for(a)->>'offer')::bool, 'but not once the offer is better';
  -- A free plan first, then a payment: the plan is theirs now, not "given by the team".
  INSERT INTO public.subscriptions (user_id, tier, status, manual, provider, starts_at, current_period_end, cancel_at_period_end, grant_note)
  VALUES (a, 'pro', 'active', TRUE, 'manual', now() - interval '40 days', now() - interval '10 days', TRUE, 'gift');
  PERFORM pg_temp.pay('o_old', a);
  ASSERT (SELECT NOT manual AND provider = 'razorpay' AND starts_at = now() AND current_period_end = now() + interval '30 days' AND grant_note IS NULL
            FROM public.subscriptions WHERE user_id = a), 'paying replaces an old free plan';
  -- Months asked for by hand are calendar months, added after the days left.
  a := pg_temp.person('Hand');
  INSERT INTO public.subscription_requests (user_id, months) VALUES (a, 3) RETURNING id INTO r;
  j := public.approve_subscription_request(r, adm, 299700);
  ASSERT (j->>'ends_at')::timestamptz = now() + interval '3 months', 'three months by hand';
  ASSERT (SELECT NOT offer AND period_days BETWEEN 89 AND 92 FROM public.manual_payments WHERE user_id = a), 'with its length';
END $$;

-- Reports.
DO $$
DECLARE adm uuid := pg_temp.person('Boss', 'admin'); m uuid := pg_temp.person('Monthly'); y uuid := pg_temp.person('Yearly');
  h uuid := pg_temp.person('Hand year'); g uuid := pg_temp.person('Gift'); s jsonb; f jsonb; before bigint; r uuid; runs record;
BEGIN
  UPDATE public.profiles SET is_super_admin = TRUE WHERE id = adm;
  INSERT INTO auth.sessions (id, user_id) VALUES (gen_random_uuid(), adm);
  PERFORM set_config('request.test.uid', adm::text, TRUE);
  before := (public.admin_pro_subscribers()->'summary'->>'mrr_paise')::bigint;

  PERFORM public.record_pro_order('o_m', m, 99900, 'INR', 30, FALSE);  PERFORM pg_temp.pay('o_m', m);
  PERFORM public.record_pro_order('o_y', y, 99900, 'INR', 365, TRUE);  PERFORM pg_temp.pay('o_y', y);
  INSERT INTO public.subscription_requests (user_id) VALUES (h) RETURNING id INTO r;
  PERFORM public.claim_pro_offer(r); PERFORM public.approve_subscription_request(r, adm, 99900);
  INSERT INTO public.subscriptions (user_id, tier, status, manual, provider, starts_at, current_period_end)
  VALUES (g, 'pro', 'active', TRUE, 'manual', now(), now() + interval '1 year');

  ASSERT public.pro_plan_monthly_paise(m) = 99900, 'a month is Rs 999 a month';
  ASSERT public.pro_plan_monthly_paise(y) = 8325, 'a Rs 999 year is Rs 83.25 a month, not Rs 999';
  ASSERT public.pro_plan_monthly_paise(h) = 8325, 'the same when paid by hand';
  ASSERT public.pro_plan_monthly_paise(g) = 0, 'a gift is nothing';
  -- A free extra month on top of a paid year does not wipe out what they pay.
  PERFORM public.first_collab_grant(h, 1);
  ASSERT public.pro_plan_monthly_paise(h) = 8325, 'a reward on top changes nothing';

  s := public.admin_pro_subscribers()->'summary';
  ASSERT (s->>'mrr_paise')::bigint - before = 99900 + 8325 + 8325, 'subscribers: monthly revenue ' || (s->>'mrr_paise');
  f := public.admin_founder_dashboard(NULL, NULL);
  ASSERT (f->'totals'->>'mrr_paise') = (s->>'mrr_paise'), 'the Overview says the same number';
  ASSERT (f->'current'->>'pro_revenue_paise')::bigint >= 3 * 99900, 'money received is counted in full';
  -- Somebody 40 days into a year has not failed to renew.
  UPDATE public.pro_orders SET paid_at = now() - interval '40 days' WHERE razorpay_order_id = 'o_y';
  ASSERT s->>'renewal_rate' IS NOT DISTINCT FROM public.admin_pro_subscribers()->'summary'->>'renewal_rate', 'a year in progress is not a lost renewal';

  SELECT * INTO runs FROM public.tcc_pro_runs() x WHERE x.user_id = y;
  ASSERT runs.access_until = runs.started_at + interval '365 days', 'TCC: one run of 365 days';
  PERFORM public.settle_pro_order('o_m2', m, 'paid', 'p', 99900, 'INR', NULL);
  UPDATE public.pro_orders SET paid_at = now() + interval '20 days' WHERE razorpay_order_id = 'o_m2';
  ASSERT (SELECT count(*) = 1 FROM public.tcc_pro_runs() x WHERE x.user_id = m), 'TCC: a renewal in time is the same run';
  ASSERT (SELECT monthly_paise = 8325 FROM public.tcc_plan_values(ARRAY[y])), 'TCC: the year per month';
  ASSERT NOT has_function_privilege('authenticated', 'public.tcc_plan_values(uuid[])', 'EXECUTE')
     AND NOT has_function_privilege('authenticated', 'public.pro_plan_monthly_paise(uuid)', 'EXECUTE')
     AND NOT has_table_privilege('authenticated', 'public.pro_income', 'SELECT'), 'closed to users';
  RAISE NOTICE 'pro_year_offer: all passed';
END $$;
ROLLBACK;
