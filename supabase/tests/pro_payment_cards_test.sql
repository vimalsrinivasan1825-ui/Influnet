-- Migration 236: approving a Pro request writes the payment down, gives Pro and
-- closes the request, once; a used reference is refused; days already paid for
-- are kept; no signed-in user can call it or read where the money goes.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  a uuid := gen_random_uuid(); u uuid := gen_random_uuid(); u2 uuid := gen_random_uuid();
  r uuid; res jsonb; why text; first_end timestamptz;
BEGIN
  INSERT INTO auth.users (id, email) VALUES (a, 'a@t.test'), (u, 'u@t.test'), (u2, 'u2@t.test');
  INSERT INTO public.profiles (id, email, name, role) VALUES
    (a, 'a@t.test', 'Admin', 'admin'), (u, 'u@t.test', 'Asha', 'influencer'), (u2, 'u2@t.test', '', 'influencer')
  ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, name = EXCLUDED.name;

  INSERT INTO public.subscription_requests (user_id, months, amount_paise) VALUES (u, 1, 99900) RETURNING id INTO r;
  res := public.approve_subscription_request(r, a, 99900, 'upi', 'PROOF-REF-1');
  SELECT current_period_end INTO first_end FROM public.subscriptions
   WHERE user_id = u AND tier = 'pro' AND status = 'active' AND manual AND provider = 'manual';
  ASSERT first_end = (res->>'ends_at')::timestamptz AND first_end > now() + interval '27 days', 'gives one month of Pro';
  ASSERT (SELECT amount_paise = 99900 AND purpose = 'pro' AND pro_until = first_end AND payer_name = 'Asha'
            FROM public.manual_payments WHERE reference = 'PROOF-REF-1'), 'writes the payment down';
  ASSERT (SELECT status = 'approved' AND handled_by = a FROM public.subscription_requests WHERE id = r), 'closes the request';

  BEGIN PERFORM public.approve_subscription_request(r, a, 99900, 'upi', 'OTHER'); why := 'allowed';
  EXCEPTION WHEN OTHERS THEN why := SQLERRM; END;
  ASSERT why = 'request_closed', 'cannot approve twice: ' || why;

  INSERT INTO public.subscription_requests (user_id, months) VALUES (u2, 1) RETURNING id INTO r;
  BEGIN PERFORM public.approve_subscription_request(r, a, 99900, 'upi', ' proof-ref-1 '); why := 'allowed';
  EXCEPTION WHEN OTHERS THEN why := SQLERRM; END;
  ASSERT why = 'reference_used', 'a used reference is refused: ' || why;
  ASSERT NOT EXISTS (SELECT 1 FROM public.subscriptions WHERE user_id = u2), 'and gives nothing';
  PERFORM public.approve_subscription_request(r, a, 99900, 'bank_transfer', NULL);
  ASSERT EXISTS (SELECT 1 FROM public.manual_payments WHERE user_id = u2 AND payer_name = 'Creator'), 'a nameless account still works';

  INSERT INTO public.subscription_requests (user_id, months) VALUES (u, 3) RETURNING id INTO r;
  PERFORM public.approve_subscription_request(r, a);
  ASSERT (SELECT current_period_end = first_end + interval '3 months' FROM public.subscriptions WHERE user_id = u), 'keeps the days left';
  ASSERT (SELECT count(*) = 1 FROM public.manual_payments WHERE user_id = u), 'free Pro is not booked as money';

  UPDATE public.subscriptions SET manual = false, provider = 'google_play' WHERE user_id = u;
  INSERT INTO public.subscription_requests (user_id, months) VALUES (u, 1) RETURNING id INTO r;
  BEGIN PERFORM public.approve_subscription_request(r, a, 99900); why := 'allowed';
  EXCEPTION WHEN OTHERS THEN why := SQLERRM; END;
  ASSERT why = 'pays_automatically', 'never overwrites autopay: ' || why;

  ASSERT NOT has_function_privilege('authenticated', 'public.approve_subscription_request(uuid,uuid,bigint,text,text,timestamptz,timestamptz,text)', 'EXECUTE'), 'users cannot approve';
  ASSERT NOT has_table_privilege('authenticated', 'public.pro_payment_details', 'SELECT'), 'users cannot read the details table';
  ASSERT NOT has_table_privilege('authenticated', 'public.subscription_requests', 'UPDATE'), 'users cannot edit a request';
  RAISE NOTICE 'pro_payment_cards: all passed';
END $$;
ROLLBACK;
