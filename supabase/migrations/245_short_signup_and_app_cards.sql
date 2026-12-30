-- 245: a short creator signup, and cards that come up when the app opens.
--
-- Creators were leaving at the Instagram check, before they had an account. The
-- short signup (switched by the server, see lib/feature-flags.ts `short_signup`)
-- makes the account first. In return the account is LOCKED until Instagram is
-- proven: no applying, no accepting, and brands do not find it. Accounts made
-- any other way are never locked.
--
-- What signup used to ask (price, place, ...) is asked afterwards by cards, and
-- each answer pays stars once.

-- ── 1. What a creator still has to fill in ────────────────────────────────
CREATE TABLE IF NOT EXISTS public.creator_setup (
  user_id    UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  -- Came through the short signup, so Instagram has to be proven.
  short      BOOLEAN NOT NULL DEFAULT FALSE,
  -- Items already filled in when this row was made. They never pay stars.
  had        TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS creator_setup_short_idx ON public.creator_setup (created_at) WHERE short;
ALTER TABLE public.creator_setup ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.creator_setup FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.creator_setup TO service_role;

CREATE OR REPLACE FUNCTION public.creator_setup_items(p_user UUID)
RETURNS TABLE (key TEXT, done BOOLEAN, stars SMALLINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT v.key, coalesce(v.done, FALSE), v.stars::SMALLINT
  FROM public.influencer_profiles ip
  CROSS JOIN LATERAL (VALUES
    ('price',     ip.pricing_min > 0 OR btrim(coalesce(ip.price_range, '')) <> '', 5),
    ('work',      coalesce(jsonb_typeof(ip.niche) = 'array' AND ip.niche <> '[]'::jsonb, FALSE)
                  AND coalesce(jsonb_typeof(ip.collab_types) = 'array' AND ip.collab_types <> '[]'::jsonb, FALSE), 5),
    ('place',     btrim(coalesce(ip.city, '')) <> '' OR btrim(coalesce(ip.state, '')) <> '', 3),
    ('about',     char_length(btrim(coalesce(ip.bio, ''))) >= 20, 3),
    ('languages', coalesce(jsonb_typeof(ip.languages) = 'array' AND ip.languages <> '[]'::jsonb, FALSE)
                  AND btrim(coalesce(ip.gender, '')) <> '', 2),
    ('photo',     btrim(coalesce(ip.avatar_url, '')) <> '', 2)
  ) AS v(key, done, stars)
  WHERE ip.user_id = p_user;
$$;

-- Idempotent: the first call decides what counts as "already there".
CREATE OR REPLACE FUNCTION public.creator_setup_begin(p_user UUID, p_short BOOLEAN DEFAULT FALSE)
RETURNS VOID LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.creator_setup (user_id, short, had)
  SELECT p_user, p_short, coalesce((SELECT array_agg(i.key) FROM public.creator_setup_items(p_user) i WHERE i.done), '{}')
  WHERE EXISTS (SELECT 1 FROM public.influencer_profiles WHERE user_id = p_user)
  ON CONFLICT (user_id) DO NOTHING;
$$;

-- ── 2. The lock ───────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.instagram_locked(p_user UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.creator_setup WHERE user_id = p_user AND short)
     AND NOT public.has_verified_instagram_ownership(p_user);
$$;

CREATE OR REPLACE FUNCTION public.instagram_locked_among(p_users UUID[])
RETURNS SETOF UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT u FROM unnest(p_users) u WHERE public.instagram_locked(u);
$$;

-- The routes say this politely. The triggers are for a client that calls the
-- database directly with its own login.
CREATE OR REPLACE FUNCTION public.refuse_instagram_locked()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_who UUID;
BEGIN
  IF TG_TABLE_NAME = 'campaign_applications' THEN
    v_who := NEW.creator_user_id;
  ELSIF TG_OP = 'INSERT' THEN
    v_who := NEW.from_user_id;
  ELSIF NEW.status = 'accepted' AND OLD.status IS DISTINCT FROM NEW.status THEN
    v_who := NEW.to_user_id;
  END IF;
  IF v_who IS NOT NULL AND public.instagram_locked(v_who) THEN
    RAISE EXCEPTION 'Verify your Instagram first' USING ERRCODE = '42501', HINT = 'instagram_locked';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS campaign_applications_instagram_lock ON public.campaign_applications;
CREATE TRIGGER campaign_applications_instagram_lock BEFORE INSERT ON public.campaign_applications
  FOR EACH ROW EXECUTE FUNCTION public.refuse_instagram_locked();
DROP TRIGGER IF EXISTS collab_requests_instagram_lock ON public.collab_requests;
CREATE TRIGGER collab_requests_instagram_lock BEFORE INSERT OR UPDATE OF status ON public.collab_requests
  FOR EACH ROW EXECUTE FUNCTION public.refuse_instagram_locked();

-- ── 3. Stars for filling the profile in ───────────────────────────────────
ALTER TABLE public.creator_stars DROP CONSTRAINT IF EXISTS creator_stars_action_check;
ALTER TABLE public.creator_stars ADD CONSTRAINT creator_stars_action_check
  CHECK (action IN ('open', 'reply', 'verify', 'portfolio', 'rated', 'setup'));

CREATE OR REPLACE FUNCTION public.level_up_sync(p_user UUID, p_opened BOOLEAN DEFAULT FALSE)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_started TIMESTAMPTZ;
  v_new     JSONB := '[]'::jsonb;
  v_part    JSONB;
  v_today   DATE := (now() AT TIME ZONE 'Asia/Kolkata')::DATE;
BEGIN
  SELECT started_at INTO v_started FROM public.level_up_settings WHERE enabled;
  IF v_started IS NULL THEN RETURN v_new; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user AND role = 'influencer') THEN RETURN v_new; END IF;
  -- One at a time per creator: two phones opening together must not both read
  -- "four works paid" and pay a fifth and a sixth.
  PERFORM pg_advisory_xact_lock(hashtext('level_up'), hashtext(p_user::text));

  IF p_opened THEN
    WITH ins AS (
      INSERT INTO public.creator_stars (user_id, action, points, dedupe_key)
      VALUES (p_user, 'open', 1, 'open:' || v_today) ON CONFLICT DO NOTHING RETURNING id, action, points, detail
    ) SELECT coalesce(jsonb_agg(to_jsonb(ins)), '[]') INTO v_part FROM ins;
    v_new := v_new || v_part;
  END IF;

  -- Instagram pays once; any other network pays once each, up to five.
  WITH cand AS (
    SELECT c.platform, min(c.verified_at) AS at FROM public.social_account_claims c
    WHERE c.user_id = p_user AND c.status = 'verified' AND c.platform IN ('instagram', 'youtube', 'facebook', 'twitter', 'linkedin')
    GROUP BY c.platform
  ), ins AS (
    INSERT INTO public.creator_stars (user_id, action, points, dedupe_key, detail, earned_at)
    SELECT p_user, 'verify', 10, 'verify:' || platform, jsonb_build_object('platform', platform), coalesce(at, now())
    FROM cand ON CONFLICT DO NOTHING RETURNING id, action, points, detail
  ) SELECT coalesce(jsonb_agg(to_jsonb(ins)), '[]') INTO v_part FROM ins;
  v_new := v_new || v_part;

  -- Profile details filled in after joining, once each. What was already there on
  -- the first look pays nothing.
  PERFORM public.creator_setup_begin(p_user, FALSE);
  WITH ins AS (
    INSERT INTO public.creator_stars (user_id, action, points, dedupe_key, detail)
    SELECT p_user, 'setup', i.stars, 'setup:' || i.key, jsonb_build_object('item', i.key)
    FROM public.creator_setup_items(p_user) i JOIN public.creator_setup c ON c.user_id = p_user
    WHERE i.done AND NOT i.key = ANY (c.had)
    ON CONFLICT DO NOTHING RETURNING id, action, points, detail
  ) SELECT coalesce(jsonb_agg(to_jsonb(ins)), '[]') INTO v_part FROM ins;
  v_new := v_new || v_part;

  -- Five works, ever. A deleted work keeps its star and its place in the five.
  WITH cand AS (
    SELECT 'portfolio:' || md5(lower(btrim(i.content_url))) AS k, min(i.title) AS title, min(i.created_at) AS at
    FROM public.creator_portfolio_items i WHERE i.user_id = p_user GROUP BY 1
  ), fresh AS (
    SELECT * FROM cand WHERE NOT EXISTS (SELECT 1 FROM public.creator_stars s WHERE s.user_id = p_user AND s.dedupe_key = cand.k)
    ORDER BY at
    LIMIT greatest(5 - (SELECT count(*) FROM public.creator_stars s WHERE s.user_id = p_user AND s.action = 'portfolio'), 0)
  ), ins AS (
    INSERT INTO public.creator_stars (user_id, action, points, dedupe_key, detail, earned_at)
    SELECT p_user, 'portfolio', 1, k, jsonb_build_object('title', title), least(at, now()) FROM fresh
    ON CONFLICT DO NOTHING RETURNING id, action, points, detail
  ) SELECT coalesce(jsonb_agg(to_jsonb(ins)), '[]') INTO v_part FROM ins;
  v_new := v_new || v_part;

  -- A brand's first rating after a finished project: 5 out of 5 is ten stars.
  WITH cand AS (
    SELECT DISTINCT ON (r.from_user_id) r.from_user_id, r.rating, r.created_at,
           coalesce(nullif(btrim(bp.company_name), ''), b.name) AS brand
    FROM public.reviews r
    JOIN public.campaign_projects cp ON cp.id = r.project_id AND cp.status = 'completed'
    JOIN public.profiles b ON b.id = r.from_user_id AND b.role = 'business_owner'
    LEFT JOIN public.business_profiles bp ON bp.user_id = b.id
    WHERE r.to_user_id = p_user ORDER BY r.from_user_id, r.created_at
  ), ins AS (
    INSERT INTO public.creator_stars (user_id, action, points, dedupe_key, detail, earned_at)
    SELECT p_user, 'rated', rating * 2, 'rated:' || from_user_id, jsonb_build_object('brand', brand, 'rating', rating), created_at
    FROM cand ON CONFLICT DO NOTHING RETURNING id, action, points, detail
  ) SELECT coalesce(jsonb_agg(to_jsonb(ins)), '[]') INTO v_part FROM ins;
  v_new := v_new || v_part;

  -- Replies: 5 / 3 / 1 stars within 1 / 5 / 12 hours, yes or no alike. The first
  -- 30 paid replies of an IST month, and one a day from the same brand, so two
  -- friends sending requests back and forth is not a business.
  WITH cand AS (
    SELECT DISTINCT ON (cr.from_user_id, (cr.first_response_at AT TIME ZONE 'Asia/Kolkata')::DATE)
           cr.id, cr.from_user_id, cr.first_response_at AS at,
           (cr.first_response_at AT TIME ZONE 'Asia/Kolkata')::DATE AS day,
           extract(epoch FROM cr.first_response_at - cr.created_at) / 60 AS minutes,
           coalesce(nullif(btrim(bp.company_name), ''), b.name) AS brand
    FROM public.collab_requests cr
    JOIN public.profiles b ON b.id = cr.from_user_id AND b.role = 'business_owner'
    LEFT JOIN public.business_profiles bp ON bp.user_id = b.id
    WHERE cr.to_user_id = p_user AND cr.first_response_at >= v_started
      AND cr.first_response_at - cr.created_at <= INTERVAL '12 hours'
    ORDER BY cr.from_user_id, (cr.first_response_at AT TIME ZONE 'Asia/Kolkata')::DATE, cr.first_response_at
  ), fresh AS (
    SELECT c.*, date_trunc('month', c.day) AS month,
           row_number() OVER (PARTITION BY date_trunc('month', c.day) ORDER BY c.at, c.id) AS nth
    FROM cand c
    WHERE NOT EXISTS (SELECT 1 FROM public.creator_stars s WHERE s.user_id = p_user AND s.dedupe_key = 'reply:' || c.from_user_id || ':' || c.day)
  ), ins AS (
    INSERT INTO public.creator_stars (user_id, action, points, dedupe_key, detail, earned_at)
    SELECT p_user, 'reply', CASE WHEN minutes <= 60 THEN 5 WHEN minutes <= 300 THEN 3 ELSE 1 END,
           'reply:' || f.from_user_id || ':' || f.day, jsonb_build_object('brand', brand, 'minutes', round(minutes)), at
    FROM fresh f
    WHERE f.nth <= 30 - (SELECT count(*) FROM public.creator_stars s WHERE s.user_id = p_user AND s.action = 'reply'
                           AND date_trunc('month', (s.earned_at AT TIME ZONE 'Asia/Kolkata')::DATE) = f.month)
    ORDER BY at
    ON CONFLICT DO NOTHING RETURNING id, action, points, detail
  ) SELECT coalesce(jsonb_agg(to_jsonb(ins)), '[]') INTO v_part FROM ins;
  RETURN v_new || v_part;
END;
$$;

-- What the app needs to know: is it locked, and what is left to fill in.
CREATE OR REPLACE FUNCTION public.creator_setup_state(p_user UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'short', coalesce(c.short, FALSE),
    'locked', public.instagram_locked(p_user),
    'verified', public.has_verified_instagram_ownership(p_user),
    'handle', ip.instagram_handle,
    'verify_stars', CASE WHEN public.level_up_enabled() AND NOT EXISTS (
        SELECT 1 FROM public.creator_stars s WHERE s.user_id = p_user AND s.dedupe_key = 'verify:instagram') THEN 10 ELSE 0 END,
    'items', (SELECT jsonb_agg(jsonb_build_object('key', i.key, 'done', i.done, 'stars',
        -- What doing it now would pay.
        CASE WHEN public.level_up_enabled() AND NOT i.key = ANY (coalesce(c.had, '{}'))
              AND NOT EXISTS (SELECT 1 FROM public.creator_stars s WHERE s.user_id = p_user AND s.dedupe_key = 'setup:' || i.key)
             THEN i.stars ELSE 0 END) ORDER BY i.stars DESC, i.key)
      FROM public.creator_setup_items(p_user) i))
  FROM public.influencer_profiles ip
  LEFT JOIN public.creator_setup c ON c.user_id = ip.user_id
  WHERE ip.user_id = p_user;
$$;

-- ── 4. The cards ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.app_cards (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title       TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 60),
  body        TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 160),
  button      TEXT NOT NULL CHECK (char_length(button) BETWEEN 1 AND 24),
  link        TEXT NOT NULL CHECK (link ~ '^/dashboard[A-Za-z0-9/_\-?=&.%]*$'),
  art         TEXT NOT NULL DEFAULT 'megaphone' CHECK (art ~ '^[a-z_]{1,30}$'),
  audience    TEXT NOT NULL DEFAULT 'all' CHECK (audience IN ('all', 'creators', 'brands')),
  -- Shown only while this is still to do, so a card can never be out of date.
  need        TEXT CHECK (need IN ('verify', 'price', 'work', 'place', 'about', 'languages', 'photo', 'portfolio', 'campaigns', 'first_campaign')),
  priority    SMALLINT NOT NULL DEFAULT 50 CHECK (priority BETWEEN 1 AND 100),
  every_hours SMALLINT NOT NULL DEFAULT 48 CHECK (every_hours BETWEEN 1 AND 2160),
  max_shows   SMALLINT CHECK (max_shows BETWEEN 1 AND 100),
  starts_on   DATE,
  ends_on     DATE,
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_by  UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (starts_on IS NULL OR ends_on IS NULL OR starts_on <= ends_on)
);

