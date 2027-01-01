-- 299: a page design for each topic.
--
-- Everyone starts on Classic, and the designs from 255 and 259 still cost stars. These 18
-- are not bought. A creator gets the ones for their own topics once their Instagram is
-- verified and their profile is filled in, and a card in the app tells them.
--
-- What they have put on their page once stays theirs, also if they change topic later.

-- ── 1. The designs ────────────────────────────────────────────────────────
-- `niche` is the topic as the app writes it (NICHES in packages/core). NULL: for everyone.
ALTER TABLE public.page_designs ADD COLUMN IF NOT EXISTS niche TEXT;
INSERT INTO public.page_designs (key, niche, stars, available, sort)
SELECT v.key, v.niche, 0, TRUE, 100 + v.n
FROM (VALUES
  (1, 'fashion', 'Fashion & Beauty'), (2, 'tech', 'Tech & Gadgets'), (3, 'food', 'Food & Cooking'),
  (4, 'travel', 'Travel'), (5, 'fitness', 'Fitness & Health'), (6, 'gaming', 'Gaming'),
  (7, 'finance', 'Finance'), (8, 'lifestyle', 'Lifestyle'), (9, 'education', 'Education'),
  (10, 'entertainment', 'Entertainment'), (11, 'sports', 'Sports'), (12, 'parenting', 'Parenting'),
  (13, 'decor', 'Home Decor'), (14, 'art', 'Art & Design'), (15, 'music', 'Music'),
  (16, 'comedy', 'Comedy'), (17, 'business', 'Business'), (18, 'environment', 'Environment')
) AS v(n, key, niche)
ON CONFLICT (key) DO NOTHING;

-- Accounts that can use every topic's design, to look at them. Rows are added by hand in
-- each database, never here: this repository is public.
CREATE TABLE IF NOT EXISTS public.page_design_all_topics (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE
);
ALTER TABLE public.page_design_all_topics ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.page_design_all_topics FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.page_design_all_topics TO service_role;

-- ── 2. Whose is it ────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.has_topic(p_user UUID, p_niche TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.influencer_profiles ip
    CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(ip.niche) = 'array' THEN ip.niche ELSE '[]'::JSONB END) AS t(topic)
    WHERE ip.user_id = p_user AND lower(btrim(t.topic)) = lower(p_niche));
$$;

-- The six things in creator_setup_items: price, work, place, about, languages, photo.
CREATE OR REPLACE FUNCTION public.creator_profile_done(p_user UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(bool_and(i.done), FALSE) FROM public.creator_setup_items(p_user) i;
$$;

-- ── 3. What the app shows. As in 255, plus the topic designs ──────────────
-- Somebody else's topic is left out. Their own is there before they may use it, so the
-- app can say what is left to do (`profile_done`).
CREATE OR REPLACE FUNCTION public.page_design_state(p_user UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH earned AS (
    SELECT coalesce(sum(points), 0)::INTEGER AS n FROM public.creator_stars
     WHERE user_id = p_user AND revoked_at IS NULL
  ), used AS (
    SELECT coalesce(sum(stars_paid), 0)::INTEGER AS n FROM public.creator_page_designs WHERE user_id = p_user
  ), me AS (
    SELECT EXISTS (SELECT 1 FROM public.page_design_all_topics WHERE user_id = p_user) AS all_topics
  )
  SELECT jsonb_build_object(
    'enabled', public.page_design_on_for(p_user),
    'instagram_verified', public.has_verified_instagram_ownership(p_user),
    'profile_done', me.all_topics OR public.creator_profile_done(p_user),
    'active', (SELECT design FROM public.creator_page_choice WHERE user_id = p_user),
    'designs', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
               'key', d.key, 'stars', d.stars, 'available', d.available, 'niche', d.niche,
               'owned', o.user_id IS NOT NULL) ORDER BY d.sort), '[]'::JSONB)
        FROM public.page_designs d
        LEFT JOIN public.creator_page_designs o ON o.design = d.key AND o.user_id = p_user
       WHERE d.niche IS NULL OR me.all_topics OR o.user_id IS NOT NULL OR public.has_topic(p_user, d.niche)
    ),
    'stars', jsonb_build_object(
      'earned', earned.n, 'used', used.n, 'left', greatest(earned.n - used.n, 0))
  )
  FROM earned, used, me;
$$;

