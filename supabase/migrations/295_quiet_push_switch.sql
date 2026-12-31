-- 295: the database knows the quiet_push switch (294). It stays off until its row says so.
ALTER TABLE public.feature_flags DROP CONSTRAINT IF EXISTS feature_flags_key_known;
ALTER TABLE public.feature_flags ADD CONSTRAINT feature_flags_key_known CHECK (key IN (
  'phone_otp', 'notify_emails', 'subscriptions', 'ownership_gate', 'short_signup', 'quiet_push',
  'vendor_apify', 'vendor_hikerapi', 'vendor_razorpay', 'vendor_stream', 'vendor_resend', 'vendor_expo_push', 'phone_website',
  'support_auto'));