CREATE TABLE IF NOT EXISTS public.app_card_views (
  id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id   UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  card_id   UUID NOT NULL REFERENCES public.app_cards(id) ON DELETE CASCADE,
  shown_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  tapped_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS app_card_views_user_idx ON public.app_card_views (user_id, shown_at DESC);
CREATE INDEX IF NOT EXISTS app_card_views_card_idx ON public.app_card_views (card_id, shown_at DESC);

CREATE TABLE IF NOT EXISTS public.app_card_settings (
  id                BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  -- NULL = never chosen here: the server's own default (APP_CARDS_DEFAULT) applies.
  mode              TEXT CHECK (mode IN ('off', 'test', 'everyone')),
  -- Minutes between two cards, and how many in a day.
  gap_minutes       INT NOT NULL DEFAULT 360 CHECK (gap_minutes BETWEEN 0 AND 10080),
  daily_max         INT NOT NULL DEFAULT 2 CHECK (daily_max BETWEEN 1 AND 50),
  -- The same for a creator from the short signup who is not finished yet.
  setup_gap_minutes INT NOT NULL DEFAULT 20 CHECK (setup_gap_minutes BETWEEN 0 AND 10080),
  setup_daily_max   INT NOT NULL DEFAULT 10 CHECK (setup_daily_max BETWEEN 1 AND 50),
  updated_by        UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO public.app_card_settings (id) VALUES (TRUE) ON CONFLICT DO NOTHING;

ALTER TABLE public.app_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_card_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_card_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_cards, public.app_card_views, public.app_card_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.app_cards, public.app_card_views, public.app_card_settings TO service_role;

INSERT INTO public.app_cards (title, body, button, link, art, audience, need, priority, every_hours)
SELECT * FROM (VALUES
  ('Verify your Instagram', 'Brands can see you and you can apply to campaigns once it is verified. It takes about a minute.', 'Verify now', '/dashboard/verification', 'badge', 'creators', 'verify', 100, 2),
  ('What do you charge?', 'Set your starting price so brands know before they ask.', 'Set my price', '/dashboard/settings?setup=price', 'coin', 'creators', 'price', 90, 12),
  ('What do you create?', 'Pick your topics and formats. Brands look for them first.', 'Pick them', '/dashboard/settings?setup=work', 'camera', 'creators', 'work', 85, 12),
  ('Where are you based?', 'Many brands look for creators in their own city.', 'Add my city', '/dashboard/settings?setup=place', 'travel', 'creators', 'place', 80, 12),
  ('Tell brands about you', 'Two lines about what you make are enough.', 'Write my bio', '/dashboard/settings?setup=about', 'chat', 'creators', 'about', 75, 12),
  ('Which languages do you speak?', 'It helps brands find the right voice for their work.', 'Add languages', '/dashboard/settings?setup=languages', 'megaphone', 'creators', 'languages', 70, 24),
  ('Add your photo', 'Profiles with a face feel real to brands.', 'Add a photo', '/dashboard/settings?setup=photo', 'camera', 'creators', 'photo', 65, 24),
  ('Show your best work', 'Paste the link of one reel you are proud of.', 'Add my work', '/dashboard/settings?add=work', 'trophy', 'creators', 'portfolio', 50, 72),
  ('Campaigns are open', 'Brands are choosing creators now. Applying takes about two minutes.', 'See campaigns', '/dashboard/campaigns', 'rocket', 'creators', 'campaigns', 40, 48),
  ('Post your first campaign', 'Say what you need and creators apply to you.', 'Post a campaign', '/dashboard/campaigns/new', 'megaphone', 'brands', 'first_campaign', 50, 72)
) AS v(title, body, button, link, art, audience, need, priority, every_hours)
WHERE NOT EXISTS (SELECT 1 FROM public.app_cards);

-- Is there still something to do?
CREATE OR REPLACE FUNCTION public.app_need_open(p_user UUID, p_need TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN CASE p_need
    WHEN 'verify' THEN EXISTS (SELECT 1 FROM public.influencer_profiles WHERE user_id = p_user) AND NOT public.has_verified_instagram_ownership(p_user)
    WHEN 'portfolio' THEN NOT EXISTS (SELECT 1 FROM public.creator_portfolio_items WHERE user_id = p_user)
    WHEN 'campaigns' THEN NOT public.instagram_locked(p_user) AND EXISTS (
      SELECT 1 FROM public.campaigns c JOIN public.profiles b ON b.id = c.business_user_id
      WHERE c.status = 'live' AND coalesce(c.applications_close_at, now()) >= now() AND coalesce(c.expires_at, now()) >= now()
        AND coalesce(b.is_test_user, FALSE) <= (SELECT coalesce(p.is_test_user, FALSE) FROM public.profiles p WHERE p.id = p_user)
        AND NOT EXISTS (SELECT 1 FROM public.campaign_applications a WHERE a.campaign_id = c.id AND a.creator_user_id = p_user))
    WHEN 'first_campaign' THEN EXISTS (SELECT 1 FROM public.business_profiles WHERE user_id = p_user AND approval_status = 'approved')
      AND NOT EXISTS (SELECT 1 FROM public.campaigns WHERE business_user_id = p_user)
    ELSE EXISTS (SELECT 1 FROM public.creator_setup_items(p_user) i WHERE i.key = p_need AND NOT i.done)
  END;
END;
$$;

-- The one card to show at this opening, or NULL. Reads only: showing it is
-- recorded by app_card_shown when it is really on the screen.
CREATE OR REPLACE FUNCTION public.app_card_next(p_user UUID, p_default TEXT DEFAULT 'off')
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s         public.app_card_settings%ROWTYPE;
  v_mode    TEXT;
  v_person  RECORD;
  v_setup   BOOLEAN;  -- from the short signup, with something left to do
  v_last    TIMESTAMPTZ;
  v_today   DATE := (now() AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_card    public.app_cards%ROWTYPE;
  v_stars   INT;
  v_gap     INT;
  v_max     INT;
BEGIN
  SELECT * INTO s FROM public.app_card_settings;
  v_mode := coalesce(s.mode, p_default, 'off');
  SELECT role, coalesce(is_test_user, FALSE) AS test INTO v_person FROM public.profiles WHERE id = p_user;
  IF v_person.role IS NULL OR v_person.role NOT IN ('influencer', 'business_owner') THEN RETURN NULL; END IF;
  IF v_mode = 'off' OR (v_mode = 'test' AND NOT v_person.test) THEN RETURN NULL; END IF;

  -- A broadcast pop-up is waiting for them, or goes out within half an hour.
  IF EXISTS (
    SELECT 1 FROM public.broadcast_deliveries d JOIN public.broadcasts b ON b.id = d.broadcast_id
    LEFT JOIN public.announcement_views v ON v.user_id = d.user_id AND v.broadcast_id = b.id
    WHERE d.user_id = p_user AND d.channel = 'in_app' AND d.status IN ('sent', 'delivered') AND b.status <> 'cancelled'
      AND (b.in_app_style = 'modal' OR (b.in_app_style = 'banner' AND b.show_in_app_image AND b.in_app_image_url IS NOT NULL))
      AND d.sent_at > now() - INTERVAL '14 days' AND v.dismissed_at IS NULL
  ) OR EXISTS (
    SELECT 1 FROM public.broadcasts b WHERE b.status = 'scheduled' AND 'in_app' = ANY (b.channels) AND b.in_app_style = 'modal'
      AND b.send_at BETWEEN now() AND now() + INTERVAL '30 minutes'
  ) THEN RETURN NULL; END IF;

  v_setup := v_person.role = 'influencer' AND EXISTS (SELECT 1 FROM public.creator_setup WHERE user_id = p_user AND short)
             AND (public.instagram_locked(p_user) OR EXISTS (SELECT 1 FROM public.creator_setup_items(p_user) i WHERE NOT i.done));

  v_gap := CASE WHEN v_setup THEN s.setup_gap_minutes ELSE s.gap_minutes END;
  v_max := CASE WHEN v_setup THEN s.setup_daily_max ELSE s.daily_max END;

  -- A broadcast they have just seen counts as a card.
  v_last := greatest((SELECT max(shown_at) FROM public.app_card_views WHERE user_id = p_user),
                     (SELECT max(seen_at) FROM public.announcement_views WHERE user_id = p_user));
  IF v_last > now() - make_interval(mins => v_gap) THEN RETURN NULL; END IF;
  IF (SELECT count(*) FROM public.app_card_views WHERE user_id = p_user AND (shown_at AT TIME ZONE 'Asia/Kolkata')::DATE = v_today) >= v_max THEN RETURN NULL; END IF;

  SELECT c.* INTO v_card
  FROM public.app_cards c
  CROSS JOIN LATERAL (SELECT count(*) AS shows, max(shown_at) AS last FROM public.app_card_views v WHERE v.user_id = p_user AND v.card_id = c.id) h
  WHERE c.active AND c.audience IN ('all', CASE v_person.role WHEN 'influencer' THEN 'creators' ELSE 'brands' END)
    AND (c.starts_on IS NULL OR c.starts_on <= v_today) AND (c.ends_on IS NULL OR c.ends_on >= v_today)
    AND (c.max_shows IS NULL OR h.shows < c.max_shows)
    -- Someone who is not locked is asked to verify now and then, not at every opening.
    AND (h.last IS NULL OR h.last <= now() - make_interval(hours => CASE WHEN c.need = 'verify' AND NOT v_setup THEN greatest(c.every_hours, 48) ELSE c.every_hours END))
    AND (c.need IS NULL OR public.app_need_open(p_user, c.need))
  ORDER BY c.priority DESC, h.last NULLS FIRST, c.created_at, c.id LIMIT 1;
  IF v_card.id IS NULL THEN RETURN NULL; END IF;

  IF v_person.role = 'influencer' AND v_card.need IS NOT NULL THEN
    SELECT CASE WHEN v_card.need = 'verify' THEN (st ->> 'verify_stars')::INT
                ELSE (SELECT (i ->> 'stars')::INT FROM jsonb_array_elements(st -> 'items') i WHERE i ->> 'key' = v_card.need) END
      INTO v_stars FROM public.creator_setup_state(p_user) st;
  END IF;
  RETURN jsonb_build_object('id', v_card.id, 'title', v_card.title, 'body', v_card.body, 'button', v_card.button,
    'link', v_card.link, 'art', v_card.art, 'need', v_card.need, 'stars', coalesce(v_stars, 0));
END;
$$;

CREATE OR REPLACE FUNCTION public.app_card_mark(p_user UUID, p_card UUID, p_action TEXT)
RETURNS VOID LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.app_cards WHERE id = p_card) THEN RETURN; END IF;
  IF p_action = 'shown' THEN
    INSERT INTO public.app_card_views (user_id, card_id) SELECT p_user, p_card
    WHERE NOT EXISTS (SELECT 1 FROM public.app_card_views WHERE user_id = p_user AND card_id = p_card AND shown_at > now() - INTERVAL '1 minute');
  ELSIF p_action = 'tapped' THEN
    UPDATE public.app_card_views SET tapped_at = now()
    WHERE id = (SELECT id FROM public.app_card_views WHERE user_id = p_user AND card_id = p_card ORDER BY shown_at DESC LIMIT 1) AND tapped_at IS NULL;
  END IF;
END;
$$;

-- ── 5. The report: cards, and how the short signup is doing ───────────────
CREATE OR REPLACE FUNCTION public.admin_app_cards_report(p_from DATE, p_to DATE)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v JSONB;
BEGIN
  IF NOT public.admin_has_permission('broadcasts', 'view') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  WITH views AS (
    SELECT v.* FROM public.app_card_views v JOIN public.profiles p ON p.id = v.user_id AND NOT coalesce(p.is_test_user, FALSE)
    WHERE (v.shown_at AT TIME ZONE 'Asia/Kolkata')::DATE BETWEEN p_from AND p_to
  ), per AS (
    SELECT card_id, count(*) AS shown, count(DISTINCT user_id) AS people, count(tapped_at) AS tapped FROM views GROUP BY card_id
  ), did AS (
    SELECT w.card_id, count(*) AS done
    FROM (SELECT DISTINCT card_id, user_id FROM views) w JOIN public.app_cards c ON c.id = w.card_id AND c.need IS NOT NULL
    WHERE NOT public.app_need_open(w.user_id, c.need) GROUP BY w.card_id
  ), joined AS (
    SELECT p.id, coalesce(c.short, FALSE) AS short, public.has_verified_instagram_ownership(p.id) AS verified
    FROM public.profiles p LEFT JOIN public.creator_setup c ON c.user_id = p.id
    WHERE p.role = 'influencer' AND NOT coalesce(p.is_test_user, FALSE)
      AND (p.created_at AT TIME ZONE 'Asia/Kolkata')::DATE BETWEEN p_from AND p_to
  )
  SELECT jsonb_build_object(
    'settings', (SELECT to_jsonb(s) - 'id' - 'updated_by' FROM public.app_card_settings s),
    -- NULL = no row, so the server's own default applies.
    'short_signup', (SELECT enabled FROM public.feature_flags WHERE key = 'short_signup'),
    'cards', (SELECT coalesce(jsonb_agg(to_jsonb(c) - 'created_by' || jsonb_build_object('shown', coalesce(per.shown, 0), 'people', coalesce(per.people, 0),
                'tapped', coalesce(per.tapped, 0), 'done', CASE WHEN c.need IS NULL THEN NULL ELSE coalesce(did.done, 0) END) ORDER BY c.active DESC, c.priority DESC, c.created_at), '[]'::jsonb)
              FROM public.app_cards c LEFT JOIN per ON per.card_id = c.id LEFT JOIN did ON did.card_id = c.id),
    'signup', jsonb_build_object(
      -- Confirmed their phone and never finished. Kept for 60 days only.
      'left', (SELECT count(*) FROM public.signup_starts WHERE role = 'influencer' AND (updated_at AT TIME ZONE 'Asia/Kolkata')::DATE BETWEEN p_from AND p_to),
      'accounts', (SELECT count(*) FROM joined), 'verified', (SELECT count(*) FROM joined WHERE verified),
      'short_accounts', (SELECT count(*) FROM joined WHERE short), 'short_verified', (SELECT count(*) FROM joined WHERE short AND verified),
      'items', (SELECT coalesce(jsonb_object_agg(x.key, x.n), '{}'::jsonb) FROM (
          SELECT i.key, count(*) FILTER (WHERE i.done) AS n FROM joined j CROSS JOIN LATERAL public.creator_setup_items(j.id) i WHERE j.short GROUP BY i.key) x))
  ) INTO v;
  RETURN v;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_app_cards_report(DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_app_cards_report(DATE, DATE) TO authenticated, service_role;

-- ── 6. Daily reminders know about all this ────────────────────────────────
-- Changed from 243: a locked creator is told to verify before anything else and
-- never sent to campaigns they cannot apply to; and a new reason, `setup`.
CREATE OR REPLACE FUNCTION public.nudge_claim(p_limit INT DEFAULT 200, p_user UUID DEFAULT NULL)
RETURNS TABLE (id BIGINT, user_id UUID, reason TEXT, variant SMALLINT, detail JSONB)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  WITH clock AS (
    SELECT (now() AT TIME ZONE 'Asia/Kolkata')::DATE AS today, extract(hour FROM now() AT TIME ZONE 'Asia/Kolkata')::INT AS hour,
           public.level_up_enabled() AS stars_on
  ),
  people AS (
    SELECT p.id, p.role = 'influencer' AS creator, public.instagram_locked(p.id) AS locked, k.today, k.stars_on,
           coalesce(p.last_active_at, p.created_at) > now() - INTERVAL '3 hours' AS just_here,
           (SELECT max(l.day) FROM public.nudge_log l WHERE l.user_id = p.id AND l.reason LIKE 'collab%') AS collab_day,
           -- Seven reminders in a row that brought nobody back: ease off.
           (SELECT count(*) = 7 AND bool_and(l.opened_at IS NULL AND l.returned_at IS NULL)
              FROM (SELECT opened_at, returned_at FROM public.nudge_log WHERE nudge_log.user_id = p.id AND NOT news ORDER BY sent_at DESC LIMIT 7) l) AS ignoring,
           (SELECT max(l.day) FROM public.nudge_log l WHERE l.user_id = p.id AND NOT l.news) AS last_day
    FROM public.nudge_settings n CROSS JOIN clock k
    JOIN public.profiles p ON p.role IN ('influencer', 'business_owner')
    WHERE p.nudges_opt_out = FALSE
      AND CASE WHEN p_user IS NOT NULL THEN p.id = p_user ELSE
            (n.mode = 'everyone' OR (n.mode = 'test' AND p.is_test_user))
            AND k.hour >= n.from_hour AND k.hour < n.until_hour
            AND k.hour >= least(greatest(coalesce(public.nudge_usual_hour(p.id), n.usual_hour), n.from_hour), n.until_hour - 1)
            AND p.created_at < now() - INTERVAL '20 hours'
            AND coalesce(p.last_active_at, p.created_at) > now() - INTERVAL '60 days'
            AND NOT EXISTS (SELECT 1 FROM public.nudge_log l WHERE l.user_id = p.id AND l.day = k.today)
            -- One push a day in total: a broadcast today is today's push.
            AND NOT EXISTS (SELECT 1 FROM public.broadcast_deliveries bd
                             WHERE bd.user_id = p.id AND bd.channel = 'push' AND bd.status IN ('sent', 'delivered')
                               AND bd.sent_at >= k.today::TIMESTAMP AT TIME ZONE 'Asia/Kolkata')
          END
  ),
  -- Everything there is to say to each person. tier 1 beats 2 beats 3.
  options AS (
    SELECT p.id, 1 AS tier, 1 AS rank, 'request' AS reason,
           jsonb_build_object('count', count(*), 'id', (array_agg(r.id ORDER BY r.created_at DESC))[1],
             'brand', (array_agg(coalesce(nullif(btrim(b.company_name), ''), bp.name) ORDER BY r.created_at DESC))[1]) AS detail
    FROM people p JOIN public.collab_requests r ON r.to_user_id = p.id AND r.status = 'pending' AND r.created_at < now() - INTERVAL '3 hours'
    JOIN public.profiles bp ON bp.id = r.from_user_id LEFT JOIN public.business_profiles b ON b.user_id = r.from_user_id
    WHERE p.creator GROUP BY p.id
    UNION ALL
    SELECT p.id, 1, 2, 'collab_' || CASE
             WHEN c.status = 'planned' AND p.today = c.post_on - 1 THEN 'tomorrow'
             WHEN c.status = 'planned' AND p.today = c.post_on THEN 'today'
             WHEN c.status = 'planned' THEN 'late'
             WHEN c.status = 'counting' AND now() >= c.count_until THEN 'final' ELSE c.status END,
           jsonb_build_object('goal', c.goal_views, 'followers', c.followers, 'idea', c.idea, 'views', c.views,
             'days_left', greatest(0, c.count_until::DATE - p.today))
    FROM people p JOIN public.first_collabs c ON c.user_id = p.id
    WHERE public.first_collab_gap(c, p.today) IS NOT NULL
      AND (p_user IS NOT NULL OR p.collab_day IS NULL OR p.today - p.collab_day >= public.first_collab_gap(c, p.today))
      AND (SELECT mode FROM public.first_collab_settings) <> 'off'
    UNION ALL
    SELECT p.id, 2, 1, 'turn', jsonb_build_object('count', count(*), 'id', (array_agg(cp.id ORDER BY cp.updated_at DESC))[1],
             'title', (array_agg(cp.title ORDER BY cp.updated_at DESC))[1])
    FROM people p JOIN public.campaign_projects cp ON p.id IN (cp.owner_user_id, cp.counterparty_user_id)
     AND cp.status = 'active' AND cp.manually_deleted_at IS NULL AND cp.deleted_at IS NULL
     AND cp.stage_progress -> cp.current_stage ->> (CASE WHEN cp.owner_user_id = p.id THEN 'owner_signoff_at' ELSE 'creator_signoff_at' END) IS NULL
     AND cp.updated_at < now() - INTERVAL '12 hours'
    GROUP BY p.id
    UNION ALL
    SELECT p.id, 2, 2, 'unread', jsonb_build_object('count', count(*))
    FROM people p JOIN public.notifications m ON m.user_id = p.id AND m.type = 'message' AND m.read_at IS NULL
     AND m.created_at BETWEEN now() - INTERVAL '14 days' AND now() - INTERVAL '3 hours'
    GROUP BY p.id
    UNION ALL
    SELECT p.id, 2, 3, 'applicants', jsonb_build_object('count', count(*), 'title', (array_agg(c.title ORDER BY a.created_at DESC))[1])
    FROM people p JOIN public.campaigns c ON c.business_user_id = p.id AND c.status = 'live'
    JOIN public.campaign_applications a ON a.campaign_id = c.id AND a.resolved_at IS NULL AND a.created_at > now() - INTERVAL '14 days'
    WHERE NOT p.creator GROUP BY p.id
    UNION ALL
    SELECT p.id, 3, 1, CASE WHEN s.days >= 2 THEN 'streak' ELSE 'star' END,
           jsonb_build_object('days', s.days, 'stars', (SELECT coalesce(sum(points), 0) FROM public.creator_stars x WHERE x.user_id = p.id AND x.revoked_at IS NULL))
    FROM people p CROSS JOIN LATERAL (SELECT public.creator_open_streak(p.id) AS days) s
    WHERE p.creator AND p.stars_on
      AND NOT EXISTS (SELECT 1 FROM public.creator_stars x WHERE x.user_id = p.id AND x.dedupe_key = 'open:' || p.today)
    UNION ALL
    SELECT p.id, 3, 2, 'viewed', jsonb_build_object('count', count(*))
    FROM people p JOIN public.creator_profile_views v ON v.creator_id = p.id AND v.last_viewed_at > now() - INTERVAL '3 days'
    WHERE p.creator GROUP BY p.id
    UNION ALL
    SELECT p.id, 3, 3, 'campaigns', jsonb_build_object('count', o.n)
    FROM people p CROSS JOIN LATERAL (
      SELECT count(*) AS n FROM public.campaigns c WHERE c.status = 'live' AND coalesce(c.applications_close_at, now()) >= now()
        AND NOT EXISTS (SELECT 1 FROM public.campaign_applications a WHERE a.campaign_id = c.id AND a.creator_user_id = p.id)) o
    WHERE p.creator AND NOT p.locked AND o.n > 0
    UNION ALL
    -- Locked out until they verify, so it matters as much as someone waiting.
    SELECT p.id, CASE WHEN p.locked THEN 2 ELSE 3 END, CASE WHEN p.locked THEN 0 ELSE 4 END, 'verify', jsonb_build_object('stars', p.stars_on, 'locked', p.locked)
    FROM people p JOIN public.influencer_profiles ip ON ip.user_id = p.id
    WHERE p.creator AND NOT coalesce((SELECT st.proven FROM public.first_collab_standing(p.id) st), FALSE)
    UNION ALL
    SELECT p.id, 3, 5, 'portfolio', jsonb_build_object('count', w.n, 'stars', p.stars_on)
    FROM people p CROSS JOIN LATERAL (SELECT count(*) AS n FROM public.creator_portfolio_items i WHERE i.user_id = p.id) w
    WHERE p.creator AND w.n < 5
    UNION ALL
    SELECT p.id, 3, 2, 'setup', jsonb_build_object('count', count(*), 'item', (array_agg(i.key ORDER BY i.stars DESC, i.key))[1], 'stars', CASE WHEN p.stars_on THEN sum(i.stars) FILTER (WHERE NOT i.key = ANY (coalesce(c.had, '{}'))) END)
    FROM people p CROSS JOIN LATERAL public.creator_setup_items(p.id) i LEFT JOIN public.creator_setup c ON c.user_id = p.id
    WHERE p.creator AND NOT i.done GROUP BY p.id, p.stars_on
  ),
  scored AS (
    SELECT o.*, h.week, h.recent, h.ever,
           row_number() OVER (PARTITION BY o.id ORDER BY o.tier, CASE WHEN o.tier = 3 THEN h.week ELSE 0 END, o.rank) AS n
    FROM options o JOIN people p ON p.id = o.id
    CROSS JOIN LATERAL (
      SELECT count(*) FILTER (WHERE l.day > p.today - 7) AS week, count(*) FILTER (WHERE l.day > p.today - 3) AS recent, count(*) AS ever
      FROM public.nudge_log l WHERE l.user_id = o.id AND l.reason = o.reason) h
    WHERE p_user IS NOT NULL OR (
      -- Someone waiting is worth saying twice in three days, not every day.
      (o.reason LIKE 'collab%' OR o.tier = 3 OR h.recent < 2)
      AND (o.tier < 3 OR NOT p.just_here)
      AND (o.reason LIKE 'collab%' OR o.reason = 'request' OR NOT coalesce(p.ignoring, FALSE) OR p.today - p.last_day >= 3))
  ),
  ins AS (
    INSERT INTO public.nudge_log AS l (user_id, reason, variant, news)
    SELECT s.id, s.reason, (s.ever % 100)::SMALLINT, p_user IS NOT NULL FROM scored s WHERE s.n = 1 LIMIT p_limit
    ON CONFLICT DO NOTHING
    RETURNING l.id, l.user_id, l.reason, l.variant
  )
  SELECT ins.id, ins.user_id, ins.reason, ins.variant, s.detail
  FROM ins JOIN scored s ON s.id = ins.user_id AND s.n = 1;
$$;
REVOKE ALL ON FUNCTION public.nudge_claim(INT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nudge_claim(INT, UUID) TO service_role;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY['creator_setup_items(UUID)', 'creator_setup_begin(UUID, BOOLEAN)', 'instagram_locked(UUID)', 'instagram_locked_among(UUID[])',
    'refuse_instagram_locked()', 'creator_setup_state(UUID)', 'app_need_open(UUID, TEXT)', 'app_card_next(UUID, TEXT)', 'app_card_mark(UUID, UUID, TEXT)', 'level_up_sync(UUID, BOOLEAN)']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END;
$$;

-- ── 7. The switch ─────────────────────────────────────────────────────────
-- No row is inserted: without one the server's SHORT_SIGNUP_ENABLED decides.
ALTER TABLE public.feature_flags DROP CONSTRAINT IF EXISTS feature_flags_key_known;
ALTER TABLE public.feature_flags ADD CONSTRAINT feature_flags_key_known CHECK (key IN (
  'phone_otp', 'notify_emails', 'subscriptions', 'ownership_gate', 'short_signup',
  'vendor_apify', 'vendor_hikerapi', 'vendor_razorpay', 'vendor_stream', 'vendor_resend', 'vendor_expo_push', 'phone_website'));