-- ── 4. Putting one on the page. As in 255, plus whose topic it is ─────────
CREATE OR REPLACE FUNCTION public.page_design_use(p_user UUID, p_design TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  d public.page_designs%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('level_up'), hashtext(p_user::TEXT));

  IF p_design IS NULL THEN
    DELETE FROM public.creator_page_choice WHERE user_id = p_user;
    RETURN jsonb_build_object('ok', TRUE, 'active', NULL);
  END IF;
  IF NOT public.page_design_on_for(p_user) THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'off'); END IF;
  SELECT * INTO d FROM public.page_designs WHERE key = p_design;
  IF d.key IS NULL OR NOT d.available THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'unavailable'); END IF;
  IF NOT public.has_verified_instagram_ownership(p_user) THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'verify_instagram'); END IF;

  IF NOT EXISTS (SELECT 1 FROM public.creator_page_designs WHERE user_id = p_user AND design = d.key) THEN
    IF d.niche IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.page_design_all_topics WHERE user_id = p_user) THEN
      IF NOT public.has_topic(p_user, d.niche) THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'not_your_topic'); END IF;
      IF NOT public.creator_profile_done(p_user) THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'finish_profile'); END IF;
    END IF;
    IF d.stars <> 0 THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'not_owned'); END IF;
    INSERT INTO public.creator_page_designs (user_id, design, stars_paid) VALUES (p_user, d.key, 0);
  END IF;

  INSERT INTO public.creator_page_choice (user_id, design) VALUES (p_user, d.key)
  ON CONFLICT (user_id) DO UPDATE SET design = EXCLUDED.design, updated_at = now();
  RETURN jsonb_build_object('ok', TRUE, 'active', d.key);
END;
$$;

-- ── 5. Stars do not buy one ───────────────────────────────────────────────
-- As in 259. A topic design costs 0 stars, so without this line anyone could "buy" it.
CREATE OR REPLACE FUNCTION public.page_design_get(p_user UUID, p_design TEXT, p_stars INT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  d public.page_designs%ROWTYPE;
  v_left INT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('level_up'), hashtext(p_user::TEXT));
  v_left := (public.page_design_state(p_user) -> 'stars' ->> 'left')::INT;

  -- Paid once, whatever has changed since.
  IF EXISTS (SELECT 1 FROM public.creator_page_designs WHERE user_id = p_user AND design = p_design) THEN
    RETURN jsonb_build_object('ok', TRUE, 'paid', 0, 'left', v_left);
  END IF;
  IF NOT public.page_design_on_for(p_user) THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'off'); END IF;
  SELECT * INTO d FROM public.page_designs WHERE key = p_design FOR SHARE;
  IF d.key IS NULL OR NOT d.available OR d.niche IS NOT NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'unavailable'); END IF;
  IF NOT public.has_verified_instagram_ownership(p_user) THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'verify_instagram'); END IF;
  IF d.stars IS DISTINCT FROM p_stars THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'price_changed', 'stars', d.stars); END IF;
  IF v_left < d.stars THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'not_enough', 'left', v_left, 'stars', d.stars); END IF;

  INSERT INTO public.creator_page_designs (user_id, design, stars_paid) VALUES (p_user, d.key, d.stars);
  RETURN jsonb_build_object('ok', TRUE, 'paid', d.stars, 'left', v_left - d.stars);
END;
$$;

-- ── 6. The card that gives it to them ─────────────────────────────────────
-- The design waiting for this creator: one of their own topics, in the order they chose
-- them, that they have not had yet. NULL until they are verified and filled in.
CREATE OR REPLACE FUNCTION public.niche_design_waiting(p_user UUID)
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT d.key
    FROM public.influencer_profiles ip
    CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(ip.niche) = 'array' THEN ip.niche ELSE '[]'::JSONB END) WITH ORDINALITY AS t(topic, n)
    JOIN public.page_designs d ON lower(d.niche) = lower(btrim(t.topic)) AND d.available
   WHERE ip.user_id = p_user
     AND public.page_design_on_for(p_user)
     AND public.has_verified_instagram_ownership(p_user)
     AND public.creator_profile_done(p_user)
     -- One is the gift. Their other topics are on the designs screen.
     AND NOT EXISTS (SELECT 1 FROM public.creator_page_designs o JOIN public.page_designs x ON x.key = o.design
                      WHERE o.user_id = p_user AND x.niche IS NOT NULL)
   ORDER BY t.n LIMIT 1;
$$;

ALTER TABLE public.app_cards DROP CONSTRAINT IF EXISTS app_cards_need_check;
ALTER TABLE public.app_cards ADD CONSTRAINT app_cards_need_check CHECK (need IN (
  'verify', 'price', 'work', 'place', 'about', 'languages', 'photo', 'portfolio', 'campaigns', 'first_campaign',
  'new_designs', 'new_links', 'new_outside', 'new_search', 'niche_design'));

-- `{topic}` in the title becomes the creator's topic.
INSERT INTO public.app_cards (title, body, button, link, art, audience, need, priority, every_hours, max_shows)
SELECT 'Your {topic} page is ready', 'You verified your Instagram and filled in your profile, so this design is yours. It is free.', 'See my page',
       '/dashboard/profile/designs', 'palette', 'creators', 'niche_design', 90, 72, 3
WHERE NOT EXISTS (SELECT 1 FROM public.app_cards WHERE need = 'niche_design');

