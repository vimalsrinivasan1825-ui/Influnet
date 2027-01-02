-- 308: On dev, everybody may meet a test account.
--
-- 212 keeps test accounts away from real users. On live that is right. On dev it meant
-- that the team's own creator, marked as a test account so that reminders reach it, could
-- not be found from a business account they had just made.
--
-- `feature_flags.test_accounts_mixed` turns the line off. No row means the line stands, and
-- this migration adds no row: only dev gets one, by hand. Never turn it on for live.

ALTER TABLE public.feature_flags DROP CONSTRAINT IF EXISTS feature_flags_key_known;
ALTER TABLE public.feature_flags ADD CONSTRAINT feature_flags_key_known CHECK (key IN (
  'phone_otp', 'notify_emails', 'subscriptions', 'ownership_gate', 'short_signup', 'quiet_push', 'test_accounts_mixed',
  'vendor_apify', 'vendor_hikerapi', 'vendor_razorpay', 'vendor_stream', 'vendor_resend', 'vendor_expo_push', 'phone_website',
  'support_auto', 'inzu'));

CREATE OR REPLACE FUNCTION public.test_accounts_mixed()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT f.enabled FROM public.feature_flags f WHERE f.key = 'test_accounts_mixed'), FALSE);
$$;
REVOKE ALL ON FUNCTION public.test_accounts_mixed() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.test_accounts_mixed() TO service_role;

CREATE OR REPLACE FUNCTION public.crosses_test_boundary(a UUID, b UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT a IS NOT NULL AND b IS NOT NULL
     AND public.is_test_account(a) <> public.is_test_account(b)
     AND NOT public.test_accounts_mixed();
$$;

CREATE OR REPLACE FUNCTION public.hidden_test_account(p_target UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_test_account(p_target)
     AND NOT (auth.uid() IS NOT NULL AND public.is_test_account(auth.uid()))
     AND NOT public.test_accounts_mixed();
$$;

CREATE OR REPLACE FUNCTION app_private.hidden_test_account_ids()
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN public.test_accounts_mixed() THEN '{}'::uuid[]
    WHEN auth.uid() IS NOT NULL AND public.is_test_account(auth.uid()) THEN '{}'::uuid[]
    ELSE coalesce((SELECT array_agg(id) FROM public.profiles WHERE is_test_user), '{}'::uuid[])
  END;
$$;
