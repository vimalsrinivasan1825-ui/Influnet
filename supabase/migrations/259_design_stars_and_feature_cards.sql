-- 259: page designs paid for with stars, and pop-ups for new features.
--
-- 255 gave away two designs and spent nothing. Here a creator can get three more with
-- the stars they earned. Spending never lowers a level: a level counts what was earned.
--
-- The cards from 245 can now also point at something new in the app. One a day, each a
-- few times at most, and none once the creator has opened it. "Opened" is kept on the
-- phone and sent with the question, so nobody's visits are recorded here.

-- ── 1. Prices ─────────────────────────────────────────────────────────────
-- A first guess; the console can change them. Story, Gallery and Spotlight stay closed:
-- the public page cannot draw them yet.
UPDATE public.page_designs d SET stars = v.stars, available = TRUE
FROM (VALUES ('bento', 40), ('night', 80), ('post', 120)) AS v(key, stars)
WHERE d.key = v.key AND d.stars IS NULL;

-- ── 2. Getting one ────────────────────────────────────────────────────────
-- p_stars is the price the creator was shown. Refusals are answers: {ok:false, reason}.
CREATE OR REPLACE FUNCTION public.page_design_get(p_user UUID, p_design TEXT, p_stars INT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  d public.page_designs%ROWTYPE;
  v_left INT;
BEGIN
  -- The star payer's own lock, so two taps, or a tap and a new star, take turns.
  PERFORM pg_advisory_xact_lock(hashtext('level_up'), hashtext(p_user::TEXT));
  v_left := (public.page_design_state(p_user) -> 'stars' ->> 'left')::INT;

  -- Paid once, whatever has changed since.
  IF EXISTS (SELECT 1 FROM public.creator_page_designs WHERE user_id = p_user AND design = p_design) THEN
    RETURN jsonb_build_object('ok', TRUE, 'paid', 0, 'left', v_left);
  END IF;
  IF NOT public.page_design_on_for(p_user) THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'off'); END IF;
  SELECT * INTO d FROM public.page_designs WHERE key = p_design FOR SHARE;
  IF d.key IS NULL OR NOT d.available THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'unavailable'); END IF;
  IF NOT public.has_verified_instagram_ownership(p_user) THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'verify_instagram'); END IF;
  IF d.stars IS DISTINCT FROM p_stars THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'price_changed', 'stars', d.stars); END IF;
  IF v_left < d.stars THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'not_enough', 'left', v_left, 'stars', d.stars); END IF;

  INSERT INTO public.creator_page_designs (user_id, design, stars_paid) VALUES (p_user, d.key, d.stars);
  RETURN jsonb_build_object('ok', TRUE, 'paid', d.stars, 'left', v_left - d.stars);
END;
$$;
REVOKE ALL ON FUNCTION public.page_design_get(UUID, TEXT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.page_design_get(UUID, TEXT, INT) TO service_role;

-- ── 3. New features on the opening card ───────────────────────────────────
ALTER TABLE public.app_cards DROP CONSTRAINT IF EXISTS app_cards_need_check;
ALTER TABLE public.app_cards ADD CONSTRAINT app_cards_need_check CHECK (need IN (
  'verify', 'price', 'work', 'place', 'about', 'languages', 'photo', 'portfolio', 'campaigns', 'first_campaign',
  'new_designs', 'new_links', 'new_outside', 'new_search'));

-- As in 245, plus the new ones: open until it has been used.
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
    WHEN 'new_designs' THEN public.page_design_on_for(p_user) AND public.has_verified_instagram_ownership(p_user)
      AND NOT EXISTS (SELECT 1 FROM public.creator_page_choice WHERE user_id = p_user)
    WHEN 'new_links' THEN EXISTS (SELECT 1 FROM public.influencer_profiles WHERE user_id = p_user
      AND (jsonb_typeof(profile_links) IS DISTINCT FROM 'array' OR profile_links = '[]'::jsonb))
    WHEN 'new_outside' THEN NOT EXISTS (SELECT 1 FROM public.personal_projects WHERE owner_user_id = p_user)
    -- Nothing is saved when someone searches, so only their phone knows (p_seen).
    WHEN 'new_search' THEN TRUE
    ELSE EXISTS (SELECT 1 FROM public.creator_setup_items(p_user) i WHERE i.key = p_need AND NOT i.done)
  END;
END;
$$;

-- As in 245, plus p_seen: the new features this phone has already opened.
DROP FUNCTION IF EXISTS public.app_card_next(UUID, TEXT);
CREATE FUNCTION public.app_card_next(p_user UUID, p_default TEXT DEFAULT 'off', p_seen TEXT[] DEFAULT NULL)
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

  -- One new thing a day. Not to an app too old to have the screens (it sends no list),
  -- nor to someone in their first three days, to whom everything is new.
  v_news := p_seen IS NOT NULL AND NOT v_setup
    AND EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user AND created_at < now() - INTERVAL '3 days')
    AND NOT EXISTS (SELECT 1 FROM public.app_card_views v JOIN public.app_cards c ON c.id = v.card_id
                    WHERE v.user_id = p_user AND c.need LIKE 'new\_%' AND v.shown_at > now() - INTERVAL '20 hours');

  SELECT c.* INTO v_card
  FROM public.app_cards c
  CROSS JOIN LATERAL (SELECT count(*) AS shows, max(shown_at) AS last FROM public.app_card_views v WHERE v.user_id = p_user AND v.card_id = c.id) h
  WHERE c.active AND c.audience IN ('all', CASE v_person.role WHEN 'influencer' THEN 'creators' ELSE 'brands' END)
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
REVOKE ALL ON FUNCTION public.app_need_open(UUID, TEXT), public.app_card_next(UUID, TEXT, TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_need_open(UUID, TEXT), public.app_card_next(UUID, TEXT, TEXT[]) TO service_role;

-- Shown in this order, one a day, three times each at most and three days apart.
INSERT INTO public.app_cards (title, body, button, link, art, audience, need, priority, every_hours, max_shows)
SELECT v.* FROM (VALUES
  ('Give your page a new look', 'Pick a design for your public page. Two are free, and your stars open the rest.', 'See the designs', '/dashboard/profile/designs', 'palette', 'creators', 'new_designs', 48, 72, 3),
  ('All your links in one place', 'Add your shop, blog or course. They show on your public page, so one link is enough.', 'Add my links', '/dashboard/links', 'earth', 'creators', 'new_links', 47, 72, 3),
  ('Working with a brand outside?', 'Keep the work, the dates and the money together here, even when the brand is not on Influnet.', 'Add a project', '/dashboard/projects/outside', 'briefcase', 'creators', 'new_outside', 46, 72, 3),
  ('Looking for something?', 'Type what you want to do. We open the right page or answer you there and then.', 'Try the search', '/dashboard/ask', 'search', 'all', 'new_search', 45, 72, 2)
) AS v(title, body, button, link, art, audience, need, priority, every_hours, max_shows)
WHERE NOT EXISTS (SELECT 1 FROM public.app_cards c WHERE c.need = v.need);
