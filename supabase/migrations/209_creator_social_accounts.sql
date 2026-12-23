-- 209: every social network a creator uses, each with its audience count.
--
-- Until now Settings could edit Instagram and YouTube only, and a LinkedIn or
-- Snapchat handle had nowhere to show a number.
--
-- Two kinds of count, never mixed up:
--   platform  we read it from the network (instagram, youtube, facebook,
--             twitter). Lives where it always has: influencer_profiles.*_followers.
--   self      the creator typed it, because the network has no public number we
--             can read. Lives in creator_social_counts and is always labelled.
--
-- A self-reported count is stored WITH the handle it was given for and is
-- ignored once the handle changes, so swapping accounts cannot carry a number
-- across. Clients cannot write the table: only the API (service role) does.

ALTER TABLE public.influencer_profiles
  ADD COLUMN IF NOT EXISTS threads_handle   TEXT,
  ADD COLUMN IF NOT EXISTS pinterest_handle TEXT,
  ADD COLUMN IF NOT EXISTS telegram_handle  TEXT,
  ADD COLUMN IF NOT EXISTS twitch_handle    TEXT;

CREATE TABLE IF NOT EXISTS public.creator_social_counts (
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  platform   TEXT NOT NULL CHECK (platform IN
               ('instagram', 'youtube', 'facebook', 'twitter', 'linkedin', 'tiktok',
                'snapchat', 'threads', 'pinterest', 'telegram', 'twitch')),
  handle     TEXT NOT NULL CHECK (char_length(handle) BETWEEN 1 AND 200),
  followers  BIGINT NOT NULL CHECK (followers BETWEEN 0 AND 2000000000),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, platform)
);
ALTER TABLE public.creator_social_counts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.creator_social_counts FROM anon, authenticated;
GRANT ALL ON public.creator_social_counts TO service_role;

-- Connected networks with the best count we have, biggest first. Public on
-- purpose: it returns only what the creator's public page already shows.
CREATE OR REPLACE FUNCTION public.get_creator_socials(p_user_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH h AS (
    SELECT v.platform, btrim(v.handle) AS handle, nullif(v.measured, 0)::BIGINT AS measured, v.ord
    FROM public.influencer_profiles ip
    CROSS JOIN LATERAL (VALUES
      (1,  'instagram', ip.instagram_handle, ip.instagram_followers),
      (2,  'youtube',   ip.youtube_handle,   ip.youtube_subscribers),
      (3,  'facebook',  ip.facebook_handle,  ip.facebook_followers),
      (4,  'twitter',   ip.twitter_handle,   ip.twitter_followers),
      (5,  'linkedin',  ip.linkedin_handle,  NULL::INTEGER),
      (6,  'tiktok',    ip.tiktok_handle,    NULL),
      (7,  'snapchat',  ip.snapchat_handle,  NULL),
      (8,  'threads',   ip.threads_handle,   NULL),
      (9,  'pinterest', ip.pinterest_handle, NULL),
      (10, 'telegram',  ip.telegram_handle,  NULL),
      (11, 'twitch',    ip.twitch_handle,    NULL)
    ) AS v(ord, platform, handle, measured)
    WHERE ip.user_id = p_user_id AND nullif(btrim(v.handle), '') IS NOT NULL
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'platform',   h.platform,
           'handle',     h.handle,
           'followers',  coalesce(h.measured, c.followers),
           'source',     CASE WHEN h.measured IS NOT NULL THEN 'platform'
                              WHEN c.followers IS NOT NULL THEN 'self' END,
           'updated_at', CASE WHEN h.measured IS NOT NULL THEN s.fetched_at ELSE c.updated_at END
         ) ORDER BY coalesce(h.measured, c.followers) DESC NULLS LAST, h.ord), '[]'::jsonb)
  FROM h
  LEFT JOIN public.creator_social_counts c
    ON c.user_id = p_user_id AND c.platform = h.platform AND lower(c.handle) = lower(h.handle)
  LEFT JOIN public.social_snapshots s
    ON s.user_id = p_user_id AND s.platform = h.platform;
$$;
REVOKE ALL ON FUNCTION public.get_creator_socials(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_creator_socials(UUID) TO anon, authenticated, service_role;
