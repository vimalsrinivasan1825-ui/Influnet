-- 216: Level Up — creator levels, stars and badges (first release).
--
--   LEVEL  one of ten, from the followers Influnet itself read on Instagram,
--          YouTube, Facebook and X accounts the creator has PROVEN they own.
--          Worked out live, never stored as a claim.
--   STARS  a ledger (creator_stars). Every star is a row with its reason. A row
--          is derived from something that really happened in another table, and
--          UNIQUE (user_id, dedupe_key) means one action can never pay twice.
--          Taking a star back marks the row revoked; the row stays, so the same
--          action cannot earn it again.
--   BADGES worked out live. creator_badges only remembers the first time a
--          creator had one, so "new badge" is celebrated once.
--
-- Nothing here is writable by a client. The API calls these functions with the
-- service role after checking who is asking; the console goes through the
-- admin_* functions, which check the caller's own section access.
--
-- The game ships switched OFF (level_up_settings.enabled). Stars have no money
-- value: nothing in the database converts them to anything.

-- ── 1. Settings ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.level_up_settings (
  id         BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  enabled    BOOLEAN NOT NULL DEFAULT FALSE,
  -- First time it was switched on. Replies sent before this earn nothing, so a
  -- launch does not hand out stars for a year of old requests.
  started_at TIMESTAMPTZ,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO public.level_up_settings (id) VALUES (TRUE) ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.level_up_settings_touch()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.enabled AND NEW.started_at IS NULL THEN NEW.started_at := now(); END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS level_up_settings_touch ON public.level_up_settings;
CREATE TRIGGER level_up_settings_touch BEFORE UPDATE ON public.level_up_settings
  FOR EACH ROW EXECUTE FUNCTION public.level_up_settings_touch();

CREATE OR REPLACE FUNCTION public.level_up_enabled()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT coalesce((SELECT enabled FROM public.level_up_settings), false); $$;

-- ── 2. Stars, badges, level state ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.creator_stars (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id       UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  action        TEXT NOT NULL CHECK (action IN ('open', 'reply', 'verify', 'portfolio', 'rated')),
  points        SMALLINT NOT NULL CHECK (points BETWEEN 1 AND 10),
  -- What makes this action the same action: 'open:2026-12-25', 'reply:<brand>:<day>',
  -- 'verify:youtube', 'portfolio:<md5 of the link>', 'rated:<brand>'.
  dedupe_key    TEXT NOT NULL,
  -- Shown in the history: a brand's name, a network, how many minutes it took.
  detail        JSONB NOT NULL DEFAULT '{}'::jsonb,
  earned_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at    TIMESTAMPTZ,
  revoked_by    UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  revoke_reason TEXT CHECK (revoke_reason IS NULL OR char_length(revoke_reason) <= 300),
  CONSTRAINT creator_stars_once UNIQUE (user_id, dedupe_key)
);
CREATE INDEX IF NOT EXISTS creator_stars_user_idx ON public.creator_stars (user_id, earned_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS creator_stars_created_idx ON public.creator_stars (created_at DESC);

CREATE TABLE IF NOT EXISTS public.creator_badges (
  user_id   UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  badge     TEXT NOT NULL CHECK (badge IN ('verified', 'fast_replier', 'first_collab', 'top_rated', 'everywhere', 'portfolio_pro')),
  earned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  seen_at   TIMESTAMPTZ,
  PRIMARY KEY (user_id, badge)
);

CREATE TABLE IF NOT EXISTS public.creator_level_state (
  user_id          UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  -- The highest level the creator has already been congratulated on. Dropping
  -- under a level and climbing back is not a second level-up.
  celebrated_level SMALLINT NOT NULL DEFAULT 0 CHECK (celebrated_level BETWEEN 0 AND 10),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.level_up_settings   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_stars       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_badges      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_level_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.level_up_settings, public.creator_stars, public.creator_badges, public.creator_level_state
  FROM anon, authenticated;
GRANT ALL ON public.level_up_settings, public.creator_stars, public.creator_badges, public.creator_level_state
  TO service_role;

-- ── 3. When was a request first answered? ──────────────────────────────────
-- updated_at moves on every change, so a declined request reopened a week later
-- looked like a week-long reply. This is written once, by the database.
ALTER TABLE public.collab_requests ADD COLUMN IF NOT EXISTS first_response_at TIMESTAMPTZ;

ALTER TABLE public.collab_requests DISABLE TRIGGER USER;
UPDATE public.collab_requests SET first_response_at = updated_at
 WHERE status IN ('accepted', 'declined') AND first_response_at IS NULL;
ALTER TABLE public.collab_requests ENABLE TRIGGER USER;

CREATE OR REPLACE FUNCTION public.collab_requests_response_time()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE is_client BOOLEAN := current_user IN ('anon', 'authenticated');
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF is_client THEN
      NEW.created_at := now();
      NEW.first_response_at := NULL;
    END IF;
    RETURN NEW;
  END IF;
  IF is_client THEN
    NEW.created_at := OLD.created_at;
    NEW.first_response_at := OLD.first_response_at;
  END IF;
  -- Putting a request on hold is not an answer; accepting or saying no is.
  IF OLD.first_response_at IS NULL AND NEW.first_response_at IS NULL
     AND OLD.status IN ('pending', 'on_hold') AND NEW.status IN ('accepted', 'declined') THEN
    NEW.first_response_at := now();
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS collab_requests_response_time ON public.collab_requests;
CREATE TRIGGER collab_requests_response_time BEFORE INSERT OR UPDATE ON public.collab_requests
  FOR EACH ROW EXECUTE FUNCTION public.collab_requests_response_time();

CREATE INDEX IF NOT EXISTS collab_requests_to_created_idx ON public.collab_requests (to_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS reviews_to_user_idx ON public.reviews (to_user_id);

-- ── 4. The ladder ──────────────────────────────────────────────────────────
-- Same numbers as LEVELS in packages/core/src/level-up.ts; a unit test compares
-- the two.
CREATE OR REPLACE FUNCTION public.creator_level_floors()
RETURNS BIGINT[] LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$ SELECT ARRAY[0, 10000, 25000, 50000, 100000, 500000, 750000, 1000000, 3000000, 5000000]::BIGINT[]; $$;

CREATE OR REPLACE FUNCTION public.creator_level_for(p_followers BIGINT)
RETURNS SMALLINT LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public
AS $$ SELECT count(*)::SMALLINT FROM unnest(public.creator_level_floors()) f WHERE f <= greatest(coalesce(p_followers, 0), 0); $$;

-- Proven accounts and the followers we read on them. A null count means the
-- account is proven but its number has not been read yet. NULL = every creator.
CREATE OR REPLACE FUNCTION public.creator_proven_accounts(p_users UUID[] DEFAULT NULL)
RETURNS TABLE (user_id UUID, platform TEXT, handle TEXT, followers BIGINT, counts_for_level BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT ip.user_id, v.platform, btrim(v.handle),
         nullif(s.follower_count, 0), v.platform <> 'linkedin'
  FROM public.influencer_profiles ip
  CROSS JOIN LATERAL (VALUES
    ('instagram', ip.instagram_handle), ('youtube', ip.youtube_handle), ('facebook', ip.facebook_handle),
    ('twitter', ip.twitter_handle), ('linkedin', ip.linkedin_handle)
  ) AS v(platform, handle)
  JOIN public.social_account_claims c
    ON c.user_id = ip.user_id AND c.platform = v.platform AND c.status = 'verified'
   AND c.handle = public.social_handle_key(v.handle)
  LEFT JOIN public.social_snapshots s
    ON s.user_id = ip.user_id AND s.platform = v.platform
   AND public.social_handle_key(s.handle) = public.social_handle_key(v.handle)
  WHERE p_users IS NULL OR ip.user_id = ANY (p_users);
$$;

-- ── 5. Facts a brand sees, for many creators at once ───────────────────────
-- Usual reply time is the middle one of the last 20 brand requests. One that sat
-- unanswered for a day counts as "never", so ignoring people cannot look fast. A
-- request the brand withdrew before an answer is nobody's fault and is left out.
CREATE OR REPLACE FUNCTION public.creator_level_up_facts(p_users UUID[])
RETURNS TABLE (
  user_id UUID, proven INT, instagram_proven BOOLEAN, followers BIGINT, level SMALLINT,
  request_count INT, reply_minutes INT, finished INT, rating NUMERIC, rating_count INT, rating_brands INT, works INT
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT p.id, a.proven, a.ig, a.followers,
         CASE WHEN a.level_accounts > 0 THEN public.creator_level_for(a.followers) END,
         r.n, r.minutes, f.n, v.avg_rating, v.n, v.brands, w.n
  FROM public.profiles p
  CROSS JOIN LATERAL (
    SELECT count(*)::INT AS proven, coalesce(bool_or(x.platform = 'instagram'), false) AS ig,
           coalesce(sum(x.followers) FILTER (WHERE x.counts_for_level), 0)::BIGINT AS followers,
           count(*) FILTER (WHERE x.counts_for_level) AS level_accounts
    FROM public.creator_proven_accounts(ARRAY[p.id]) x
  ) a
  CROSS JOIN LATERAL (
    -- 525600 minutes (a year) stands for "never answered".
    SELECT count(*)::INT AS n,
           (percentile_disc(0.5) WITHIN GROUP (ORDER BY q.minutes))::INT AS minutes
    FROM (
      SELECT CASE WHEN cr.first_response_at IS NULL THEN 525600
                  ELSE least(greatest(extract(epoch FROM cr.first_response_at - cr.created_at) / 60, 0), 525600) END AS minutes
      FROM public.collab_requests cr
      JOIN public.profiles b ON b.id = cr.from_user_id AND b.role = 'business_owner'
      WHERE cr.to_user_id = p.id
        AND (cr.first_response_at IS NOT NULL
             OR (cr.status <> 'cancelled' AND cr.created_at < now() - INTERVAL '24 hours'))
      ORDER BY cr.created_at DESC LIMIT 20
    ) q
  ) r
  CROSS JOIN LATERAL (
    SELECT count(*)::INT AS n
    FROM public.campaign_projects cp
    JOIN public.profiles b ON b.role = 'business_owner'
     AND b.id = CASE WHEN cp.owner_user_id = p.id THEN cp.counterparty_user_id ELSE cp.owner_user_id END
    WHERE (cp.owner_user_id = p.id OR cp.counterparty_user_id = p.id) AND cp.status = 'completed'
  ) f
  CROSS JOIN LATERAL (
    SELECT round(avg(rv.rating)::NUMERIC, 1) AS avg_rating, count(*)::INT AS n, count(DISTINCT rv.from_user_id)::INT AS brands
    FROM public.reviews rv
    JOIN public.campaign_projects cp ON cp.id = rv.project_id AND cp.status = 'completed'
    JOIN public.profiles b ON b.id = rv.from_user_id AND b.role = 'business_owner'
    WHERE rv.to_user_id = p.id
  ) v
  CROSS JOIN LATERAL (
    SELECT count(*)::INT AS n FROM public.creator_portfolio_items i WHERE i.user_id = p.id AND i.is_visible
  ) w
  WHERE p.id = ANY (p_users) AND p.role = 'influencer';
$$;

-- The one place a badge is decided.
CREATE OR REPLACE FUNCTION public.creator_badges_for(
  p_instagram BOOLEAN, p_requests INT, p_reply_minutes INT, p_finished INT,
  p_rating NUMERIC, p_rating_brands INT, p_proven INT, p_works INT
)
RETURNS TEXT[] LANGUAGE sql IMMUTABLE
AS $$
  SELECT array_remove(ARRAY[
    CASE WHEN p_instagram THEN 'verified' END,
    CASE WHEN p_requests >= 5 AND p_reply_minutes <= 60 THEN 'fast_replier' END,
    CASE WHEN p_finished >= 1 THEN 'first_collab' END,
    CASE WHEN p_rating >= 4.5 AND p_rating_brands >= 3 THEN 'top_rated' END,
    CASE WHEN p_proven >= 3 THEN 'everywhere' END,
    CASE WHEN p_works >= 5 THEN 'portfolio_pro' END
  ], NULL);
$$;

-- For brands: level, badges, rating and usual reply time. No stars and no
-- follower total: stars are between the creator and Influnet.
CREATE OR REPLACE FUNCTION public.get_creators_level_up(p_users UUID[])
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT CASE WHEN NOT public.level_up_enabled() THEN '[]'::jsonb ELSE coalesce(jsonb_agg(jsonb_build_object(
    'user_id', f.user_id, 'level', f.level,
    'badges', to_jsonb(public.creator_badges_for(f.instagram_proven, f.request_count, f.reply_minutes, f.finished,
                                                 f.rating, f.rating_brands, f.proven, f.works)),
    'rating', f.rating, 'rating_count', f.rating_count,
    -- Fewer than three requests is a coincidence, not a habit.
    'reply_minutes', CASE WHEN f.request_count >= 3 THEN f.reply_minutes END
  )), '[]'::jsonb) END
  FROM public.creator_level_up_facts(p_users[1:200]) f;
$$;

-- ── 6. Paying stars ────────────────────────────────────────────────────────
-- Reads what really happened and writes any star not yet paid. Safe to run at
-- any time, any number of times. Returns only what it paid just now.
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

-- Everything the creator's own screens need, in one round trip.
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
  INSERT INTO public.creator_badges (user_id, badge) SELECT p_user, unnest(v_badges) ON CONFLICT DO NOTHING;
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
    'progress', jsonb_build_object('requests', v_f.request_count, 'reply_minutes', v_f.reply_minutes, 'finished', v_f.finished,
                                   'rating', v_f.rating, 'rating_count', v_f.rating_count, 'rating_brands', v_f.rating_brands,
                                   'proven', v_f.proven, 'instagram', v_f.instagram_proven, 'works', v_f.works),
    'celebrated_level', coalesce(v_state.celebrated_level, 0),
    'new_stars', v_new);
END;
$$;

-- The creator has watched the celebration.
CREATE OR REPLACE FUNCTION public.level_up_seen(p_user UUID, p_level INT DEFAULT NULL, p_badges TEXT[] DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_level SMALLINT;
BEGIN
  IF p_level IS NOT NULL THEN
    -- Never past the level they really hold: a future level-up must still show.
    SELECT least(f.level, p_level) INTO v_level FROM public.creator_level_up_facts(ARRAY[p_user]) f;
    IF v_level >= 1 THEN
      INSERT INTO public.creator_level_state (user_id, celebrated_level) VALUES (p_user, v_level)
      ON CONFLICT (user_id) DO UPDATE
        SET celebrated_level = greatest(creator_level_state.celebrated_level, EXCLUDED.celebrated_level), updated_at = now();
    END IF;
  END IF;
  UPDATE public.creator_badges SET seen_at = now()
   WHERE user_id = p_user AND badge = ANY (coalesce(p_badges, '{}')) AND seen_at IS NULL;
END;
$$;

-- Server only, all of it.
DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'level_up_enabled()', 'creator_proven_accounts(uuid[])', 'creator_level_up_facts(uuid[])', 'get_creators_level_up(uuid[])',
    'level_up_sync(uuid, boolean)', 'level_up_refresh(uuid, boolean)', 'level_up_seen(uuid, integer, text[])'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;

-- ── 7. Console ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_delegable_modules()
RETURNS TEXT[]
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT ARRAY[
    'overview', 'calls', 'ad_spend', 'manual_payments',
    'founder', 'activity', 'analytics', 'customers', 'app_activity',
    'campaigns', 'projects', 'requests', 'marketplace',
    'payments', 'subscribers',
    'broadcasts', 'leads', 'early_access', 'events', 'level_up',
    'approvals', 'users', 'access', 'support', 'moderation', 'feedback',
    'report_builder', 'errors', 'otp',
    'team'
  ]::TEXT[];
$$;

CREATE OR REPLACE FUNCTION public.admin_level_up_report(
  p_search TEXT DEFAULT NULL,
  p_filter TEXT DEFAULT NULL,   -- million (1M+ on Instagram) | removed
  p_limit  INT DEFAULT 50,
  p_offset INT DEFAULT 0
)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_limit  INT := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset INT := greatest(coalesce(p_offset, 0), 0);
  v_q      TEXT := nullif(lower(btrim(coalesce(p_search, ''))), '');
  v_result JSONB;
BEGIN
  IF NOT public.admin_has_permission('level_up', 'view') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  WITH acc AS (
    SELECT a.user_id, coalesce(sum(a.followers), 0)::BIGINT AS followers,
           coalesce(max(a.followers) FILTER (WHERE a.platform = 'instagram'), 0)::BIGINT AS instagram
    FROM public.creator_proven_accounts(NULL) a WHERE a.counts_for_level GROUP BY 1
  ),
  st AS (
    SELECT s.user_id, coalesce(sum(s.points) FILTER (WHERE s.revoked_at IS NULL), 0)::INT AS stars,
           count(*) FILTER (WHERE s.revoked_at IS NOT NULL)::INT AS removed, max(s.earned_at) AS last_star_at
    FROM public.creator_stars s GROUP BY 1
  ),
  base AS (
    SELECT p.id AS user_id, p.name, p.email, ip.username, coalesce(p.is_test_user, false) AS is_test,
           acc.followers, acc.instagram, CASE WHEN acc.user_id IS NOT NULL THEN public.creator_level_for(acc.followers) END AS level,
           coalesce(st.stars, 0) AS stars, coalesce(st.removed, 0) AS removed, st.last_star_at,
           public.current_tier(p.id)::TEXT = 'pro' AS is_pro
    FROM public.profiles p
    JOIN public.influencer_profiles ip ON ip.user_id = p.id
    LEFT JOIN acc ON acc.user_id = p.id
    LEFT JOIN st ON st.user_id = p.id
    WHERE p.role = 'influencer' AND (acc.user_id IS NOT NULL OR st.user_id IS NOT NULL)
  ),
  filtered AS (
    SELECT * FROM base
    WHERE (p_filter IS NULL OR (p_filter = 'million' AND instagram >= 1000000) OR (p_filter = 'removed' AND removed > 0))
      AND (v_q IS NULL OR lower(coalesce(name, '')) LIKE '%' || v_q || '%' OR lower(coalesce(email, '')) LIKE '%' || v_q || '%'
           OR lower(coalesce(username, '')) LIKE '%' || v_q || '%')
  )
  SELECT jsonb_build_object(
    'settings', (SELECT to_jsonb(s) - 'id' - 'updated_by' FROM public.level_up_settings s),
    'summary', jsonb_build_object(
      'creators', (SELECT count(*) FROM base WHERE NOT is_test AND level IS NOT NULL),
      'stars', (SELECT coalesce(sum(stars), 0) FROM base WHERE NOT is_test),
      'stars_7d', (SELECT coalesce(sum(s.points), 0) FROM public.creator_stars s JOIN base b ON b.user_id = s.user_id AND NOT b.is_test
                    WHERE s.revoked_at IS NULL AND s.created_at > now() - INTERVAL '7 days'),
      'removed', (SELECT count(*) FROM public.creator_stars WHERE revoked_at IS NOT NULL),
      'million_without_pro', (SELECT count(*) FROM base WHERE instagram >= 1000000 AND NOT is_pro AND NOT is_test)),
    'levels', (SELECT jsonb_agg(jsonb_build_object('level', g.n, 'creators', (SELECT count(*) FROM base WHERE level = g.n AND NOT is_test)) ORDER BY g.n)
               FROM generate_series(1, 10) AS g(n)),
    'total', (SELECT count(*) FROM filtered),
    'rows', coalesce((SELECT jsonb_agg(to_jsonb(f) ORDER BY f.stars DESC, f.followers DESC NULLS LAST, f.user_id)
             FROM (SELECT * FROM filtered ORDER BY stars DESC, followers DESC NULLS LAST, user_id LIMIT v_limit OFFSET v_offset) f), '[]'::jsonb)
  ) INTO v_result;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_level_up_history(p_user UUID, p_limit INT DEFAULT 50, p_offset INT DEFAULT 0)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.admin_has_permission('level_up', 'view') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'total', (SELECT count(*) FROM public.creator_stars WHERE user_id = p_user),
    'rows', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.earned_at DESC, x.id DESC) FROM (
      SELECT s.id, s.action, s.points, s.detail, s.earned_at, s.revoked_at, s.revoke_reason, a.name AS revoked_by_name
      FROM public.creator_stars s LEFT JOIN public.profiles a ON a.id = s.revoked_by
      WHERE s.user_id = p_user ORDER BY s.earned_at DESC, s.id DESC
      LIMIT least(greatest(coalesce(p_limit, 50), 1), 200) OFFSET greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb));
END;
$$;

-- Take a star back, or give it back if that was a mistake. Returns the creator.
CREATE OR REPLACE FUNCTION public.admin_set_star_removed(p_star BIGINT, p_removed BOOLEAN, p_reason TEXT DEFAULT NULL)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_user UUID;
BEGIN
  IF NOT public.admin_has_permission('level_up', 'manage') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  UPDATE public.creator_stars
     SET revoked_at    = CASE WHEN p_removed THEN now() END,
         revoked_by    = CASE WHEN p_removed THEN auth.uid() END,
         revoke_reason = CASE WHEN p_removed THEN left(nullif(btrim(p_reason), ''), 300) END
   WHERE id = p_star AND (revoked_at IS NULL) = p_removed
  RETURNING user_id INTO v_user;
  RETURN v_user;
END;
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'admin_level_up_report(text, text, integer, integer)', 'admin_level_up_history(uuid, integer, integer)',
    'admin_set_star_removed(bigint, boolean, text)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END $$;
