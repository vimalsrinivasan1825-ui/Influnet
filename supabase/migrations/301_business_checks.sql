-- 301: what a business sends so that we can check it is real.
--
-- The owner, 2027-01-01: ask for GST, a legal paper, the office location or a social
-- account, but never for all of them. One paper is enough, or any two other things
-- (packages/core/src/business-proof.ts has the rule). A person on the team decides.
--
-- GST, website and social names stay in business_profiles, so what somebody already
-- gave counts. Only what has no place there is kept here. Papers and places are
-- private: no login can read these tables or the bucket, only our server can.

CREATE TABLE IF NOT EXISTS public.business_checks (
  user_id          UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  -- open: nothing sent. sent: with the team. fix: the team asked for something else.
  -- Verified and rejected are approval_status, never a second copy here.
  status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'sent', 'fix')),
  sent_at          TIMESTAMPTZ,
  due_at           TIMESTAMPTZ,
  decided_at       TIMESTAMPTZ,
  fix_note         TEXT CHECK (char_length(fix_note) <= 500),
  fix_kinds        TEXT[] NOT NULL DEFAULT '{}',
  asked_at         TIMESTAMPTZ,
  asked_count      INT NOT NULL DEFAULT 0,
  -- The one-time page that reads the location in the phone's own browser.
  pin_hash         TEXT,
  pin_expires_at   TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (status <> 'sent' OR (sent_at IS NOT NULL AND due_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS business_checks_pin ON public.business_checks (pin_hash) WHERE pin_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS business_checks_waiting ON public.business_checks (due_at) WHERE status = 'sent';

CREATE TABLE IF NOT EXISTS public.business_proofs (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('paper', 'photo', 'place')),
  paper_type   TEXT CHECK (paper_type IN ('gst', 'udyam', 'shop', 'fssai', 'company', 'trade', 'partnership')),
  file_path    TEXT,
  file_type    TEXT,
  file_size    INT,
  latitude     DOUBLE PRECISION CHECK (latitude BETWEEN -90 AND 90),
  longitude    DOUBLE PRECISION CHECK (longitude BETWEEN -180 AND 180),
  accuracy_m   INT CHECK (accuracy_m >= 0),
  map_location TEXT CHECK (char_length(map_location) <= 500),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, kind),
  CHECK ((kind = 'paper') = (paper_type IS NOT NULL)),
  CHECK ((kind = 'place') = (file_path IS NULL)),
  CHECK (kind <> 'place' OR map_location IS NOT NULL OR (latitude IS NOT NULL AND longitude IS NOT NULL))
);

ALTER TABLE public.business_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_proofs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.business_checks, public.business_proofs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.business_checks, public.business_proofs TO service_role;
SELECT public.attach_suspension_guard();

-- No policy on storage.objects: with none, no login can read, list or write here.
-- Files go in through a one-time address our server makes, into a folder it picks.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('business-proofs', 'business-proofs', FALSE, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
ON CONFLICT (id) DO UPDATE SET public = FALSE, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

-- A decision can be made on three screens and by a function; all of them end here.
CREATE OR REPLACE FUNCTION public.business_check_decided()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.business_checks
     SET status = 'open', due_at = NULL, decided_at = now(), fix_note = NULL, fix_kinds = '{}',
         pin_hash = NULL, pin_expires_at = NULL, updated_at = now()
   WHERE user_id = NEW.user_id;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.business_check_decided() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS business_check_decided ON public.business_profiles;
CREATE TRIGGER business_check_decided AFTER UPDATE OF approval_status ON public.business_profiles
  FOR EACH ROW WHEN (NEW.approval_status IN ('approved', 'rejected'))
  EXECUTE FUNCTION public.business_check_decided();

-- ── The card on opening ──────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS pg_temp.change(TEXT, TEXT, TEXT);
CREATE FUNCTION pg_temp.change(p_fn TEXT, p_find TEXT, p_with TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE def TEXT := pg_get_functiondef(('public.' || p_fn)::regproc);
BEGIN
  IF (length(def) - length(replace(def, p_find, ''))) <> length(p_find) THEN
    RAISE EXCEPTION '%: expected exactly one "%"', p_fn, p_find;
  END IF;
  EXECUTE replace(def, p_find, p_with);
END;
$$;
SELECT pg_temp.change('app_need_open', $f$WHEN 'new_designs' THEN$f$,
$w$WHEN 'business_proof' THEN EXISTS (SELECT 1 FROM public.business_profiles WHERE user_id = p_user AND approval_status = 'pending_review')
      AND NOT EXISTS (SELECT 1 FROM public.business_checks WHERE user_id = p_user AND status = 'sent')
    WHEN 'new_designs' THEN$w$);

ALTER TABLE public.app_cards DROP CONSTRAINT IF EXISTS app_cards_need_check;
ALTER TABLE public.app_cards ADD CONSTRAINT app_cards_need_check CHECK (need IN (
  'verify', 'price', 'work', 'place', 'about', 'languages', 'photo', 'portfolio', 'campaigns', 'first_campaign',
  'new_designs', 'new_links', 'new_outside', 'new_search', 'niche_design', 'business_proof'));

INSERT INTO public.app_cards (title, body, button, link, art, audience, need, priority, every_hours, max_shows)
SELECT 'Get your business verified', 'Send one registration paper, or any two other details. We check within 1 or 2 business days.', 'Verify my business',
       '/dashboard/business-check', 'briefcase', 'brands', 'business_proof', 90, 72, 5
WHERE NOT EXISTS (SELECT 1 FROM public.app_cards WHERE need = 'business_proof');
