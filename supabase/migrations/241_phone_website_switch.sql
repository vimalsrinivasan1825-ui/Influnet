-- 241: an off switch for the phone website.
--
-- Phones get the app itself at /m. If a release breaks that, this row sends them
-- back to the website's own pages in about 45 seconds, with no deploy:
--
--   insert into public.feature_flags (key, enabled, description)
--   values ('phone_website', false, 'why, and when')
--   on conflict (key) do update
--     set enabled = excluded.enabled, description = excluded.description;
--
-- Like the vendor switches (149), no row means ON. Applying this changes nothing.
ALTER TABLE public.feature_flags
  DROP CONSTRAINT IF EXISTS feature_flags_key_known;

ALTER TABLE public.feature_flags
  ADD CONSTRAINT feature_flags_key_known
  CHECK (key IN (
    -- Product switches (137). Default FALSE via the env fallback.
    'phone_otp',
    'notify_emails',
    'subscriptions',
    'ownership_gate',
    -- Vendor kill switches (149). Default TRUE when absent.
    'vendor_apify',
    'vendor_hikerapi',
    'vendor_razorpay',
    'vendor_stream',
    'vendor_resend',
    'vendor_expo_push',
    -- Not a vendor, same default (241).
    'phone_website'
  ));
