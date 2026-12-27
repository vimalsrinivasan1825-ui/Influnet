-- 228: when a creator earned each badge and reached each level.
--
-- creator_badges.earned_at was the moment the app first NOTICED a badge, which
-- is whenever the creator next opened it (or the day Level Up went live). Where
-- our own records hold the real moment, that is used now, for old rows too.
-- Levels had no date at all: creator_level_dates keeps the first time on each.

CREATE TABLE IF NOT EXISTS public.creator_level_dates (
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  level      SMALLINT NOT NULL CHECK (level BETWEEN 1 AND 10),
  reached_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, level)
);
ALTER TABLE public.creator_level_dates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.creator_level_dates FROM anon, authenticated;
GRANT ALL ON public.creator_level_dates TO service_role;

-- The closest thing we have for levels already held: when it was celebrated.
INSERT INTO public.creator_level_dates (user_id, level, reached_at)
SELECT user_id, celebrated_level, updated_at FROM public.creator_level_state WHERE celebrated_level >= 1
ON CONFLICT DO NOTHING;

-- The real moment, or NULL when our records cannot say (a fast reply habit and
-- an average rating have no single moment): then it is when we noticed.
CREATE OR REPLACE FUNCTION public.creator_badge_date(p_user UUID, p_badge TEXT)
RETURNS TIMESTAMPTZ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT CASE p_badge
    WHEN 'verified' THEN (
      SELECT min(c.verified_at) FROM public.creator_proven_accounts(ARRAY[p_user]) a
      JOIN public.social_account_claims c ON c.user_id = p_user AND c.platform = a.platform AND c.status = 'verified'
       AND c.handle = public.social_handle_key(a.handle)
      WHERE a.platform = 'instagram')
    -- The third account made it.
    WHEN 'everywhere' THEN (
      SELECT c.verified_at FROM public.creator_proven_accounts(ARRAY[p_user]) a
      JOIN public.social_account_claims c ON c.user_id = p_user AND c.platform = a.platform AND c.status = 'verified'
       AND c.handle = public.social_handle_key(a.handle)
      ORDER BY c.verified_at NULLS LAST OFFSET 2 LIMIT 1)
    WHEN 'first_collab' THEN (
      SELECT min(cp.completed_at) FROM public.campaign_projects cp
      JOIN public.profiles b ON b.role = 'business_owner'
       AND b.id = CASE WHEN cp.owner_user_id = p_user THEN cp.counterparty_user_id ELSE cp.owner_user_id END
      WHERE (cp.owner_user_id = p_user OR cp.counterparty_user_id = p_user) AND cp.status = 'completed')
    -- The fifth piece of work made it.
    WHEN 'portfolio_pro' THEN (
      SELECT i.created_at FROM public.creator_portfolio_items i
      WHERE i.user_id = p_user AND i.is_visible ORDER BY i.created_at OFFSET 4 LIMIT 1)
  END;
