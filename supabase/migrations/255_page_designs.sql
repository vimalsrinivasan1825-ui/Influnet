-- 255: Page designs — a creator picks a look for their public page (first release).
--
--   SETTINGS  one row. `mode` is off / test / everyone. It ships OFF.
--   DESIGNS   what exists, what it costs in stars and whether it can be used.
--             Studio and Cover are free. The other six are not available yet,
--             and have no price until somebody decides one.
--   OWNED     what a creator has. The primary key means one design is never
--             had, or paid for, twice. Free designs are written here the first
--             time they are used.
--   CHOICE    what is on the page. No row means Classic. It can only name a
--             design the creator has (foreign key).
--
-- Nothing here spends stars yet; creator_stars is only read.
--
-- Nothing here is readable or writable by a client. The API calls the functions
-- with the service role after checking who is asking. The admin switch is
-- written by the console's server, to page_design_settings.

-- ── 1. Tables ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.page_design_settings (
  id         BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  mode       TEXT NOT NULL DEFAULT 'off' CHECK (mode IN ('off', 'test', 'everyone')),
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO public.page_design_settings (id) VALUES (TRUE) ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.page_design_settings_touch()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS page_design_settings_touch ON public.page_design_settings;
CREATE TRIGGER page_design_settings_touch BEFORE UPDATE ON public.page_design_settings
  FOR EACH ROW EXECUTE FUNCTION public.page_design_settings_touch();

CREATE TABLE IF NOT EXISTS public.page_designs (
  key       TEXT PRIMARY KEY CHECK (key ~ '^[a-z]{3,20}$'),
  stars     INTEGER CHECK (stars BETWEEN 0 AND 1000),
  available BOOLEAN NOT NULL DEFAULT FALSE,
  sort      INTEGER NOT NULL DEFAULT 0,
  -- A design nobody has priced cannot be handed out.
  CONSTRAINT page_designs_priced CHECK (NOT available OR stars IS NOT NULL)
);
INSERT INTO public.page_designs (key, stars, available, sort) VALUES
  ('studio',    0,    TRUE,  1),
  ('cover',     0,    TRUE,  2),
  ('bento',     NULL, FALSE, 3),
  ('night',     NULL, FALSE, 4),
  ('post',      NULL, FALSE, 5),
  ('story',     NULL, FALSE, 6),
  ('gallery',   NULL, FALSE, 7),
  ('spotlight', NULL, FALSE, 8)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.creator_page_designs (
  user_id     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  design      TEXT NOT NULL REFERENCES public.page_designs(key),
  stars_paid  INTEGER NOT NULL CHECK (stars_paid >= 0),
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, design)
);

CREATE TABLE IF NOT EXISTS public.creator_page_choice (
  user_id    UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  design     TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (user_id, design)
    REFERENCES public.creator_page_designs (user_id, design) ON DELETE CASCADE
);

ALTER TABLE public.page_design_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.page_designs         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_page_designs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_page_choice  ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.page_design_settings, public.page_designs, public.creator_page_designs, public.creator_page_choice
  FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.page_design_settings, public.page_designs, public.creator_page_designs, public.creator_page_choice
  TO service_role;

-- ── 2. Who may use designs ─────────────────────────────────────────────────
-- Is the switch on for this person? Only creators; in `test`, only test
-- accounts.
CREATE OR REPLACE FUNCTION public.page_design_on_for(p_user UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((
    SELECT s.mode = 'everyone' OR (s.mode = 'test' AND coalesce(p.is_test_user, FALSE))
      FROM public.page_design_settings s, public.profiles p
     WHERE p.id = p_user AND p.role::TEXT = 'influencer'
  ), FALSE);
$$;

-- ── 3. What the app shows ──────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.page_design_state(p_user UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH earned AS (
    SELECT coalesce(sum(points), 0)::INTEGER AS n FROM public.creator_stars
     WHERE user_id = p_user AND revoked_at IS NULL
  ), used AS (
    SELECT coalesce(sum(stars_paid), 0)::INTEGER AS n FROM public.creator_page_designs WHERE user_id = p_user
  )
  SELECT jsonb_build_object(
    'enabled', public.page_design_on_for(p_user),
    'instagram_verified', public.has_verified_instagram_ownership(p_user),
    'active', (SELECT design FROM public.creator_page_choice WHERE user_id = p_user),
    'designs', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
               'key', d.key, 'stars', d.stars, 'available', d.available,
               'owned', o.user_id IS NOT NULL) ORDER BY d.sort), '[]'::JSONB)
        FROM public.page_designs d
        LEFT JOIN public.creator_page_designs o ON o.design = d.key AND o.user_id = p_user
    ),
    'stars', jsonb_build_object(
      'earned', earned.n, 'used', used.n, 'left', greatest(earned.n - used.n, 0))
  )
  FROM earned, used;