-- As in 259, with that card first.
CREATE OR REPLACE FUNCTION public.app_card_next(p_user UUID, p_default TEXT DEFAULT 'off', p_seen TEXT[] DEFAULT NULL)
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
  v_news    BOOLEAN;  -- may a new feature be shown at this opening?
  v_design  public.page_designs%ROWTYPE;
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

  -- The design for their topic. It is an answer to something they just did, so it does not
  -- wait for the gap or the daily number. Only to an app that can draw it.
  IF v_person.role = 'influencer' AND 'can_niche' = ANY (p_seen) THEN
    SELECT * INTO v_design FROM public.page_designs WHERE key = public.niche_design_waiting(p_user);
    IF v_design.key IS NOT NULL THEN
      SELECT c.* INTO v_card FROM public.app_cards c
      CROSS JOIN LATERAL (SELECT count(*) AS shows, max(shown_at) AS last FROM public.app_card_views v WHERE v.user_id = p_user AND v.card_id = c.id) h
      WHERE c.active AND c.need = 'niche_design' AND c.audience IN ('all', 'creators')
        AND (c.starts_on IS NULL OR c.starts_on <= v_today) AND (c.ends_on IS NULL OR c.ends_on >= v_today)
        AND (c.max_shows IS NULL OR h.shows < c.max_shows)
        AND (h.last IS NULL OR h.last <= now() - make_interval(hours => c.every_hours))
      ORDER BY c.priority DESC, c.created_at LIMIT 1;
      IF v_card.id IS NOT NULL THEN
        RETURN jsonb_build_object('id', v_card.id, 'title', replace(v_card.title, '{topic}', v_design.niche), 'body', v_card.body,
          'button', v_card.button, 'link', v_card.link || '?design=' || v_design.key, 'art', v_card.art, 'need', v_card.need,
          'stars', 0, 'design', v_design.key);
      END IF;
    END IF;
  END IF;

  v_setup := v_person.role = 'influencer' AND EXISTS (SELECT 1 FROM public.creator_setup WHERE user_id = p_user AND short)
             AND (public.instagram_locked(p_user) OR EXISTS (SELECT 1 FROM public.creator_setup_items(p_user) i WHERE NOT i.done));

  v_gap := CASE WHEN v_setup THEN s.setup_gap_minutes ELSE s.gap_minutes END;
  v_max := CASE WHEN v_setup THEN s.setup_daily_max ELSE s.daily_max END;

  -- A broadcast they have just seen counts as a card.
  v_last := greatest((SELECT max(shown_at) FROM public.app_card_views WHERE user_id = p_user),
                     (SELECT max(seen_at) FROM public.announcement_views WHERE user_id = p_user));
  IF v_last > now() - make_interval(mins => v_gap) THEN RETURN NULL; END IF;
  IF (SELECT count(*) FROM public.app_card_views WHERE user_id = p_user AND (shown_at AT TIME ZONE 'Asia/Kolkata')::DATE = v_today) >= v_max THEN RETURN NULL; END IF;

  -- One new thing a day. Not to an app too old to have the screens (it sends no list),
  -- nor to someone in their first three days, to whom everything is new.
  v_news := p_seen IS NOT NULL AND NOT v_setup
    AND EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user AND created_at < now() - INTERVAL '3 days')
    AND NOT EXISTS (SELECT 1 FROM public.app_card_views v JOIN public.app_cards c ON c.id = v.card_id
                    WHERE v.user_id = p_user AND c.need LIKE 'new\_%' AND v.shown_at > now() - INTERVAL '20 hours');

  SELECT c.* INTO v_card
  FROM public.app_cards c
  CROSS JOIN LATERAL (SELECT count(*) AS shows, max(shown_at) AS last FROM public.app_card_views v WHERE v.user_id = p_user AND v.card_id = c.id) h
  WHERE c.active AND c.need IS DISTINCT FROM 'niche_design' AND c.audience IN ('all', CASE v_person.role WHEN 'influencer' THEN 'creators' ELSE 'brands' END)
    AND (c.starts_on IS NULL OR c.starts_on <= v_today) AND (c.ends_on IS NULL OR c.ends_on >= v_today)
    AND (c.max_shows IS NULL OR h.shows < c.max_shows)
    -- Someone who is not locked is asked to verify now and then, not at every opening.
    AND (h.last IS NULL OR h.last <= now() - make_interval(hours => CASE WHEN c.need = 'verify' AND NOT v_setup THEN greatest(c.every_hours, 48) ELSE c.every_hours END))
    AND (c.need IS NULL OR c.need NOT LIKE 'new\_%' OR (v_news AND NOT c.need = ANY (p_seen)))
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

-- ── 7. Server only ────────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.has_topic(UUID, TEXT), public.creator_profile_done(UUID), public.niche_design_waiting(UUID),
  public.page_design_state(UUID), public.page_design_use(UUID, TEXT), public.page_design_get(UUID, TEXT, INT),
  public.app_card_next(UUID, TEXT, TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.has_topic(UUID, TEXT), public.creator_profile_done(UUID), public.niche_design_waiting(UUID),
  public.page_design_state(UUID), public.page_design_use(UUID, TEXT), public.page_design_get(UUID, TEXT, INT),
  public.app_card_next(UUID, TEXT, TEXT[]) TO service_role;
