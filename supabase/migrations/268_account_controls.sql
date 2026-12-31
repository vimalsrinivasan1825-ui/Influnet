-- Migration 268: what an admin can do to an account.
--
-- Suspend and lift, take Verified away (and give it back), and sign a person out
-- of every device. The rules live here, not only in the API: everyone holds the
-- public key and their own login, so PostgREST can be called directly (the same
-- reason as 164).
--
-- A suspension ends by itself on its end date, because every check compares the
-- date. Nothing has to run.

-- ── 1. Suspensions ──────────────────────────────────────────────────────────
-- The email, phone and Instagram name are kept so the same person cannot sign up
-- again while suspended, also after deleting the account.
CREATE TABLE IF NOT EXISTS public.account_suspensions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reason      TEXT NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 3 AND 500),
  email       TEXT,
  phone       TEXT,
  instagram   TEXT,
  created_by  UUID,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at     TIMESTAMPTZ,
  lifted_at   TIMESTAMPTZ,
  lifted_by   UUID,
  lift_reason TEXT CHECK (lift_reason IS NULL OR char_length(lift_reason) <= 500)
);
CREATE INDEX IF NOT EXISTS account_suspensions_open_idx
  ON public.account_suspensions (user_id) WHERE lifted_at IS NULL;
ALTER TABLE public.account_suspensions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_suspensions FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.account_suspensions TO service_role;

CREATE OR REPLACE FUNCTION public.account_suspended(p_user UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.account_suspensions s
     WHERE s.user_id = p_user AND s.lifted_at IS NULL AND (s.ends_at IS NULL OR s.ends_at > now())
  );
$$;
-- The read policies below run it as the caller.
REVOKE ALL ON FUNCTION public.account_suspended(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.account_suspended(UUID) TO anon, authenticated, service_role;

-- ── 2. A suspended login cannot change anything ─────────────────────────────
-- One check per statement. The server's own key has no auth.uid() and passes.
CREATE OR REPLACE FUNCTION public.refuse_suspended()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND public.account_suspended(auth.uid()) THEN
    RAISE EXCEPTION 'account_suspended' USING ERRCODE = '42501';
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.refuse_suspended() FROM PUBLIC, anon, authenticated;

-- Puts the check on every table that lacks it. Run again at each suspension, so
-- a table added later is covered without anyone remembering to.
CREATE OR REPLACE FUNCTION public.attach_suspension_guard()
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  t RECORD;
  n INTEGER := 0;
BEGIN
  FOR t IN
    SELECT c.oid, c.relname FROM pg_class c
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relispartition
       AND c.relname <> 'account_suspensions'
       AND NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = c.oid AND g.tgname = 'refuse_suspended')
  LOOP
    EXECUTE format('CREATE TRIGGER refuse_suspended BEFORE INSERT OR UPDATE OR DELETE ON public.%I '
                   'FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_suspended()', t.relname);
    n := n + 1;
  END LOOP;
  RETURN n;
END;
$$;
REVOKE ALL ON FUNCTION public.attach_suspension_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.attach_suspension_guard() TO service_role;
SELECT public.attach_suspension_guard();

-- Files: uploads, replacements and deletes.
DROP POLICY IF EXISTS suspended_cannot_upload ON storage.objects;
CREATE POLICY suspended_cannot_upload ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (NOT public.account_suspended(auth.uid()));
DROP POLICY IF EXISTS suspended_cannot_replace ON storage.objects;
CREATE POLICY suspended_cannot_replace ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (NOT public.account_suspended(auth.uid()));
DROP POLICY IF EXISTS suspended_cannot_remove ON storage.objects;
CREATE POLICY suspended_cannot_remove ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
  USING (NOT public.account_suspended(auth.uid()));

-- ── 3. Nobody new reaches a suspended account ───────────────────────────────
CREATE OR REPLACE FUNCTION public.refuse_to_suspended()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_TABLE_NAME = 'collab_requests' THEN
    IF public.account_suspended(NEW.to_user_id) THEN
      RAISE EXCEPTION 'recipient_unavailable' USING ERRCODE = '42501';
    END IF;
  ELSIF public.account_suspended((SELECT business_user_id FROM public.campaigns WHERE id = NEW.campaign_id)) THEN
    RAISE EXCEPTION 'recipient_unavailable' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.refuse_to_suspended() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS refuse_to_suspended ON public.collab_requests;
