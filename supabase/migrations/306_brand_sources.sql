-- 306: which creator brought a business here.
--
-- On 2027-01-02, 39 real businesses had joined and one had ever sent a request. About
-- 1,000 people a week open a creator's page, but the app never knew whose page a new
-- business came from. This keeps it until the request is sent.

CREATE TABLE IF NOT EXISTS public.brand_sources (
  user_id    UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  source     TEXT NOT NULL CHECK (source IN ('creator', 'ad', 'friend', 'search', 'other')),
  creator_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  via        TEXT NOT NULL CHECK (via IN ('link', 'install', 'website', 'asked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (creator_id IS NULL OR source = 'creator')
);
CREATE INDEX IF NOT EXISTS brand_sources_creator ON public.brand_sources (creator_id);

-- Who a business is interested in is private. Only our server reads this.
ALTER TABLE public.brand_sources ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.brand_sources FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.brand_sources TO service_role;
SELECT public.attach_suspension_guard();
