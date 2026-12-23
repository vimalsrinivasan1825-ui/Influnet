-- 215: a social account is public only once its owner has proven it, and
-- creators with the biggest Instagram audiences get a rank.
--
-- Until now any creator could type somebody else's Facebook, YouTube, X or
-- LinkedIn name and it appeared on their public profile. The Instagram
-- bio-link check decided the badge, not whether the account was shown.
--
-- From here on every public reader asks one question: is there a verified row in
-- social_account_claims for this user, network and name? Unproven accounts stay
-- saved and visible to their owner; nothing is deleted.

-- ── 1. Which networks can be claimed / captured ─────────────────────────────
ALTER TABLE public.social_account_claims DROP CONSTRAINT IF EXISTS social_account_claims_platform_check;
ALTER TABLE public.social_account_claims ADD CONSTRAINT social_account_claims_platform_check
  CHECK (platform IN ('instagram', 'youtube', 'linkedin', 'website', 'facebook', 'twitter'));

ALTER TABLE public.social_snapshots DROP CONSTRAINT IF EXISTS social_snapshots_platform_check;
ALTER TABLE public.social_snapshots ADD CONSTRAINT social_snapshots_platform_check
  CHECK (platform IN ('instagram', 'youtube', 'tiktok', 'facebook', 'twitter', 'snapchat', 'linkedin'));

-- ── 2. The one definition of "proven" ───────────────────────────────────────
CREATE OR REPLACE FUNCTION public.social_handle_key(p_handle text)
RETURNS text
LANGUAGE sql
IMMUTABLE PARALLEL SAFE
AS $$
  SELECT nullif(lower(regexp_replace(btrim(coalesce(p_handle, '')), '^@+', '')), '');
$$;

CREATE OR REPLACE FUNCTION public.social_account_proven(p_user_id uuid, p_platform text, p_handle text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.social_account_claims c
    WHERE c.user_id = p_user_id
      AND c.platform = p_platform
      AND c.handle = public.social_handle_key(p_handle)
      AND c.status = 'verified'
  );
$$;
-- The snapshot read policy below runs as the reader, so readers must be able to
-- call it. It answers yes/no about accounts that are already public.
REVOKE ALL ON FUNCTION public.social_account_proven(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.social_account_proven(uuid, text, text) TO anon, authenticated, service_role;

-- ── 3. Starting a claim ─────────────────────────────────────────────────────
-- Changed from 058: YouTube is allowed, and restarting a claim the caller has
-- already proven no longer throws the proof away (it used to go back to
-- 'pending', which would now hide the account from their own public page).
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
  IF p_platform NOT IN ('instagram', 'youtube', 'linkedin', 'website', 'facebook', 'twitter') THEN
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

-- ── 4. A creator's networks ─────────────────────────────────────────────────
-- Counts come from the captured snapshot of the SAME account only. The count
-- columns on influencer_profiles are filled from the signup form as well, so
-- they are not evidence of anything.
CREATE OR REPLACE FUNCTION public.creator_socials_json(p_user_id uuid, p_include_unproven boolean)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH h AS (
    SELECT v.platform, btrim(v.handle) AS handle, v.ord,
           public.social_account_proven(p_user_id, v.platform, v.handle) AS proven
    FROM public.influencer_profiles ip
    CROSS JOIN LATERAL (VALUES
      (1,  'instagram', ip.instagram_handle),
      (2,  'youtube',   ip.youtube_handle),
      (3,  'facebook',  ip.facebook_handle),
      (4,  'twitter',   ip.twitter_handle),
      (5,  'linkedin',  ip.linkedin_handle),
      (6,  'tiktok',    ip.tiktok_handle),
      (7,  'snapchat',  ip.snapchat_handle),
      (8,  'threads',   ip.threads_handle),
      (9,  'pinterest', ip.pinterest_handle),
      (10, 'telegram',  ip.telegram_handle),
      (11, 'twitch',    ip.twitch_handle)
    ) AS v(ord, platform, handle)
    WHERE ip.user_id = p_user_id AND nullif(btrim(v.handle), '') IS NOT NULL
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'platform',   h.platform,
           'handle',     h.handle,
           'followers',  coalesce(nullif(s.follower_count, 0), c.followers),
           'source',     CASE WHEN nullif(s.follower_count, 0) IS NOT NULL THEN 'platform'
                              WHEN c.followers IS NOT NULL THEN 'self' END,
           'updated_at', CASE WHEN nullif(s.follower_count, 0) IS NOT NULL THEN s.fetched_at ELSE c.updated_at END,
           'verified',   h.proven
         ) ORDER BY h.proven DESC, coalesce(nullif(s.follower_count, 0), c.followers) DESC NULLS LAST, h.ord), '[]'::jsonb)
  FROM h
  LEFT JOIN public.creator_social_counts c
    ON c.user_id = p_user_id AND c.platform = h.platform AND lower(c.handle) = lower(h.handle)
  LEFT JOIN public.social_snapshots s
    ON s.user_id = p_user_id AND s.platform = h.platform
   AND public.social_handle_key(s.handle) = public.social_handle_key(h.handle)
  WHERE p_include_unproven OR h.proven;