CREATE TRIGGER refuse_to_suspended BEFORE INSERT ON public.collab_requests
  FOR EACH ROW EXECUTE FUNCTION public.refuse_to_suspended();
DROP TRIGGER IF EXISTS refuse_to_suspended ON public.campaign_applications;
CREATE TRIGGER refuse_to_suspended BEFORE INSERT ON public.campaign_applications
  FOR EACH ROW EXECUTE FUNCTION public.refuse_to_suspended();

DROP POLICY IF EXISTS campaigns_hide_suspended ON public.campaigns;
CREATE POLICY campaigns_hide_suspended ON public.campaigns AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (business_user_id = auth.uid() OR NOT public.account_suspended(business_user_id));

-- ── 4. The same person cannot sign up again while suspended ─────────────────
CREATE OR REPLACE FUNCTION public.refuse_suspended_identity()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_hit BOOLEAN;
BEGIN
  IF TG_TABLE_NAME = 'profiles' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.account_suspensions s
       WHERE s.lifted_at IS NULL AND (s.ends_at IS NULL OR s.ends_at > now()) AND s.user_id IS DISTINCT FROM NEW.id
         AND (s.email = lower(btrim(NEW.email)) OR s.phone = btrim(NEW.phone))
    ) INTO v_hit;
  ELSE
    IF TG_OP = 'UPDATE' AND NEW.instagram_handle IS NOT DISTINCT FROM OLD.instagram_handle THEN RETURN NEW; END IF;
    SELECT EXISTS (
      SELECT 1 FROM public.account_suspensions s
       WHERE s.lifted_at IS NULL AND (s.ends_at IS NULL OR s.ends_at > now()) AND s.user_id IS DISTINCT FROM NEW.user_id
         AND s.instagram = public.social_handle_key(NEW.instagram_handle)
    ) INTO v_hit;
  END IF;
  IF v_hit THEN RAISE EXCEPTION 'identity_suspended' USING ERRCODE = '42501'; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.refuse_suspended_identity() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS refuse_suspended_identity ON public.profiles;
CREATE TRIGGER refuse_suspended_identity BEFORE INSERT OR UPDATE OF phone ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.refuse_suspended_identity();
DROP TRIGGER IF EXISTS refuse_suspended_identity ON public.influencer_profiles;
CREATE TRIGGER refuse_suspended_identity BEFORE INSERT OR UPDATE OF instagram_handle ON public.influencer_profiles
  FOR EACH ROW EXECUTE FUNCTION public.refuse_suspended_identity();

