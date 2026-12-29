-- 239: who began signing up, so someone who drops off can be written to.
--
-- On 2026-12-28 sixty people confirmed their phone and then could not finish,
-- and the number was all we had: the email is only saved with the account.
-- Written once the phone is confirmed, deleted when the account is made, and
-- cleared after 60 days by the daily job. The email is what they typed, not a
-- confirmed address.
CREATE TABLE IF NOT EXISTS public.signup_starts (
  phone      TEXT PRIMARY KEY,
  email      TEXT NOT NULL,
  name       TEXT,
  role       TEXT CHECK (role IN ('influencer', 'business_owner')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS signup_starts_updated_idx ON public.signup_starts (updated_at);

-- Server only: no policy, no grant.
ALTER TABLE public.signup_starts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.signup_starts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.signup_starts TO service_role;