$$;
REVOKE ALL ON FUNCTION public.creator_socials_json(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.creator_socials_json(uuid, boolean) TO service_role;

-- Public: proven accounts only.
CREATE OR REPLACE FUNCTION public.get_creator_socials(p_user_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$ SELECT public.creator_socials_json(p_user_id, false); $$;

-- The owner's own list, unproven ones included. Server only: the API passes the
-- signed-in user's id.
CREATE OR REPLACE FUNCTION public.get_own_creator_socials(p_user_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$ SELECT public.creator_socials_json(p_user_id, true); $$;
REVOKE ALL ON FUNCTION public.get_own_creator_socials(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_own_creator_socials(uuid) TO service_role;

-- ── 5. Captured posts and numbers ───────────────────────────────────────────
DROP POLICY IF EXISTS social_snapshots_public_read ON public.social_snapshots;
CREATE POLICY social_snapshots_public_read ON public.social_snapshots
  FOR SELECT TO anon, authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR public.social_account_proven(user_id, platform, handle)
  );

-- ── 6. Audience numbers are written by the server, never by the browser ─────
-- 209 already did this for X. The others were still writable by their owner
-- straight through the REST API.
REVOKE UPDATE (instagram_followers, youtube_subscribers, tiktok_followers, facebook_followers, engagement_rate)
  ON public.influencer_profiles FROM authenticated;

-- ── 7. Follower rank ────────────────────────────────────────────────────────
-- Top 1 / 5 / 10 percent by Instagram followers, among every creator whose
-- Instagram we have read ourselves. Only an account its owner has proven can
-- hold a rank. Under 20 creators a percentage means nothing, so there is none.
CREATE INDEX IF NOT EXISTS social_snapshots_platform_followers_idx
  ON public.social_snapshots (platform, follower_count DESC);

CREATE OR REPLACE FUNCTION public.get_creator_rank(p_user_id uuid)
RETURNS smallint
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH me AS (
    SELECT s.follower_count AS n
    FROM public.social_snapshots s
    JOIN public.influencer_profiles ip ON ip.user_id = s.user_id
    JOIN public.profiles p ON p.id = s.user_id
    WHERE s.user_id = p_user_id
      AND s.platform = 'instagram'
      AND s.follower_count > 0
      AND p.role = 'influencer'
      AND NOT coalesce(p.is_test_user, false)
      AND public.social_handle_key(s.handle) = public.social_handle_key(ip.instagram_handle)
      AND public.social_account_proven(s.user_id, 'instagram', s.handle)
  ),
  -- One row per Instagram account: two people typing the same name is one account.
  pool AS (
    SELECT max(s.follower_count) AS n
    FROM public.social_snapshots s
    JOIN public.profiles p ON p.id = s.user_id
    WHERE s.platform = 'instagram'
      AND s.follower_count > 0
      AND p.role = 'influencer'
      AND NOT coalesce(p.is_test_user, false)
    GROUP BY public.social_handle_key(s.handle)
  ),
  pos AS (
    SELECT count(*) AS total, 1 + count(*) FILTER (WHERE pool.n > me.n) AS rank
    FROM me CROSS JOIN pool
  )
  SELECT CASE
           WHEN total < 20 THEN NULL
           WHEN rank * 100 <= total * 1 THEN 1
           WHEN rank * 100 <= total * 5 THEN 5
           WHEN rank * 100 <= total * 10 THEN 10
         END::smallint
  FROM pos;
$$;
REVOKE ALL ON FUNCTION public.get_creator_rank(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_creator_rank(uuid) TO anon, authenticated, service_role;

-- ── 8. Signup: a name is taken only when somebody has proven it ─────────────
-- Typing a name first used to lock its real owner out of signup.
CREATE OR REPLACE FUNCTION public.check_instagram_available(p_handle text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM public.social_account_claims
    WHERE platform = 'instagram' AND status = 'verified'
      AND handle = public.social_handle_key(p_handle)
  );
$$;

-- ── 9. The public profile (last defined in 214) ─────────────────────────────
CREATE OR REPLACE FUNCTION public.get_public_influencer(p_slug text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID;
  v_name TEXT;
  v_location TEXT;
  v_verified BOOLEAN;
  v_ownership_verified BOOLEAN;
  v_creating_since SMALLINT;
  v_ip public.influencer_profiles%ROWTYPE;
  v_proven TEXT[];
  v_counts JSONB;
  needle TEXT;
  v_slug TEXT;
BEGIN
  needle := lower(trim(coalesce(p_slug, '')));
  IF needle = '' THEN
    RETURN NULL;
  END IF;

  -- Primary: dedicated username
  SELECT p.id, p.name, p.location, p.verified_badge, p.creating_since
  INTO v_user_id, v_name, v_location, v_verified, v_creating_since
  FROM public.profiles p
  INNER JOIN public.influencer_profiles ip ON ip.user_id = p.id
  WHERE p.role = 'influencer'
    AND ip.username IS NOT NULL
    AND ip.username <> ''
    AND lower(ip.username) = needle
  LIMIT 1;

  -- Legacy: custom profile_slug (hyphen slugs)
  IF v_user_id IS NULL THEN
    v_slug := regexp_replace(needle, '[^a-z0-9]+', '-', 'g');
    IF v_slug <> '' THEN
      SELECT p.id, p.name, p.location, p.verified_badge, p.creating_since
      INTO v_user_id, v_name, v_location, v_verified, v_creating_since
      FROM public.influencer_profiles ip
      INNER JOIN public.profiles p ON p.id = ip.user_id
      WHERE p.role = 'influencer'
        AND ip.profile_slug IS NOT NULL
        AND ip.profile_slug <> ''
        AND btrim(regexp_replace(lower(btrim(coalesce(ip.profile_slug, ''))), '[^a-z0-9]+', '-', 'g'), '-') = v_slug
      LIMIT 1;
    END IF;
  END IF;

  IF v_user_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_ip FROM public.influencer_profiles WHERE user_id = v_user_id;

  -- Which of this creator's networks they have proven, and what we measured on
  -- those same accounts. Everything unproven is left out of the answer.
  SELECT coalesce(array_agg(c.platform), '{}') INTO v_proven
  FROM public.social_account_claims c
  WHERE c.user_id = v_user_id AND c.status = 'verified'
    AND c.handle = CASE c.platform
      WHEN 'instagram' THEN public.social_handle_key(v_ip.instagram_handle)
      WHEN 'youtube'   THEN public.social_handle_key(v_ip.youtube_handle)
      WHEN 'facebook'  THEN public.social_handle_key(v_ip.facebook_handle)
      WHEN 'twitter'   THEN public.social_handle_key(v_ip.twitter_handle)
      WHEN 'linkedin'  THEN public.social_handle_key(v_ip.linkedin_handle)
    END;
  v_ownership_verified := 'instagram' = ANY (v_proven);

  SELECT coalesce(jsonb_object_agg(s.platform, s.follower_count), '{}'::jsonb) INTO v_counts
  FROM public.social_snapshots s
  WHERE s.user_id = v_user_id AND s.platform = ANY (v_proven)
    AND public.social_account_proven(s.user_id, s.platform, s.handle);

  RETURN jsonb_build_object(
    'userId', v_user_id,
    'name', v_name,
    'location', v_location,
    'city', v_ip.city,
    'state', v_ip.state,
    'username', v_ip.username,
    'profileSlug', coalesce(v_ip.username, v_slug),
    'headline', v_ip.headline,
    'bio', v_ip.bio,
    'niche', coalesce(v_ip.niche, '[]'::jsonb),
    'avatarUrl', v_ip.avatar_url,
    'coverImageUrl', v_ip.cover_image_url,
    'availabilityStatus', v_ip.availability_status,
    'audienceDemographics', coalesce(v_ip.audience_demographics, '{}'::jsonb),
    'pastCollaborations', coalesce(v_ip.past_collaborations, '[]'::jsonb),
    'isVerified', coalesce(v_verified, false),
    'ownershipVerified', coalesce(v_ownership_verified, false),
    'creatingSince', v_creating_since,
    -- 1, 5 or 10 (top percent by Instagram followers), else null.
    'followerRank', public.get_creator_rank(v_user_id),
    'instagramHandle', CASE WHEN 'instagram' = ANY (v_proven) THEN v_ip.instagram_handle END,
    'youtubeHandle', CASE WHEN 'youtube' = ANY (v_proven) THEN v_ip.youtube_handle END,
    'twitterHandle', CASE WHEN 'twitter' = ANY (v_proven) THEN v_ip.twitter_handle END,
    'facebookHandle', CASE WHEN 'facebook' = ANY (v_proven) THEN v_ip.facebook_handle END,
    'linkedinHandle', CASE WHEN 'linkedin' = ANY (v_proven) THEN v_ip.linkedin_handle END,
    'tiktokHandle', NULL,
    'instagramFollowers', coalesce((v_counts->>'instagram')::bigint, 0),
    'youtubeSubscribers', coalesce((v_counts->>'youtube')::bigint, 0),
    'tiktokFollowers', 0,
    'facebookFollowers', coalesce((v_counts->>'facebook')::bigint, 0),
    'engagementRate', CASE WHEN 'instagram' = ANY (v_proven) THEN v_ip.engagement_rate END,
    'mediaKitUrl', v_ip.media_kit_url,
    'portfolio', coalesce(v_ip.portfolio, '[]'::jsonb),
    'pricingMin', v_ip.pricing_min,
    'pricingMax', v_ip.pricing_max,
    'collabTypes', coalesce(v_ip.collab_types, '[]'::jsonb),
    'priceRange', v_ip.price_range,
    'languages', coalesce(v_ip.languages, '[]'::jsonb)
  );
END;
$function$;

-- ── 10. Creator lookup (last defined in 145) ────────────────────────────
CREATE OR REPLACE FUNCTION public.search_influencers(p_q text DEFAULT NULL::text, p_niche text DEFAULT NULL::text, p_location text DEFAULT NULL::text, p_cursor uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 24, p_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_limit INT := least(greatest(coalesce(p_limit, 24), 1), 48);
  v_q TEXT := nullif(trim(coalesce(p_q, '')), '');
  v_loc TEXT := nullif(trim(coalesce(p_location, '')), '');
  v_rows jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT coalesce(jsonb_agg(row_data), '[]'::jsonb) INTO v_rows
  FROM (
    SELECT jsonb_build_object(
      'user_id', ip.user_id,
      'username', ip.username,
      'bio', ip.bio,
      'headline', ip.headline,
      'niche', coalesce(ip.niche, '[]'::jsonb),
      'instagram_handle', CASE WHEN public.social_account_proven(ip.user_id, 'instagram', ip.instagram_handle) THEN ip.instagram_handle END,
      'youtube_handle', CASE WHEN public.social_account_proven(ip.user_id, 'youtube', ip.youtube_handle) THEN ip.youtube_handle END,
      'availability_status', ip.availability_status,
      'verified_badge', coalesce(p.verified_badge, false),
      'profile', jsonb_build_object('id', p.id, 'name', p.name, 'location', p.location)
    ) AS row_data
    FROM public.influencer_profiles ip
    JOIN public.profiles p ON p.id = ip.user_id
    WHERE p.role = 'influencer'
      AND ip.user_id <> auth.uid()
      AND (p_id IS NULL OR ip.user_id = p_id)
      AND (p_cursor IS NULL OR ip.user_id > p_cursor)
      AND (v_q IS NULL
        OR p.name ILIKE '%' || v_q || '%'
        OR ip.username ILIKE '%' || v_q || '%'
        OR ip.headline ILIKE '%' || v_q || '%'
        OR ip.bio ILIKE '%' || v_q || '%'
        OR (ip.instagram_handle ILIKE '%' || v_q || '%'
            AND public.social_account_proven(ip.user_id, 'instagram', ip.instagram_handle))
        -- New: the typed query matches a niche tag too.
        OR EXISTS (
             SELECT 1
             FROM jsonb_array_elements_text(coalesce(ip.niche, '[]'::jsonb)) AS n(tag)
             WHERE n.tag ILIKE '%' || v_q || '%'
           ))
      AND (p_niche IS NULL OR ip.niche ? p_niche)
      AND (v_loc IS NULL
        OR p.location ILIKE '%' || v_loc || '%'
        OR ip.city ILIKE '%' || v_loc || '%'
        OR ip.state ILIKE '%' || v_loc || '%')
    ORDER BY ip.user_id
    LIMIT v_limit
  ) sub;

  RETURN v_rows;
END;
$function$;