-- ── 5. Sign out, suspend, lift ──────────────────────────────────────────────
-- Every login of one account, and the push messages to those phones.
CREATE OR REPLACE FUNCTION public.admin_sign_out_user(p_user UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  n INTEGER;
BEGIN
  UPDATE public.account_sessions SET ended_at = now(), end_reason = 'signed_out'
   WHERE user_id = p_user AND ended_at IS NULL;
  UPDATE public.push_devices SET disabled_at = now(), disabled_reason = 'signed_out'
   WHERE user_id = p_user AND disabled_at IS NULL;
  DELETE FROM auth.sessions WHERE user_id = p_user;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_sign_out_user(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_sign_out_user(UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_suspend_account(p_user UUID, p_reason TEXT, p_ends_at TIMESTAMPTZ, p_by UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_role  TEXT;
  v_super BOOLEAN;
  v_email TEXT;
  v_phone TEXT;
  v_id    UUID;
BEGIN
  SELECT role::TEXT, is_super_admin, lower(btrim(email)), btrim(phone)
    INTO v_role, v_super, v_email, v_phone
    FROM public.profiles WHERE id = p_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'user_not_found'; END IF;
  -- Team accounts are handled on the Team page, and nobody suspends themselves.
  IF v_role = 'admin' OR coalesce(v_super, FALSE) OR p_user = p_by THEN RAISE EXCEPTION 'protected_account'; END IF;
  IF p_ends_at IS NOT NULL AND p_ends_at <= now() THEN RAISE EXCEPTION 'bad_end_date'; END IF;
  IF public.account_suspended(p_user) THEN RAISE EXCEPTION 'already_suspended'; END IF;

  PERFORM public.attach_suspension_guard();
  INSERT INTO public.account_suspensions (user_id, reason, email, phone, instagram, created_by, ends_at)
  VALUES (
    p_user, btrim(p_reason), nullif(v_email, ''), nullif(v_phone, ''),
    (SELECT nullif(public.social_handle_key(instagram_handle), '') FROM public.influencer_profiles WHERE user_id = p_user),
    p_by, p_ends_at
  ) RETURNING id INTO v_id;
  PERFORM public.admin_sign_out_user(p_user);
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_suspend_account(UUID, TEXT, TIMESTAMPTZ, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_suspend_account(UUID, TEXT, TIMESTAMPTZ, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_lift_suspension(p_user UUID, p_reason TEXT, p_by UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  n INTEGER;
BEGIN
  UPDATE public.account_suspensions SET lifted_at = now(), lifted_by = p_by, lift_reason = left(btrim(p_reason), 500)
   WHERE user_id = p_user AND lifted_at IS NULL AND (ends_at IS NULL OR ends_at > now());
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n = 0 THEN RAISE EXCEPTION 'not_suspended'; END IF;
  RETURN n;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_lift_suspension(UUID, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_lift_suspension(UUID, TEXT, UUID) TO service_role;

-- ── 6. Verified, taken away by a person ─────────────────────────────────────
-- While a row is here, no automatic check, no approval and no Instagram-link
-- restore (258) can put the badge back. This is not the 258 pause: that one
-- lifts itself when the link returns; this one only an admin lifts.
CREATE TABLE IF NOT EXISTS public.verified_holds (
  user_id    UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  reason     TEXT NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 3 AND 500),
  removed_by UUID,
  removed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  had_badge  BOOLEAN NOT NULL DEFAULT FALSE,
  had_tick   BOOLEAN NOT NULL DEFAULT FALSE
);
ALTER TABLE public.verified_holds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.verified_holds FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.verified_holds TO service_role;
SELECT public.attach_suspension_guard();

CREATE OR REPLACE FUNCTION public.keep_verified_off()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_TABLE_NAME = 'profiles' THEN
    IF (NEW.verification_status = 'verified' OR NEW.verified_badge)
       AND EXISTS (SELECT 1 FROM public.verified_holds WHERE user_id = NEW.id) THEN
      NEW.verification_status := 'unverified';
      NEW.verified_badge := FALSE;
      NEW.verified_at := NULL;
    END IF;
  ELSIF NEW.is_verified AND EXISTS (SELECT 1 FROM public.verified_holds WHERE user_id = NEW.user_id) THEN
    NEW.is_verified := FALSE;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.keep_verified_off() FROM PUBLIC, anon, authenticated;
-- Triggers run by name: this one must come after profiles_sync_verified_badge.
DROP TRIGGER IF EXISTS zz_keep_verified_off ON public.profiles;
CREATE TRIGGER zz_keep_verified_off BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.keep_verified_off();
DROP TRIGGER IF EXISTS zz_keep_verified_off ON public.influencer_profiles;
CREATE TRIGGER zz_keep_verified_off BEFORE INSERT OR UPDATE ON public.influencer_profiles
  FOR EACH ROW EXECUTE FUNCTION public.keep_verified_off();

CREATE OR REPLACE FUNCTION public.admin_remove_verified(p_user UUID, p_reason TEXT, p_by UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_status TEXT;
  v_tick   BOOLEAN;
BEGIN
  SELECT verification_status INTO v_status FROM public.profiles WHERE id = p_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'user_not_found'; END IF;
  SELECT is_verified INTO v_tick FROM public.influencer_profiles WHERE user_id = p_user;
  IF v_status <> 'verified' AND NOT coalesce(v_tick, FALSE) THEN RAISE EXCEPTION 'not_verified'; END IF;

  INSERT INTO public.verified_holds (user_id, reason, removed_by, had_badge, had_tick)
  VALUES (p_user, btrim(p_reason), p_by, v_status = 'verified', coalesce(v_tick, FALSE))
  ON CONFLICT (user_id) DO NOTHING;
  UPDATE public.profiles SET verification_status = 'unverified', updated_at = now()
   WHERE id = p_user AND verification_status = 'verified';
  UPDATE public.influencer_profiles SET is_verified = FALSE WHERE user_id = p_user AND is_verified;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_remove_verified(UUID, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_remove_verified(UUID, TEXT, UUID) TO service_role;

-- Gives it back only where the proof still stands: a creator needs a verified
-- claim for the Instagram name on their profile (086), and no 258 pause.
CREATE OR REPLACE FUNCTION public.admin_restore_verified(p_user UUID)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  h       public.verified_holds%ROWTYPE;
  v_role  TEXT;
BEGIN
  SELECT * INTO h FROM public.verified_holds WHERE user_id = p_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_held'; END IF;
  SELECT role::TEXT INTO v_role FROM public.profiles WHERE id = p_user;

  IF v_role = 'influencer' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.social_account_claims c
        JOIN public.influencer_profiles ip ON ip.user_id = c.user_id
       WHERE c.user_id = p_user AND c.platform = 'instagram' AND c.status = 'verified'
         AND public.social_handle_key(c.handle) = public.social_handle_key(ip.instagram_handle)
    ) THEN RAISE EXCEPTION 'no_proof'; END IF;
    IF EXISTS (SELECT 1 FROM public.instagram_link_status WHERE user_id = p_user AND paused_at IS NOT NULL) THEN
      RAISE EXCEPTION 'link_paused';
    END IF;
  END IF;

  DELETE FROM public.verified_holds WHERE user_id = p_user;
  IF h.had_badge THEN
    UPDATE public.profiles SET verification_status = 'verified', updated_at = now()
     WHERE id = p_user AND verification_status <> 'rejected';
  END IF;
  IF h.had_tick THEN UPDATE public.influencer_profiles SET is_verified = TRUE WHERE user_id = p_user; END IF;
  RETURN CASE WHEN EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user AND verified_badge) THEN 'verified' ELSE 'released' END;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_restore_verified(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_restore_verified(UUID) TO service_role;

-- ── 7. Hidden from search and public pages ──────────────────────────────────
-- The newest versions (215, 258, 046), each with one line added.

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
      AND NOT public.account_suspended(ip.user_id)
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

  IF public.account_suspended(v_user_id) THEN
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
  -- 258: not said of someone whose link is gone. Their page and numbers stay.
  v_ownership_verified := 'instagram' = ANY (v_proven) AND NOT public.instagram_link_paused(v_user_id);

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

CREATE OR REPLACE FUNCTION public.get_public_business(p_slug TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
  v_name TEXT;
  v_location TEXT;
  
  v_company_name TEXT;
  v_industry TEXT;
  v_team_size TEXT;
  v_mission TEXT;
  v_brand_story TEXT;
  v_products TEXT;
  v_services TEXT;
  v_trusted_partner BOOLEAN;
  v_username TEXT;
BEGIN
  SELECT p.id, p.name, p.location,
         bp.company_name, bp.industry, bp.team_size, bp.mission, bp.brand_story,
         bp.products, bp.services, bp.trusted_partner, bp.username
  INTO v_user_id, v_name, v_location,
       v_company_name, v_industry, v_team_size, v_mission, v_brand_story,
       v_products, v_services, v_trusted_partner, v_username
  FROM public.profiles p
  INNER JOIN public.business_profiles bp ON bp.user_id = p.id
  WHERE p.role = 'business_owner'
    AND bp.username IS NOT NULL
    AND bp.username <> ''
    AND lower(bp.username) = lower(p_slug)
  LIMIT 1;

  IF v_user_id IS NULL OR public.account_suspended(v_user_id) THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'userId', v_user_id,
    'name', v_name,
    'location', v_location,
    'companyName', v_company_name,
    'industry', v_industry,
    'teamSize', v_team_size,
    'mission', v_mission,
    'brandStory', v_brand_story,
    'products', v_products,
    'services', v_services,
    'trustedPartner', v_trusted_partner,
    'username', v_username
  );
END;
$$;
