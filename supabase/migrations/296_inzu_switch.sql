-- 296: a switch for Inzu, the app's mascot. On unless its row says off, like phone_website (241).
ALTER TABLE public.feature_flags DROP CONSTRAINT IF EXISTS feature_flags_key_known;
ALTER TABLE public.feature_flags ADD CONSTRAINT feature_flags_key_known CHECK (key IN (
  'phone_otp', 'notify_emails', 'subscriptions', 'ownership_gate', 'short_signup', 'quiet_push',
  'vendor_apify', 'vendor_hikerapi', 'vendor_razorpay', 'vendor_stream', 'vendor_resend', 'vendor_expo_push', 'phone_website',
  'support_auto', 'inzu'));
