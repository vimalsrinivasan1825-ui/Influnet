-- 261: Threads can be added and proven, like X.
--
-- The column (209) and the list on the public page (215) already have it. What is
-- left is every place that names the networks one by one. Each function below is
-- its newest version with Threads added and nothing else changed.

ALTER TABLE public.social_account_claims DROP CONSTRAINT IF EXISTS social_account_claims_platform_check;
ALTER TABLE public.social_account_claims ADD CONSTRAINT social_account_claims_platform_check
  CHECK (platform IN ('instagram', 'youtube', 'linkedin', 'website', 'facebook', 'twitter', 'threads'));

ALTER TABLE public.social_snapshots DROP CONSTRAINT IF EXISTS social_snapshots_platform_check;
ALTER TABLE public.social_snapshots ADD CONSTRAINT social_snapshots_platform_check
  CHECK (platform IN ('instagram', 'youtube', 'tiktok', 'facebook', 'twitter', 'snapchat', 'linkedin', 'threads'));

-- As in 258.
CREATE OR REPLACE FUNCTION public.initiate_social_claim(p_platform text, p_handle text, p_code text, p_ttl_seconds integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  uid uuid := auth.uid();
  cid uuid;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF p_platform NOT IN ('instagram', 'youtube', 'linkedin', 'website', 'facebook', 'twitter', 'threads') THEN
    RAISE EXCEPTION 'Invalid platform: %', p_platform;
  END IF;
  IF p_handle IS NULL OR length(btrim(p_handle)) = 0 THEN
    RAISE EXCEPTION 'Handle is required';
  END IF;

  SELECT id INTO cid FROM public.social_account_claims
  WHERE user_id = uid AND platform = p_platform AND handle = p_handle AND status = 'verified';
  IF cid IS NOT NULL THEN
    RETURN jsonb_build_object('claim_id', cid, 'status', 'verified');
  END IF;

  -- Refuse if this handle is already verified by a DIFFERENT user.
  IF EXISTS (
    SELECT 1 FROM public.social_account_claims
    WHERE platform = p_platform AND handle = p_handle
      AND status = 'verified' AND user_id <> uid
      -- 258: a holder who took their link away does not keep the name from its owner.
      AND NOT (p_platform = 'instagram' AND public.instagram_link_paused(user_id))
  ) THEN
    RAISE EXCEPTION 'This % account is already verified by another Influnet account', p_platform
      USING ERRCODE = 'raise_exception';
  END IF;

  INSERT INTO public.social_account_claims (user_id, platform, handle, code, status, attempts, expires_at, verified_at, updated_at)
  VALUES (uid, p_platform, p_handle, p_code, 'pending', 0, now() + make_interval(secs => p_ttl_seconds), NULL, now())
  ON CONFLICT (user_id, platform, handle) DO UPDATE
    SET code = EXCLUDED.code,
        status = 'pending',
        attempts = 0,
        expires_at = EXCLUDED.expires_at,
        verified_at = NULL,
        last_attempt_at = NULL,
        proof = NULL,
        updated_at = now()
  RETURNING id INTO cid;

  RETURN jsonb_build_object('claim_id', cid, 'status', 'pending');
END;
$$;

-- As in 216. Threads followers count towards the level, as X's do.
CREATE OR REPLACE FUNCTION public.creator_proven_accounts(p_users UUID[] DEFAULT NULL)
RETURNS TABLE (user_id UUID, platform TEXT, handle TEXT, followers BIGINT, counts_for_level BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT ip.user_id, v.platform, btrim(v.handle),
         nullif(s.follower_count, 0), v.platform <> 'linkedin'
  FROM public.influencer_profiles ip
  CROSS JOIN LATERAL (VALUES
    ('instagram', ip.instagram_handle), ('youtube', ip.youtube_handle), ('facebook', ip.facebook_handle),
    ('twitter', ip.twitter_handle), ('linkedin', ip.linkedin_handle),
    ('threads', ip.threads_handle)
  ) AS v(platform, handle)
  JOIN public.social_account_claims c
    ON c.user_id = ip.user_id AND c.platform = v.platform AND c.status = 'verified'
   AND c.handle = public.social_handle_key(v.handle)
  LEFT JOIN public.social_snapshots s
    ON s.user_id = ip.user_id AND s.platform = v.platform
   AND public.social_handle_key(s.handle) = public.social_handle_key(v.handle)
  WHERE p_users IS NULL OR ip.user_id = ANY (p_users);
$$;

-- As in 245.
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
    WHERE c.user_id = p_user AND c.status = 'verified' AND c.platform IN ('instagram', 'youtube', 'facebook', 'twitter', 'linkedin', 'threads')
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

-- As in 116.
CREATE OR REPLACE FUNCTION public.normalise_link_type(p_link_type TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE lower(coalesce(trim(p_link_type), ''))
    WHEN 'instagram' THEN 'instagram'
    WHEN 'youtube'   THEN 'youtube'
    WHEN 'facebook'  THEN 'facebook'
    WHEN 'twitter'   THEN 'twitter'
    WHEN 'x'         THEN 'twitter'
    WHEN 'snapchat'  THEN 'snapchat'
    WHEN 'linkedin'  THEN 'linkedin'
    WHEN 'threads'   THEN 'threads'
    WHEN 'website'   THEN 'website'
    WHEN 'profile'   THEN 'profile'
    ELSE 'other'
  END;
$$;

-- As in 229: how many networks a person has named, for the console.
CREATE OR REPLACE FUNCTION public.people_stats(p_ids UUID[])
RETURNS TABLE (
  user_id            UUID,
  social_handles     INTEGER,
  followers          BIGINT,
  portfolio_items    INTEGER,
  profile_views      INTEGER,
  profile_views_30d  INTEGER,
  invoices           INTEGER,
  tax_invoices       INTEGER,
  requests_received  INTEGER,
  requests_sent      INTEGER,
  requests_accepted  INTEGER,
  requests_declined  INTEGER,
  requests_on_hold   INTEGER,
  requests_pending   INTEGER
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH ids AS (
    SELECT DISTINCT unnest(p_ids) AS id
  ),
  rec AS (
    SELECT r.to_user_id AS id,
           count(*) AS total,
           count(*) FILTER (WHERE r.status::text = 'accepted') AS accepted,
           count(*) FILTER (WHERE r.status::text = 'declined') AS declined,
           count(*) FILTER (WHERE r.status::text = 'on_hold')  AS on_hold,
           count(*) FILTER (WHERE r.status::text = 'pending')  AS pending
    FROM public.collab_requests r
    WHERE r.to_user_id = ANY (p_ids)
    GROUP BY 1
  ),
  snt AS (
    SELECT r.from_user_id AS id,
           count(*) AS total,
           count(*) FILTER (WHERE r.status::text = 'accepted') AS accepted,
           count(*) FILTER (WHERE r.status::text = 'declined') AS declined,
           count(*) FILTER (WHERE r.status::text = 'on_hold')  AS on_hold,
           count(*) FILTER (WHERE r.status::text = 'pending')  AS pending
    FROM public.collab_requests r
    WHERE r.from_user_id = ANY (p_ids)
    GROUP BY 1
  ),
  port AS (
    SELECT c.user_id AS id, count(*) AS n
    FROM public.creator_portfolio_items c
    WHERE c.user_id = ANY (p_ids)
    GROUP BY 1
  ),
  vis AS (
    SELECT v.profile_user_id AS id,
           sum(v.opens) AS total,
           sum(v.opens) FILTER (
             WHERE v.visited_on > (now() AT TIME ZONE 'Asia/Kolkata')::DATE - 30
           ) AS last30
    FROM public.profile_visits v
    WHERE v.profile_user_id = ANY (p_ids)
    GROUP BY 1
  ),
  docs AS (
    SELECT d.issued_by AS id,
           count(*) AS total,
           count(*) FILTER (WHERE d.kind = 'tax_invoice') AS tax
    FROM public.project_documents d
    WHERE d.issued_by = ANY (p_ids) AND d.cancelled_at IS NULL
    GROUP BY 1
  )
  SELECT
    i.id,
    ( (nullif(btrim(ip.instagram_handle), '') IS NOT NULL)::INT
    + (nullif(btrim(ip.youtube_handle),   '') IS NOT NULL)::INT
    + (nullif(btrim(ip.tiktok_handle),    '') IS NOT NULL)::INT
    + (nullif(btrim(ip.facebook_handle),  '') IS NOT NULL)::INT
    + (nullif(btrim(ip.twitter_handle),   '') IS NOT NULL)::INT
    + (nullif(btrim(ip.linkedin_handle),  '') IS NOT NULL)::INT
    + (nullif(btrim(ip.threads_handle),   '') IS NOT NULL)::INT
    + (nullif(btrim(ip.snapchat_handle),  '') IS NOT NULL)::INT )::INTEGER,
    ( coalesce(ip.instagram_followers, 0)::BIGINT
    + coalesce(ip.youtube_subscribers, 0)::BIGINT
    + coalesce(ip.tiktok_followers,    0)::BIGINT
    + coalesce(ip.facebook_followers,  0)::BIGINT
    + coalesce(ip.twitter_followers,   0)::BIGINT ),
    coalesce(port.n, 0)::INTEGER,
    coalesce(vis.total, 0)::INTEGER,
    coalesce(vis.last30, 0)::INTEGER,
    coalesce(docs.total, 0)::INTEGER,
    coalesce(docs.tax, 0)::INTEGER,
    coalesce(rec.total, 0)::INTEGER,
    coalesce(snt.total, 0)::INTEGER,
    coalesce(CASE WHEN p.role::text = 'influencer' THEN rec.accepted ELSE snt.accepted END, 0)::INTEGER,
    coalesce(CASE WHEN p.role::text = 'influencer' THEN rec.declined ELSE snt.declined END, 0)::INTEGER,
    coalesce(CASE WHEN p.role::text = 'influencer' THEN rec.on_hold  ELSE snt.on_hold  END, 0)::INTEGER,
    coalesce(CASE WHEN p.role::text = 'influencer' THEN rec.pending  ELSE snt.pending  END, 0)::INTEGER
  FROM ids i
  JOIN public.profiles p ON p.id = i.id
  LEFT JOIN public.influencer_profiles ip ON ip.user_id = i.id
  LEFT JOIN rec  ON rec.id  = i.id
  LEFT JOIN snt  ON snt.id  = i.id
  LEFT JOIN port ON port.id = i.id
  LEFT JOIN vis  ON vis.id  = i.id
  LEFT JOIN docs ON docs.id = i.id;
$$;
