-- 218: one starting price per creator, plus "open to negotiation" yes or no.
--
-- The starting price is the existing pricing_min. pricing_max and price_range
-- stay for old rows and old app versions, but nothing shows them any more.
--
-- Also: up to ten extra links (shop, blog, podcast) for the public page, stored
-- as [{title, url}]. The API checks them and the page checks them again
-- (packages/core/src/profile-links.ts).
ALTER TABLE public.influencer_profiles
  ADD COLUMN IF NOT EXISTS price_negotiable BOOLEAN,
  ADD COLUMN IF NOT EXISTS profile_links JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.influencer_profiles
  DROP CONSTRAINT IF EXISTS influencer_profiles_profile_links_check;
ALTER TABLE public.influencer_profiles
  ADD CONSTRAINT influencer_profiles_profile_links_check
  CHECK (CASE WHEN jsonb_typeof(profile_links) = 'array' THEN jsonb_array_length(profile_links) <= 10 ELSE FALSE END);

COMMENT ON COLUMN public.influencer_profiles.price_negotiable IS
  'Creator''s answer to "open to negotiation?". NULL = never asked.';

-- The column-level UPDATE allow-list (083) does not cover new columns.
GRANT UPDATE (price_negotiable, profile_links) ON public.influencer_profiles TO authenticated;

-- ── The public profile (last defined in 215) ─────────────────────────────────
-- Only change: priceNegotiable and links.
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
    'priceNegotiable', v_ip.price_negotiable,
    'links', v_ip.profile_links,
    'collabTypes', coalesce(v_ip.collab_types, '[]'::jsonb),
    'priceRange', v_ip.price_range,
    'languages', coalesce(v_ip.languages, '[]'::jsonb)
  );
END;
$function$;
