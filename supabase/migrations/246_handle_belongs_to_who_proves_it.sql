-- 246: an Instagram name belongs to whoever proves it.
--
-- Anyone may type any name while joining; typing it takes nothing (215 already made
-- check_instagram_available look at proven accounts only). What was missing is the
-- other end: when the real owner verifies, everyone else who typed that name lets go
-- of it. They keep their account, but it is locked until they verify one of their own.
--
-- Brands are left alone: a brand and its founder's creator account may share a name.

ALTER TABLE public.creator_setup
  -- The name somebody else proved was theirs. Stays until this creator verifies.
  ADD COLUMN IF NOT EXISTS lost_handle TEXT,
  ADD COLUMN IF NOT EXISTS lost_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS lost_told_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS creator_setup_lost_idx ON public.creator_setup (lost_at) WHERE lost_handle IS NOT NULL AND lost_told_at IS NULL;
CREATE INDEX IF NOT EXISTS influencer_profiles_instagram_key_idx ON public.influencer_profiles (public.social_handle_key(instagram_handle));

CREATE OR REPLACE FUNCTION public.instagram_locked(p_user UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.creator_setup WHERE user_id = p_user AND (short OR lost_handle IS NOT NULL))
     AND NOT public.has_verified_instagram_ownership(p_user);
$$;

-- A trigger, not a step in a route: there are two ways to verify, and both end here.
CREATE OR REPLACE FUNCTION public.release_proven_instagram()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_loser UUID;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.influencer_profiles WHERE user_id = NEW.user_id) THEN RETURN NULL; END IF;
  FOR v_loser IN
    SELECT ip.user_id FROM public.influencer_profiles ip
    WHERE public.social_handle_key(ip.instagram_handle) = NEW.handle AND ip.user_id <> NEW.user_id
    ORDER BY ip.user_id
  LOOP
    PERFORM public.creator_setup_begin(v_loser, FALSE);
    UPDATE public.creator_setup SET lost_handle = NEW.handle, lost_at = now(), lost_told_at = NULL WHERE user_id = v_loser;
    -- What we read from that account goes with it: its numbers, posts and picture.
    DELETE FROM public.social_snapshots WHERE user_id = v_loser AND platform = 'instagram' AND public.social_handle_key(handle) = NEW.handle;
    DELETE FROM public.creator_social_counts WHERE user_id = v_loser AND platform = 'instagram';
    UPDATE public.influencer_profiles SET instagram_handle = NULL, instagram_followers = 0,
      avatar_url = CASE WHEN avatar_url LIKE '%/ig/' || v_loser || '/profile.jpg%' THEN NULL ELSE avatar_url END
      WHERE user_id = v_loser;
  END LOOP;
  UPDATE public.social_account_claims SET status = 'revoked', updated_at = now()
    WHERE platform = 'instagram' AND handle = NEW.handle AND user_id <> NEW.user_id AND status = 'pending';
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS social_claims_release_ins ON public.social_account_claims;
CREATE TRIGGER social_claims_release_ins AFTER INSERT ON public.social_account_claims
  FOR EACH ROW WHEN (NEW.platform = 'instagram' AND NEW.status = 'verified') EXECUTE FUNCTION public.release_proven_instagram();
DROP TRIGGER IF EXISTS social_claims_release_upd ON public.social_account_claims;
CREATE TRIGGER social_claims_release_upd AFTER UPDATE OF status ON public.social_account_claims
  FOR EACH ROW WHEN (NEW.platform = 'instagram' AND NEW.status = 'verified' AND OLD.status IS DISTINCT FROM 'verified')
  EXECUTE FUNCTION public.release_proven_instagram();

-- Whom to tell, each once. Marked in the same statement, so two callers never both tell.
CREATE OR REPLACE FUNCTION public.take_lost_instagram(p_handle TEXT)
RETURNS TABLE (user_id UUID, handle TEXT) LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.creator_setup c SET lost_told_at = now()
  WHERE c.lost_handle = public.social_handle_key(p_handle) AND c.lost_told_at IS NULL
  RETURNING c.user_id, c.lost_handle;
$$;

-- As in 245, plus `lost_handle` (only while it still matters).
CREATE OR REPLACE FUNCTION public.creator_setup_state(p_user UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'short', coalesce(c.short, FALSE),
    'locked', public.instagram_locked(p_user),
    'verified', public.has_verified_instagram_ownership(p_user),
    'handle', ip.instagram_handle,
    'lost_handle', CASE WHEN public.instagram_locked(p_user) THEN c.lost_handle END,
    'verify_stars', CASE WHEN public.level_up_enabled() AND NOT EXISTS (
        SELECT 1 FROM public.creator_stars s WHERE s.user_id = p_user AND s.dedupe_key = 'verify:instagram') THEN 10 ELSE 0 END,
    'items', (SELECT jsonb_agg(jsonb_build_object('key', i.key, 'done', i.done, 'stars',
        CASE WHEN public.level_up_enabled() AND NOT i.key = ANY (coalesce(c.had, '{}'))
              AND NOT EXISTS (SELECT 1 FROM public.creator_stars s WHERE s.user_id = p_user AND s.dedupe_key = 'setup:' || i.key)
             THEN i.stars ELSE 0 END) ORDER BY i.stars DESC, i.key)
      FROM public.creator_setup_items(p_user) i))
  FROM public.influencer_profiles ip
  LEFT JOIN public.creator_setup c ON c.user_id = ip.user_id
  WHERE ip.user_id = p_user;
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY['instagram_locked(UUID)', 'release_proven_instagram()', 'take_lost_instagram(TEXT)', 'creator_setup_state(UUID)']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END;
$$;