$$;

-- ── 4. Putting a design on the page ────────────────────────────────────────
-- A NULL design goes back to Classic, and is always allowed. Refusals are
-- answers, not errors: {ok:false, reason}.
CREATE OR REPLACE FUNCTION public.page_design_use(p_user UUID, p_design TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  d public.page_designs%ROWTYPE;
BEGIN
  -- The same lock the star payer takes, so earning and spending wait for each other.
  PERFORM pg_advisory_xact_lock(hashtext('level_up'), hashtext(p_user::TEXT));

  IF p_design IS NULL THEN
    DELETE FROM public.creator_page_choice WHERE user_id = p_user;
    RETURN jsonb_build_object('ok', TRUE, 'active', NULL);
  END IF;

  IF NOT public.page_design_on_for(p_user) THEN
    RETURN jsonb_build_object('ok', FALSE, 'reason', 'off');
  END IF;

  SELECT * INTO d FROM public.page_designs WHERE key = p_design;
  IF d.key IS NULL OR NOT d.available THEN
    RETURN jsonb_build_object('ok', FALSE, 'reason', 'unavailable');
  END IF;

  IF NOT public.has_verified_instagram_ownership(p_user) THEN
    RETURN jsonb_build_object('ok', FALSE, 'reason', 'verify_instagram');
  END IF;

  IF d.stars = 0 THEN
    INSERT INTO public.creator_page_designs (user_id, design, stars_paid)
    VALUES (p_user, d.key, 0) ON CONFLICT (user_id, design) DO NOTHING;
  ELSIF NOT EXISTS (SELECT 1 FROM public.creator_page_designs WHERE user_id = p_user AND design = d.key) THEN
    RETURN jsonb_build_object('ok', FALSE, 'reason', 'not_owned');
  END IF;

  INSERT INTO public.creator_page_choice (user_id, design) VALUES (p_user, d.key)
  ON CONFLICT (user_id) DO UPDATE SET design = EXCLUDED.design, updated_at = now();

  RETURN jsonb_build_object('ok', TRUE, 'active', d.key);
END;
$$;

-- ── 5. What a visitor's page shows ─────────────────────────────────────────
-- The design to draw, or NULL for Classic. Checked at read time, so switching
-- off, withdrawing a design or losing the Instagram proof takes effect at once
-- while the creator's choice is kept.
CREATE OR REPLACE FUNCTION public.page_design_public(p_user UUID)
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.design
    FROM public.creator_page_choice c
    JOIN public.page_designs d ON d.key = c.design AND d.available
   WHERE c.user_id = p_user
     AND public.page_design_on_for(p_user)
     AND public.has_verified_instagram_ownership(p_user);
$$;

-- ── 6. Server only ─────────────────────────────────────────────────────────
REVOKE EXECUTE ON FUNCTION
  public.page_design_settings_touch(),
  public.page_design_on_for(UUID),
  public.page_design_state(UUID),
  public.page_design_use(UUID, TEXT),
  public.page_design_public(UUID)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.page_design_on_for(UUID),
  public.page_design_state(UUID),
  public.page_design_use(UUID, TEXT),
  public.page_design_public(UUID)
  TO service_role;