$$;
REVOKE ALL ON FUNCTION public.creator_badge_date(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.creator_badge_date(UUID, TEXT) TO service_role;

-- Only ever earlier: nobody is told they earned a badge later than they had it.
UPDATE public.creator_badges b
   SET earned_at = d.at
  FROM (SELECT user_id, badge, public.creator_badge_date(user_id, badge) AS at FROM public.creator_badges) d
 WHERE d.user_id = b.user_id AND d.badge = b.badge AND d.at < b.earned_at;

-- As 216, with the real badge date, the level date, and level_dates in the answer.
CREATE OR REPLACE FUNCTION public.level_up_refresh(p_user UUID, p_opened BOOLEAN DEFAULT FALSE)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_new    JSONB;
  v_f      RECORD;
  v_badges TEXT[];
  v_state  public.creator_level_state%ROWTYPE;
BEGIN
  IF NOT public.level_up_enabled() THEN RETURN NULL; END IF;
  v_new := public.level_up_sync(p_user, p_opened);
  SELECT * INTO v_f FROM public.creator_level_up_facts(ARRAY[p_user]);
  IF v_f.user_id IS NULL THEN RETURN NULL; END IF;

  v_badges := public.creator_badges_for(v_f.instagram_proven, v_f.request_count, v_f.reply_minutes, v_f.finished,
                                        v_f.rating, v_f.rating_brands, v_f.proven, v_f.works);
  INSERT INTO public.creator_badges (user_id, badge, earned_at)
  SELECT p_user, b, coalesce(least(public.creator_badge_date(p_user, b), now()), now()) FROM unnest(v_badges) b
  ON CONFLICT DO NOTHING;
  -- First time on this level. Dropping and climbing back keeps the first date.
  IF v_f.level IS NOT NULL THEN
    INSERT INTO public.creator_level_dates (user_id, level) VALUES (p_user, v_f.level) ON CONFLICT DO NOTHING;
  END IF;
  SELECT * INTO v_state FROM public.creator_level_state WHERE user_id = p_user;

  RETURN jsonb_build_object(
    'level', v_f.level,
    'followers', v_f.followers,
    'accounts', coalesce((SELECT jsonb_agg(jsonb_build_object('platform', a.platform, 'handle', a.handle, 'followers', a.followers,
                                                              'counts_for_level', a.counts_for_level) ORDER BY a.followers DESC NULLS LAST)
                          FROM public.creator_proven_accounts(ARRAY[p_user]) a), '[]'::jsonb),
    'stars', (SELECT jsonb_build_object(
        'total', coalesce(sum(s.points), 0),
        'this_month', coalesce(sum(s.points) FILTER (WHERE m.now_month = date_trunc('month', s.earned_at AT TIME ZONE 'Asia/Kolkata')), 0),
        'replies_this_month', count(*) FILTER (WHERE s.action = 'reply' AND m.now_month = date_trunc('month', s.earned_at AT TIME ZONE 'Asia/Kolkata')),
        'opened_today', coalesce(bool_or(s.dedupe_key = 'open:' || (now() AT TIME ZONE 'Asia/Kolkata')::DATE), false),
        'works', count(*) FILTER (WHERE s.action = 'portfolio'),
        'verified', coalesce(jsonb_agg(s.detail ->> 'platform') FILTER (WHERE s.action = 'verify'), '[]'::jsonb))
      FROM (SELECT date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AS now_month) m
      LEFT JOIN public.creator_stars s ON s.user_id = p_user AND s.revoked_at IS NULL),
    -- The last seven days, oldest first, for the "days in a row" strip.
    'week', (SELECT jsonb_agg(jsonb_build_object('day', d.day, 'opened', EXISTS (
               SELECT 1 FROM public.creator_stars s WHERE s.user_id = p_user AND s.dedupe_key = 'open:' || d.day AND s.revoked_at IS NULL)) ORDER BY d.day)
             FROM (SELECT (now() AT TIME ZONE 'Asia/Kolkata')::DATE - g AS day FROM generate_series(0, 6) g) d),
    'badges', coalesce((SELECT jsonb_agg(jsonb_build_object('key', b.badge, 'earned_at', b.earned_at, 'new', b.seen_at IS NULL))
                        FROM public.creator_badges b WHERE b.user_id = p_user AND b.badge = ANY (v_badges)), '[]'::jsonb),
    'level_dates', coalesce((SELECT jsonb_agg(jsonb_build_object('level', d.level, 'reached_at', d.reached_at) ORDER BY d.level)
                             FROM public.creator_level_dates d WHERE d.user_id = p_user), '[]'::jsonb),
    'progress', jsonb_build_object('requests', v_f.request_count, 'reply_minutes', v_f.reply_minutes, 'finished', v_f.finished,
                                   'rating', v_f.rating, 'rating_count', v_f.rating_count, 'rating_brands', v_f.rating_brands,
                                   'proven', v_f.proven, 'instagram', v_f.instagram_proven, 'works', v_f.works),
    'celebrated_level', coalesce(v_state.celebrated_level, 0),
    'new_stars', v_new);
END;
$$;

-- As 216, plus the badges and levels with their dates.
CREATE OR REPLACE FUNCTION public.admin_level_up_history(p_user UUID, p_limit INT DEFAULT 50, p_offset INT DEFAULT 0)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.admin_has_permission('level_up', 'view') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'badges', coalesce((SELECT jsonb_agg(jsonb_build_object('key', b.badge, 'earned_at', b.earned_at) ORDER BY b.earned_at)
                        FROM public.creator_badges b WHERE b.user_id = p_user), '[]'::jsonb),
    'levels', coalesce((SELECT jsonb_agg(jsonb_build_object('level', d.level, 'reached_at', d.reached_at) ORDER BY d.level)
                        FROM public.creator_level_dates d WHERE d.user_id = p_user), '[]'::jsonb),
    'total', (SELECT count(*) FROM public.creator_stars WHERE user_id = p_user),
    'rows', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.earned_at DESC, x.id DESC) FROM (
      SELECT s.id, s.action, s.points, s.detail, s.earned_at, s.revoked_at, s.revoke_reason, a.name AS revoked_by_name
      FROM public.creator_stars s LEFT JOIN public.profiles a ON a.id = s.revoked_by
      WHERE s.user_id = p_user ORDER BY s.earned_at DESC, s.id DESC
      LIMIT least(greatest(coalesce(p_limit, 50), 1), 200) OFFSET greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb));
END;
$$;
