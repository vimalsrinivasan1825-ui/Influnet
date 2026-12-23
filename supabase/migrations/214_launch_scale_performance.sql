-- 214: launch-scale performance.
--
-- Every change here was measured on a local copy of this schema seeded with
-- 50k users / 2M notifications (docs/operations/SCALING_PLAN_2026-12-23.md).
-- Nothing changes WHO can see a row: same rules, evaluated fewer times.

-- ── 1. Missing indexes ──────────────────────────────────────────────────────
-- notifications only had a partial index on UNREAD rows, so opening the full
-- list read the whole table.
CREATE INDEX IF NOT EXISTS notifications_user_created_idx
  ON public.notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS campaigns_business_created_idx
  ON public.campaigns (business_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS campaign_applications_creator_created_idx
  ON public.campaign_applications (creator_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS user_blocks_blocked_idx
  ON public.user_blocks (blocked_id);
-- Foreign keys checked on every parent delete (account and project deletion).
CREATE INDEX IF NOT EXISTS messages_sender_idx
  ON public.messages (sender_user_id);
CREATE INDEX IF NOT EXISTS project_documents_project_idx
  ON public.project_documents (project_id);
CREATE INDEX IF NOT EXISTS project_proposals_project_idx
  ON public.project_proposals (project_id) WHERE project_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS broadcast_deliveries_broadcast_idx
  ON public.broadcast_deliveries (broadcast_id);
CREATE INDEX IF NOT EXISTS conversation_pins_conversation_idx
  ON public.conversation_pins (conversation_id);

-- Exact duplicate of the unique index on the same column.
DROP INDEX IF EXISTS public.project_payments_order_idx;

-- ── 2. Unknown usernames looped over every creator ──────────────────────────
-- get_public_influencer fell back to a row-by-row loop over ALL creators when
-- the username did not match: 467 ms at 40k creators, reachable signed out by
-- any typo or bot. Same normalisation, now an indexed lookup.
CREATE INDEX IF NOT EXISTS influencer_profiles_legacy_slug_idx
  ON public.influencer_profiles (
    (btrim(regexp_replace(lower(btrim(coalesce(profile_slug, ''))), '[^a-z0-9]+', '-', 'g'), '-'))
  )
  WHERE profile_slug IS NOT NULL AND profile_slug <> '';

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
  SELECT EXISTS (
    SELECT 1 FROM public.social_account_claims c
    WHERE c.user_id = v_user_id
      AND c.platform = 'instagram'
      AND c.status = 'verified'
      AND c.handle = lower(trim(coalesce(v_ip.instagram_handle, '')))
  ) INTO v_ownership_verified;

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
    'instagramHandle', v_ip.instagram_handle,
    'youtubeHandle', v_ip.youtube_handle,
    'twitterHandle', v_ip.twitter_handle,
    'facebookHandle', v_ip.facebook_handle,
    'linkedinHandle', v_ip.linkedin_handle,
    'tiktokHandle', v_ip.tiktok_handle,
    'instagramFollowers', coalesce(v_ip.instagram_followers, 0),
    'youtubeSubscribers', coalesce(v_ip.youtube_subscribers, 0),
    'tiktokFollowers', coalesce(v_ip.tiktok_followers, 0),
    'facebookFollowers', coalesce(v_ip.facebook_followers, 0),
    'engagementRate', v_ip.engagement_rate,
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

-- ── 3. The campaign board looked up two profiles per campaign ───────────────
-- hidden_test_account(owner) ran for every live campaign. The list of test
-- accounts is short, so read it once per query. Kept in a schema PostgREST does
-- not expose: the ids of test accounts are not for clients to list.
CREATE SCHEMA IF NOT EXISTS app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC;
GRANT USAGE ON SCHEMA app_private TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.hidden_test_account_ids()
RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  -- A test account sees everyone, so nothing is hidden from it.
  SELECT CASE
    WHEN auth.uid() IS NOT NULL AND public.is_test_account(auth.uid()) THEN '{}'::uuid[]
    ELSE coalesce((SELECT array_agg(id) FROM public.profiles WHERE is_test_user), '{}'::uuid[])
  END;
$$;
REVOKE ALL ON FUNCTION app_private.hidden_test_account_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.hidden_test_account_ids() TO anon, authenticated, service_role;

ALTER POLICY campaigns_hide_test_accounts ON public.campaigns
  USING (NOT (business_user_id = ANY ((SELECT app_private.hidden_test_account_ids())::uuid[])));

-- ── 4. Row-level policies: ask "who is calling?" once, not once per row ─────
-- auth.uid() and is_admin() take no arguments and cannot change mid-query.
-- Wrapped in a scalar subquery Postgres runs them once and reuses the answer.
DO $$
DECLARE
  r RECORD;
  v_qual TEXT;
  v_check TEXT;
  v_sql TEXT;
BEGIN
  -- Empty search_path makes Postgres print every name schema-qualified.
  PERFORM set_config('search_path', '', true);
  FOR r IN
    SELECT p.schemaname, p.tablename, p.policyname, p.qual, p.with_check
    FROM pg_catalog.pg_policies p
    WHERE p.schemaname = 'public'
      AND (coalesce(p.qual, '') || coalesce(p.with_check, '')) ~ '(auth\.uid|public\.is_admin)\(\)'
      AND (coalesce(p.qual, '') || coalesce(p.with_check, '')) !~* 'select (auth\.uid|public\.is_admin)\(\)'
  LOOP
    v_qual  := regexp_replace(r.qual, '(auth\.uid|public\.is_admin)\(\)', '(SELECT \1())', 'g');
    v_check := regexp_replace(r.with_check, '(auth\.uid|public\.is_admin)\(\)', '(SELECT \1())', 'g');
    v_sql := format('ALTER POLICY %I ON %I.%I', r.policyname, r.schemaname, r.tablename);
    IF v_qual IS NOT NULL THEN v_sql := v_sql || format(' USING (%s)', v_qual); END IF;
    IF v_check IS NOT NULL THEN v_sql := v_sql || format(' WITH CHECK (%s)', v_check); END IF;
    EXECUTE v_sql;
  END LOOP;
END $$;

-- ── 5. Badge counts in one call ─────────────────────────────────────────────
-- Polled by every open app each minute; was three or four queries.
CREATE OR REPLACE FUNCTION public.get_notification_counts(p_counted_elsewhere text[] DEFAULT '{}')
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'unread', count(*),
    'updates', count(*) FILTER (WHERE NOT (n.type = ANY (p_counted_elsewhere))),
    'messages', count(*) FILTER (WHERE n.type = 'message'),
    'requests_received', (SELECT count(*) FROM public.collab_requests c
                          WHERE c.to_user_id = (SELECT auth.uid()) AND c.status = 'pending'),
    'requests_sent', (SELECT count(*) FROM public.collab_requests c
                      WHERE c.from_user_id = (SELECT auth.uid()) AND c.status = 'pending')
  )
  FROM public.notifications n
  WHERE n.user_id = (SELECT auth.uid()) AND n.read_at IS NULL;
$$;
REVOKE ALL ON FUNCTION public.get_notification_counts(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_notification_counts(text[]) TO authenticated;

-- ── 6. Home's figures, counted in the database ──────────────────────────────
-- Home downloaded one row per profile view to count them, and PostgREST stops
-- at 1000 rows: a popular creator's views would have frozen there. Days are IST,
-- like every other report.
CREATE OR REPLACE FUNCTION public.get_home_rollup()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = public
AS $$
  WITH me AS (SELECT auth.uid() AS id),
  days AS (
    SELECT generate_series(0, 29) AS i,
           (now() AT TIME ZONE 'Asia/Kolkata')::date - 29 AS first_day
  ),
  views AS (
    SELECT v.viewed_at FROM public.profile_views v
    WHERE v.influencer_user_id = (SELECT id FROM me) AND v.viewed_at >= now() - interval '60 days'
    UNION ALL
    SELECT b.viewed_at FROM public.business_profile_views b
    WHERE b.business_user_id = (SELECT id FROM me) AND b.viewed_at >= now() - interval '60 days'
  ),
  views_by_day AS (
    SELECT (viewed_at AT TIME ZONE 'Asia/Kolkata')::date AS d, count(*) AS c FROM views GROUP BY 1
  ),
  requests AS (
    SELECT status, created_at FROM public.collab_requests WHERE to_user_id = (SELECT id FROM me)
  ),
  requests_by_day AS (
    SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date AS d, count(*) AS c FROM requests GROUP BY 1
  ),
  proposals AS (
    SELECT p.proposed_by
    FROM public.collab_requests cr
    JOIN public.project_proposals p ON p.collab_request_id = cr.id AND p.status = 'pending'
    WHERE cr.from_user_id = (SELECT id FROM me) OR cr.to_user_id = (SELECT id FROM me)
  )
  SELECT jsonb_build_object(
    'views_current', (SELECT count(*) FROM views WHERE viewed_at >= now() - interval '30 days'),
    'views_prior', (SELECT count(*) FROM views WHERE viewed_at < now() - interval '30 days'),
    'views_daily', (SELECT jsonb_agg(coalesce(v.c, 0) ORDER BY days.i)
                    FROM days LEFT JOIN views_by_day v ON v.d = days.first_day + days.i),
    'business_viewers', (SELECT count(*) FROM public.creator_profile_views WHERE creator_id = (SELECT id FROM me)),
    'requests_received', (SELECT count(*) FROM requests),
    'requests_accepted', (SELECT count(*) FROM requests WHERE status = 'accepted'),
    'requests_pending', (SELECT count(*) FROM requests WHERE status = 'pending'),
    'requests_daily', (SELECT jsonb_agg(coalesce(r.c, 0) ORDER BY days.i)
                       FROM days LEFT JOIN requests_by_day r ON r.d = days.first_day + days.i),
    'proposals_mine', (SELECT count(*) FROM proposals WHERE proposed_by = (SELECT id FROM me)),
    'proposals_theirs', (SELECT count(*) FROM proposals WHERE proposed_by <> (SELECT id FROM me))
  );
$$;
REVOKE ALL ON FUNCTION public.get_home_rollup() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_home_rollup() TO authenticated;

-- ── 7. Rate-limit statistics in batches ─────────────────────────────────────
-- record_rate_limit_hit wrote one row change per rate-limited request, so the
-- limiter itself added a database write to nearly every call. The server now
-- adds up its counts and sends them together.
CREATE OR REPLACE FUNCTION public.record_rate_limit_hits(p_rows jsonb)
RETURNS void
LANGUAGE sql
SET search_path = public
AS $$
  INSERT INTO public.rate_limit_stats (bucket, identity, window_start, request_count, limited_count, limit_value)
  SELECT r.bucket, r.identity, r.window_start, sum(r.requests)::int, sum(r.limited)::int, max(r.limit_value)
  FROM jsonb_to_recordset(p_rows)
    AS r(bucket text, identity text, window_start timestamptz, requests int, limited int, limit_value int)
  GROUP BY 1, 2, 3
  ON CONFLICT (bucket, identity, window_start) DO UPDATE
  SET request_count = public.rate_limit_stats.request_count + excluded.request_count,
      limited_count = public.rate_limit_stats.limited_count + excluded.limited_count,
      limit_value   = excluded.limit_value,
      updated_at    = now();
$$;
REVOKE ALL ON FUNCTION public.record_rate_limit_hits(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_rate_limit_hits(jsonb) TO service_role;
