-- 285: the reminder system.
--
-- Migration 224 let SQL choose each person's reminder. From here SQL only supplies the
-- facts (notify_people) and writes down what was decided (notify_claim); the choice is
-- pickNudge() in packages/core/src/nudge-pick.ts, one function the timer, the dry run
-- and the tests all share. nudge_claim() stays until every running copy of the server
-- is new, then it can go.
--
-- Nothing changes for anyone by applying this: messages that were already sent stay on,
-- the new ones start off, emails start off, and nobody is held back.

-- ── 1. Settings ──────────────────────────────────────────────────────────────
ALTER TABLE public.nudge_settings
  ADD COLUMN IF NOT EXISTS email_mode TEXT NOT NULL DEFAULT 'off' CHECK (email_mode IN ('off', 'test', 'everyone')),
  -- Of all the emails Influnet may send in a day (email_settings), how many reminders may use.
  ADD COLUMN IF NOT EXISTS email_daily SMALLINT NOT NULL DEFAULT 30 CHECK (email_daily BETWEEN 0 AND 1000),
  ADD COLUMN IF NOT EXISTS email_gap_days SMALLINT NOT NULL DEFAULT 3 CHECK (email_gap_days BETWEEN 1 AND 30),
  -- This many in every 100 people get nothing, for comparison.
  ADD COLUMN IF NOT EXISTS holdout_percent SMALLINT NOT NULL DEFAULT 0 CHECK (holdout_percent BETWEEN 0 AND 50);

-- One row per message in NUDGE_MESSAGES (packages/core/src/nudges.ts). No row means off.
CREATE TABLE IF NOT EXISTS public.nudge_kinds (
  key        TEXT PRIMARY KEY CHECK (key ~ '^[a-z_]{2,40}$'),
  mode       TEXT NOT NULL DEFAULT 'off' CHECK (mode IN ('off', 'test', 'everyone')),
  -- { one: [[title, text], …], many?: […] }: the team's own words. NULL: the built-in ones.
  words      JSONB CHECK (words IS NULL OR (jsonb_typeof(words -> 'one') = 'array' AND pg_column_size(words) < 8000)),
  updated_by UUID REFERENCES public.profiles (id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Already being sent today, so they stay on. The switch above them all is nudge_settings.mode.
INSERT INTO public.nudge_kinds (key, mode)
SELECT k, 'everyone' FROM unnest(ARRAY[
  'request', 'turn', 'unread', 'applicants', 'streak', 'star', 'viewed', 'campaigns', 'verify', 'verify_deadline', 'verify_flagged', 'setup', 'portfolio',
  'collab_offered', 'collab_accepted', 'collab_tomorrow', 'collab_today', 'collab_late', 'collab_counting', 'collab_final']) k
ON CONFLICT DO NOTHING;

-- ── 2. What was sent, and what came of it ────────────────────────────────────
ALTER TABLE public.nudge_log
  ADD COLUMN IF NOT EXISTS channel TEXT CHECK (channel IN ('push', 'email', 'whatsapp', 'app')),
  -- What it was about: a request, a campaign, a step. The same subject is not said for ever.
  ADD COLUMN IF NOT EXISTS subject TEXT CHECK (char_length(subject) <= 120),
  ADD COLUMN IF NOT EXISTS detail JSONB,
  -- Expo's ticket numbers, kept until Google or Apple has answered.
  ADD COLUMN IF NOT EXISTS push_tickets TEXT[],
  ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS failed TEXT CHECK (char_length(failed) <= 200),
  -- They did what it was about, within 3 days.
  ADD COLUMN IF NOT EXISTS acted_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS nudge_log_tickets_idx ON public.nudge_log (sent_at) WHERE push_tickets IS NOT NULL;

-- What the comparison group would have got, at the moment they would have got it.
CREATE TABLE IF NOT EXISTS public.nudge_held (
  user_id     UUID NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  day         DATE NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Kolkata')::DATE,
  reason      TEXT NOT NULL,
  subject     TEXT,
  channel     TEXT,
  sent_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  returned_at TIMESTAMPTZ,
  acted_at    TIMESTAMPTZ,
  PRIMARY KEY (user_id, day)
);
CREATE INDEX IF NOT EXISTS nudge_held_sent_idx ON public.nudge_held (sent_at DESC);

-- When each person was last looked at, so the timer asks once an hour, not every ten minutes.
CREATE TABLE IF NOT EXISTS public.nudge_seen (
  user_id UUID PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['nudge_kinds', 'nudge_held', 'nudge_seen'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

-- ── 3. The facts about each person ───────────────────────────────────────────
-- A creator's niches (signup's list) as campaign topics (CAMPAIGN_TOPICS). A niche with
-- no topic, such as Finance, matches nothing rather than everything.
CREATE OR REPLACE FUNCTION public.creator_campaign_topics(p_niche JSONB)
RETURNS TEXT[] LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT coalesce(array_agg(DISTINCT m.topic), '{}')
  FROM (VALUES ('Fashion & Beauty', 'fashion'), ('Fashion & Beauty', 'beauty'), ('Tech & Gadgets', 'tech'), ('Food & Cooking', 'food'), ('Travel', 'travel'),
               ('Fitness & Health', 'fitness'), ('Sports', 'fitness'), ('Lifestyle', 'lifestyle'), ('Parenting', 'lifestyle'), ('Home Decor', 'lifestyle'), ('Gaming', 'gaming')) m(niche, topic)
  WHERE CASE WHEN jsonb_typeof(p_niche) = 'array' THEN p_niche ? m.niche ELSE FALSE END;
$$;

-- p_user: one person, whatever the hour. p_everyone: all of them, for the dry run.
-- Neither: only people who could get something this hour and were not looked at in it.
CREATE OR REPLACE FUNCTION public.notify_people(p_user UUID DEFAULT NULL, p_everyone BOOLEAN DEFAULT FALSE, p_limit INT DEFAULT 200)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH clock AS (
    SELECT (now() AT TIME ZONE 'Asia/Kolkata')::DATE AS today, extract(hour FROM now() AT TIME ZONE 'Asia/Kolkata')::INT AS hour,
           (now() AT TIME ZONE 'Asia/Kolkata')::DATE::TIMESTAMP AT TIME ZONE 'Asia/Kolkata' AS midnight, public.level_up_enabled() AS stars_on
  ),
  people AS (
    SELECT p.id, p.role = 'influencer' AS creator, p.name, p.email, p.is_test_user AS test, p.nudges_opt_out, p.created_at, p.last_active_at,
           public.instagram_locked(p.id) AS locked, public.nudge_usual_hour(p.id) AS usual, k.*,
           coalesce(b.approval_status = 'approved', FALSE) AS approved
    FROM clock k CROSS JOIN public.nudge_settings n
    JOIN public.profiles p ON p.role IN ('influencer', 'business_owner')
    LEFT JOIN public.business_profiles b ON b.user_id = p.id
    WHERE CASE WHEN p_user IS NOT NULL THEN p.id = p_user WHEN p_everyone THEN TRUE ELSE
            (n.mode = 'everyone' OR (n.mode = 'test' AND p.is_test_user))
            AND NOT p.nudges_opt_out
            AND k.hour >= n.from_hour AND k.hour < n.until_hour
            AND k.hour >= least(greatest(coalesce(public.nudge_usual_hour(p.id), n.usual_hour), n.from_hour), n.until_hour - 1)
            AND p.created_at < now() - INTERVAL '20 hours'
            AND coalesce(p.last_active_at, p.created_at) BETWEEN now() - INTERVAL '60 days' AND now() - INTERVAL '3 hours'
            AND NOT EXISTS (SELECT 1 FROM public.nudge_log l WHERE l.user_id = p.id AND l.day = k.today)
            AND NOT EXISTS (SELECT 1 FROM public.nudge_held h WHERE h.user_id = p.id AND h.day = k.today)
            AND NOT EXISTS (SELECT 1 FROM public.nudge_seen s WHERE s.user_id = p.id AND s.at >= date_trunc('hour', now()))
          END
    ORDER BY coalesce(p.last_active_at, p.created_at) DESC, p.id
    LIMIT greatest(coalesce(p_limit, 0), 0)
  ),
  creators AS (
    SELECT p.*, ip.instagram_handle, coalesce(ip.instagram_followers, 0) AS followers, ip.instagram_followers IS NOT NULL AS counted, public.creator_campaign_topics(ip.niche) AS topics
    FROM people p JOIN public.influencer_profiles ip ON ip.user_id = p.id WHERE p.creator
  ),
  open_campaigns AS (
    SELECT c.*, least(c.applications_close_at, c.expires_at) AS closes, bp.is_test_user AS brand_test, coalesce(nullif(btrim(b.company_name), ''), bp.name) AS brand
    FROM public.campaigns c JOIN public.profiles bp ON bp.id = c.business_user_id LEFT JOIN public.business_profiles b ON b.user_id = c.business_user_id
    WHERE c.status = 'live' AND coalesce(c.applications_close_at, now()) >= now() AND coalesce(c.expires_at, now()) >= now()
      AND NOT public.account_suspended(c.business_user_id)
  ),
  -- Every open campaign a creator could still apply to, and whether it is for someone like them.
  offers AS (
    SELECT p.id AS user_id, p.today, c.id, c.title, c.brand, c.published_at, c.closes,
           (SELECT t FROM unnest(c.categories) t WHERE t = ANY (p.topics) LIMIT 1) AS topic,
           (c.follower_min IS NULL OR (p.counted AND p.followers >= c.follower_min)) AND (c.follower_max IS NULL OR (p.counted AND p.followers <= c.follower_max)) AS size_ok,
           EXISTS (SELECT 1 FROM public.saved_items s WHERE s.user_id = p.id AND s.kind = 'campaign' AND s.target_id = c.id::TEXT) AS saved
    FROM creators p JOIN open_campaigns c ON (NOT c.brand_test OR p.test)
    WHERE NOT p.locked AND NOT EXISTS (SELECT 1 FROM public.campaign_applications a WHERE a.campaign_id = c.id AND a.creator_user_id = p.id)
  ),
  options AS (
    -- A brand asked, the creator has not answered.
    SELECT p.id, 'request' AS reason, (array_agg(r.id ORDER BY r.created_at DESC))[1]::TEXT AS subject,
           jsonb_build_object('count', count(*), 'id', (array_agg(r.id ORDER BY r.created_at DESC))[1],
             'brand', (array_agg(coalesce(nullif(btrim(b.company_name), ''), bp.name) ORDER BY r.created_at DESC))[1]) AS detail
    FROM people p JOIN public.collab_requests r ON r.to_user_id = p.id AND r.status = 'pending' AND r.created_at < now() - INTERVAL '3 hours'
    JOIN public.profiles bp ON bp.id = r.from_user_id LEFT JOIN public.business_profiles b ON b.user_id = r.from_user_id
    WHERE p.creator AND NOT public.account_suspended(r.from_user_id) GROUP BY p.id
    UNION ALL
    SELECT p.id, 'collab_' || CASE
             WHEN c.status = 'planned' AND p.today = c.post_on - 1 THEN 'tomorrow'
             WHEN c.status = 'planned' AND p.today = c.post_on THEN 'today'
             WHEN c.status = 'planned' THEN 'late'
             WHEN c.status = 'counting' AND now() >= c.count_until THEN 'final' ELSE c.status END, NULL,
           jsonb_build_object('goal', c.goal_views, 'followers', c.followers, 'idea', c.idea, 'views', c.views, 'days_left', greatest(0, c.count_until::DATE - p.today))
    FROM people p JOIN public.first_collabs c ON c.user_id = p.id
    WHERE public.first_collab_gap(c, p.today) IS NOT NULL
      AND (p_user IS NOT NULL OR NOT EXISTS (SELECT 1 FROM public.nudge_log l WHERE l.user_id = p.id AND l.reason LIKE 'collab%' AND p.today - l.day < public.first_collab_gap(c, p.today)))
      AND (SELECT mode FROM public.first_collab_settings) <> 'off'
    UNION ALL
    -- A deal the other side wrote.
    SELECT p.id, 'proposal', (array_agg(x.id ORDER BY x.created_at DESC))[1]::TEXT,
           jsonb_build_object('conv', (array_agg(x.conversation_id ORDER BY x.created_at DESC))[1], 'title', (array_agg(x.title ORDER BY x.created_at DESC))[1],
             'person', (array_agg(coalesce(nullif(btrim(b.company_name), ''), o.name) ORDER BY x.created_at DESC))[1])
    FROM people p JOIN public.conversation_participants cp ON cp.user_id = p.id
    JOIN public.project_proposals x ON x.conversation_id = cp.conversation_id AND x.status = 'pending' AND x.proposed_by <> p.id
     AND x.created_at BETWEEN now() - INTERVAL '30 days' AND now() - INTERVAL '12 hours'
    JOIN public.profiles o ON o.id = x.proposed_by LEFT JOIN public.business_profiles b ON b.user_id = x.proposed_by
    WHERE NOT public.account_suspended(x.proposed_by) GROUP BY p.id
    UNION ALL
    SELECT p.id, 'unread', (array_agg(m.id ORDER BY m.created_at DESC))[1]::TEXT, jsonb_build_object('count', count(*))
    FROM people p JOIN public.notifications m ON m.user_id = p.id AND m.type = 'message' AND m.read_at IS NULL
     AND m.created_at BETWEEN now() - INTERVAL '14 days' AND now() - INTERVAL '3 hours'
    GROUP BY p.id
    UNION ALL
    SELECT p.id, 'applicants', (array_agg(a.id ORDER BY a.created_at DESC))[1]::TEXT,
           jsonb_build_object('count', count(*), 'campaigns', count(DISTINCT c.id), 'id', (array_agg(c.id ORDER BY a.created_at DESC))[1], 'title', (array_agg(c.title ORDER BY a.created_at DESC))[1])
    FROM people p JOIN public.campaigns c ON c.business_user_id = p.id AND c.status = 'live'
    JOIN public.campaign_applications a ON a.campaign_id = c.id AND a.resolved_at IS NULL AND a.status IN ('applied', 'shortlisted')
     AND a.created_at BETWEEN now() - INTERVAL '14 days' AND now() - INTERVAL '3 hours'
    WHERE NOT p.creator GROUP BY p.id
    UNION ALL
    -- The creator said yes; nobody wrote the deal.
    SELECT * FROM (
      SELECT DISTINCT ON (p.id) p.id, 'said_yes', r.id::TEXT,
             jsonb_build_object('person', o.name, 'conv', (SELECT a.conversation_id FROM public.conversation_participants a JOIN public.conversation_participants z ON z.conversation_id = a.conversation_id AND z.user_id = r.to_user_id
                                                             JOIN public.conversations v ON v.id = a.conversation_id WHERE a.user_id = p.id ORDER BY v.updated_at DESC LIMIT 1))
      FROM people p JOIN public.collab_requests r ON r.from_user_id = p.id AND r.status = 'accepted' AND coalesce(r.first_response_at, r.updated_at) BETWEEN now() - INTERVAL '30 days' AND now() - INTERVAL '2 days'
      JOIN public.profiles o ON o.id = r.to_user_id
      WHERE NOT p.creator AND NOT public.account_suspended(r.to_user_id)
        AND NOT EXISTS (SELECT 1 FROM public.project_proposals x WHERE x.collab_request_id = r.id)
        AND NOT EXISTS (SELECT 1 FROM public.campaign_projects x WHERE x.owner_user_id = p.id AND x.counterparty_user_id = r.to_user_id AND x.created_at > r.created_at)
      ORDER BY p.id, coalesce(r.first_response_at, r.updated_at) DESC) y
    UNION ALL
    SELECT p.id, CASE WHEN p.locked AND d.flagged THEN 'verify_flagged' WHEN p.locked AND d.days_left IS NOT NULL THEN 'verify_deadline' ELSE 'verify' END, NULL,
           jsonb_build_object('stars', p.stars_on, 'handle', p.instagram_handle, 'days_left', d.days_left)
    FROM creators p LEFT JOIN LATERAL public.instagram_deadline(p.id) d ON TRUE
    WHERE NOT coalesce((SELECT st.proven FROM public.first_collab_standing(p.id) st), FALSE)
    UNION ALL
    SELECT p.id, 'setup', (array_agg(i.key ORDER BY i.stars DESC, i.key))[1],
           jsonb_build_object('count', count(*), 'item', (array_agg(i.key ORDER BY i.stars DESC, i.key))[1], 'stars', CASE WHEN p.stars_on THEN sum(i.stars) FILTER (WHERE NOT i.key = ANY (coalesce(c.had, '{}'))) END)
    FROM people p CROSS JOIN LATERAL public.creator_setup_items(p.id) i LEFT JOIN public.creator_setup c ON c.user_id = p.id
    WHERE p.creator AND NOT i.done GROUP BY p.id, p.stars_on
    UNION ALL
    SELECT p.id, 'portfolio', w.n::TEXT, jsonb_build_object('count', w.n, 'stars', p.stars_on)
    FROM people p CROSS JOIN LATERAL (SELECT count(*) AS n FROM public.creator_portfolio_items i WHERE i.user_id = p.id) w
    WHERE p.creator AND w.n < 5
    UNION ALL
    SELECT p.id, CASE WHEN s.days >= 2 THEN 'streak' ELSE 'star' END, NULL,
           jsonb_build_object('days', s.days, 'stars', (SELECT coalesce(sum(points), 0) FROM public.creator_stars x WHERE x.user_id = p.id AND x.revoked_at IS NULL))
    FROM people p CROSS JOIN LATERAL (SELECT public.creator_open_streak(p.id) AS days) s
    WHERE p.creator AND p.stars_on
      AND NOT EXISTS (SELECT 1 FROM public.creator_stars x WHERE x.user_id = p.id AND x.dedupe_key = 'open:' || p.today)
    UNION ALL
    SELECT p.id, 'viewed', NULL, jsonb_build_object('count', count(*))
    FROM people p JOIN public.creator_profile_views v ON v.creator_id = p.id AND v.last_viewed_at > now() - INTERVAL '3 days'
    WHERE p.creator GROUP BY p.id
    UNION ALL
    SELECT o.user_id, 'campaigns', NULL, jsonb_build_object('count', count(*)) FROM offers o GROUP BY o.user_id
    UNION ALL
    SELECT * FROM (
      SELECT o.user_id, 'campaign_match', o.id::TEXT, jsonb_build_object('id', o.id, 'title', o.title, 'brand', o.brand, 'topic', o.topic)
      FROM (SELECT x.*, row_number() OVER (PARTITION BY x.user_id ORDER BY x.published_at DESC) AS n FROM offers x WHERE x.topic IS NOT NULL AND x.size_ok AND x.published_at > now() - INTERVAL '7 days') o
      WHERE o.n <= 5) y
    UNION ALL
    SELECT * FROM (
      SELECT o.user_id, 'campaign_closing', o.id::TEXT, jsonb_build_object('id', o.id, 'title', o.title, 'brand', o.brand, 'days_left', (o.closes AT TIME ZONE 'Asia/Kolkata')::DATE - o.today)
      FROM (SELECT x.*, row_number() OVER (PARTITION BY x.user_id ORDER BY x.saved DESC, x.closes) AS n FROM offers x
             WHERE (x.saved OR (x.topic IS NOT NULL AND x.size_ok)) AND x.closes BETWEEN now() + INTERVAL '2 hours' AND now() + INTERVAL '2 days') o
      WHERE o.n <= 5) y
    UNION ALL
    -- Brands: what they started and left.
    SELECT * FROM (
      SELECT DISTINCT ON (p.id) p.id, 'quiet_campaign', c.id::TEXT, jsonb_build_object('id', c.id, 'title', c.title)
      FROM people p JOIN open_campaigns c ON c.business_user_id = p.id AND c.published_at < now() - INTERVAL '3 days'
      WHERE NOT EXISTS (SELECT 1 FROM public.campaign_applications a WHERE a.campaign_id = c.id) ORDER BY p.id, c.published_at DESC) y
    UNION ALL
    SELECT * FROM (
      SELECT DISTINCT ON (p.id) p.id, 'draft_campaign', c.id::TEXT, jsonb_build_object('id', c.id, 'title', c.title)
      FROM people p JOIN public.campaigns c ON c.business_user_id = p.id AND c.status = 'draft' AND c.updated_at BETWEEN now() - INTERVAL '30 days' AND now() - INTERVAL '2 days'
      WHERE p.approved ORDER BY p.id, c.updated_at DESC) y
    UNION ALL
    SELECT p.id, 'first_campaign', NULL, '{}'::JSONB
    FROM people p WHERE NOT p.creator AND p.approved AND p.created_at < now() - INTERVAL '2 days'
      AND NOT EXISTS (SELECT 1 FROM public.campaigns c WHERE c.business_user_id = p.id)
      AND NOT EXISTS (SELECT 1 FROM public.collab_requests r WHERE r.from_user_id = p.id)
    UNION ALL
    SELECT * FROM (
      SELECT DISTINCT ON (p.id) p.id, 'saved_creators', s.who::TEXT, jsonb_build_object('person', o.name)
      FROM people p JOIN LATERAL (
        SELECT i.influencer_user_id AS who, i.created_at FROM public.influencer_shortlists i WHERE i.business_user_id = p.id
        UNION ALL SELECT i.target_id::UUID, i.created_at FROM public.saved_items i WHERE i.user_id = p.id AND i.kind = 'creator' AND i.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      ) s ON s.created_at BETWEEN now() - INTERVAL '30 days' AND now() - INTERVAL '2 days'
      JOIN public.profiles o ON o.id = s.who AND o.role = 'influencer'
      WHERE NOT p.creator AND NOT public.account_suspended(o.id) AND NOT public.instagram_locked(o.id)
        AND NOT EXISTS (SELECT 1 FROM public.collab_requests r WHERE r.from_user_id = p.id AND r.to_user_id = s.who)
      ORDER BY p.id, s.created_at DESC) y
    UNION ALL
    SELECT p.id, 'looked_creators', (array_agg(v.id ORDER BY v.last_viewed_at DESC))[1]::TEXT, jsonb_build_object('count', count(*))
    FROM people p JOIN public.creator_profile_views v ON v.business_id = p.id AND v.last_viewed_at > now() - INTERVAL '7 days'
    WHERE NOT p.creator AND NOT EXISTS (SELECT 1 FROM public.collab_requests r WHERE r.from_user_id = p.id AND r.created_at > now() - INTERVAL '7 days')
    GROUP BY p.id HAVING count(*) >= 2
    UNION ALL
    SELECT * FROM (
      SELECT DISTINCT ON (p.id) p.id, 'rate', x.id::TEXT, jsonb_build_object('id', x.id, 'title', x.title, 'person', coalesce(nullif(btrim(b.company_name), ''), o.name))
      FROM people p JOIN public.campaign_projects x ON p.id IN (x.owner_user_id, x.counterparty_user_id) AND x.status = 'completed' AND x.manually_deleted_at IS NULL
       AND x.completed_at BETWEEN now() - INTERVAL '14 days' AND now() - INTERVAL '1 day'
      JOIN public.profiles o ON o.id = CASE WHEN x.owner_user_id = p.id THEN x.counterparty_user_id ELSE x.owner_user_id END
      LEFT JOIN public.business_profiles b ON b.user_id = o.id
      WHERE NOT EXISTS (SELECT 1 FROM public.reviews r WHERE r.project_id = x.id AND r.from_user_id = p.id)
      ORDER BY p.id, x.completed_at DESC) y
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'name', p.name, 'creator', p.creator, 'test', p.test, 'opted_out', p.nudges_opt_out, 'suspended', public.account_suspended(p.id),
    'joined_at', p.created_at, 'last_active_at', p.last_active_at, 'usual_hour', p.usual,
    'reach', (SELECT r.reach FROM public.push_reach(p.id) r),
    'email_ok', EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p.id AND u.email_confirmed_at IS NOT NULL AND u.email IS NOT NULL
                          AND NOT EXISTS (SELECT 1 FROM public.email_suppressions s WHERE s.email = lower(u.email))),
    'email_off', (SELECT coalesce(jsonb_agg(c.k), '[]') FROM public.email_preferences e
                    CROSS JOIN LATERAL (VALUES ('collab', e.collab), ('project', e.project), ('message', e.message)) c(k, wants) WHERE e.user_id = p.id AND c.wants = FALSE),
    'last_email_on', (SELECT max(l.day) FROM public.nudge_log l WHERE l.user_id = p.id AND l.channel = 'email'),
    'told_today', CASE
      WHEN EXISTS (SELECT 1 FROM public.nudge_log l WHERE l.user_id = p.id AND l.day = p.today)
        OR EXISTS (SELECT 1 FROM public.nudge_held l WHERE l.user_id = p.id AND l.day = p.today) THEN 'reminder'
      WHEN EXISTS (SELECT 1 FROM public.broadcast_deliveries d WHERE d.user_id = p.id AND d.channel IN ('push', 'email')
                     AND ((d.status IN ('sent', 'delivered') AND d.sent_at >= p.midnight) OR (d.status IN ('queued', 'deferred', 'sending') AND d.created_at >= p.midnight))) THEN 'broadcast'
      -- A live notice (a request, a message, a payment) is a push of its own.
      WHEN EXISTS (SELECT 1 FROM public.notifications m WHERE m.user_id = p.id AND m.created_at >= p.midnight AND m.type <> 'profile_view') THEN 'notice' END,
    'history', (SELECT coalesce(jsonb_agg(jsonb_build_object('reason', h.reason, 'subject', h.subject, 'day', h.day, 'answered', h.answered, 'by_hand', h.news) ORDER BY h.sent_at DESC), '[]')
                  FROM (SELECT l.reason, l.subject, l.day, l.sent_at, l.news, coalesce(l.opened_at, l.returned_at, l.acted_at) IS NOT NULL AS answered FROM public.nudge_log l WHERE l.user_id = p.id AND l.day > p.today - 60
                        UNION ALL SELECT l.reason, l.subject, l.day, l.sent_at, FALSE, coalesce(l.returned_at, l.acted_at) IS NOT NULL FROM public.nudge_held l WHERE l.user_id = p.id AND l.day > p.today - 60
                        ORDER BY 4 DESC LIMIT 80) h),
    'options', (SELECT coalesce(jsonb_agg(jsonb_build_object('reason', o.reason, 'subject', o.subject, 'detail', o.detail)), '[]') FROM options o WHERE o.id = p.id),
    -- Whose step it is takes more than a column, so the server works it out (projectMoment).
    'projects', (SELECT coalesce(jsonb_agg(x.id), '[]') FROM (SELECT cp.id FROM public.campaign_projects cp
                   WHERE p.id IN (cp.owner_user_id, cp.counterparty_user_id) AND cp.status = 'active' AND cp.manually_deleted_at IS NULL AND cp.deleted_at IS NULL
                     AND cp.updated_at BETWEEN now() - INTERVAL '30 days' AND now() - INTERVAL '12 hours' ORDER BY cp.updated_at DESC LIMIT 20) x)
  )), '[]'::JSONB) FROM people p;
$$;

-- ── 4. Writing down what was decided ─────────────────────────────────────────
-- p_rows: [{ user_id, reason, variant, title, subject, detail, channel, held, news }].
-- Answers with the rows that are really ours to send: the unique index lets two copies
-- of the server decide at once and only one send.
CREATE OR REPLACE FUNCTION public.notify_claim(p_rows JSONB, p_seen UUID[] DEFAULT '{}')
RETURNS TABLE (id BIGINT, user_id UUID) LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
BEGIN
  INSERT INTO public.nudge_seen (user_id) SELECT DISTINCT u FROM unnest(p_seen) u
  ON CONFLICT (user_id) DO UPDATE SET at = now();
  INSERT INTO public.nudge_held (user_id, reason, subject, channel)
  SELECT (r ->> 'user_id')::UUID, r ->> 'reason', r ->> 'subject', r ->> 'channel' FROM jsonb_array_elements(p_rows) r WHERE (r ->> 'held')::BOOLEAN
  ON CONFLICT DO NOTHING;
  RETURN QUERY
  INSERT INTO public.nudge_log AS l (user_id, reason, variant, title, subject, detail, channel, news)
  SELECT (r ->> 'user_id')::UUID, r ->> 'reason', (r ->> 'variant')::SMALLINT, r ->> 'title', r ->> 'subject', r -> 'detail', r ->> 'channel', coalesce((r ->> 'news')::BOOLEAN, FALSE)
  FROM jsonb_array_elements(p_rows) r WHERE NOT coalesce((r ->> 'held')::BOOLEAN, FALSE)
  ON CONFLICT DO NOTHING
  RETURNING l.id, l.user_id;
END;
$$;

-- ── 5. What came of it ───────────────────────────────────────────────────────
-- Did they do what the message was about, after it? NUDGE_MESSAGES[].goal in words.
CREATE OR REPLACE FUNCTION public.nudge_goal_met(p_reason TEXT, p_user UUID, p_subject TEXT, p_since TIMESTAMPTZ)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN p_reason = 'request' THEN EXISTS (SELECT 1 FROM public.collab_requests r WHERE r.to_user_id = p_user AND r.first_response_at > p_since)
    WHEN p_reason = 'proposal' THEN EXISTS (SELECT 1 FROM public.project_proposals x WHERE x.resolved_by = p_user AND x.resolved_at > p_since)
    WHEN p_reason = 'turn' THEN EXISTS (SELECT 1 FROM public.project_activity a WHERE a.actor_user_id = p_user AND a.created_at > p_since)
    WHEN p_reason = 'unread' THEN EXISTS (SELECT 1 FROM public.notifications m WHERE m.user_id = p_user AND m.type = 'message' AND m.read_at > p_since)
    WHEN p_reason = 'applicants' THEN EXISTS (SELECT 1 FROM public.campaign_applications a JOIN public.campaigns c ON c.id = a.campaign_id WHERE c.business_user_id = p_user AND a.resolved_at > p_since)
    WHEN p_reason = 'said_yes' THEN EXISTS (SELECT 1 FROM public.project_proposals x WHERE x.proposed_by = p_user AND x.created_at > p_since)
    WHEN p_reason LIKE 'collab%' THEN EXISTS (SELECT 1 FROM public.first_collabs c WHERE c.user_id = p_user AND (c.step_at > p_since OR c.proof_at > p_since))
    WHEN p_reason LIKE 'verify%' THEN coalesce((SELECT s.proven FROM public.first_collab_standing(p_user) s), FALSE)
    WHEN p_reason = 'setup' THEN EXISTS (SELECT 1 FROM public.creator_setup_items(p_user) i WHERE i.key = p_subject AND i.done)
    WHEN p_reason = 'portfolio' THEN EXISTS (SELECT 1 FROM public.creator_portfolio_items i WHERE i.user_id = p_user AND i.created_at > p_since)
    WHEN p_reason IN ('campaigns', 'campaign_match', 'campaign_closing') THEN EXISTS (SELECT 1 FROM public.campaign_applications a WHERE a.creator_user_id = p_user AND a.created_at > p_since)
    WHEN p_reason = 'draft_campaign' THEN EXISTS (SELECT 1 FROM public.campaigns c WHERE c.id::TEXT = p_subject AND c.published_at > p_since)
    WHEN p_reason = 'first_campaign' THEN EXISTS (SELECT 1 FROM public.campaigns c WHERE c.business_user_id = p_user AND c.created_at > p_since)
      OR EXISTS (SELECT 1 FROM public.collab_requests r WHERE r.from_user_id = p_user AND r.created_at > p_since)
    WHEN p_reason = 'quiet_campaign' THEN EXISTS (SELECT 1 FROM public.campaigns c WHERE c.id::TEXT = p_subject AND c.updated_at > p_since)
      OR EXISTS (SELECT 1 FROM public.collab_requests r WHERE r.from_user_id = p_user AND r.created_at > p_since)
    WHEN p_reason IN ('saved_creators', 'looked_creators') THEN EXISTS (SELECT 1 FROM public.collab_requests r WHERE r.from_user_id = p_user AND r.created_at > p_since)
    WHEN p_reason = 'rate' THEN EXISTS (SELECT 1 FROM public.reviews r WHERE r.from_user_id = p_user AND r.created_at > p_since)
    ELSE FALSE END;
$$;

-- Every 10 minutes: who came back within 2 hours, and who did the thing within 3 days.
-- The comparison group is measured in exactly the same way.
CREATE OR REPLACE FUNCTION public.nudge_mark_returns()
RETURNS INT LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  WITH u AS (
    UPDATE public.nudge_log l SET returned_at = p.last_active_at
    FROM public.profiles p
    WHERE p.id = l.user_id AND l.returned_at IS NULL AND l.sent_at > now() - INTERVAL '3 hours'
      AND p.last_active_at > l.sent_at AND p.last_active_at <= l.sent_at + INTERVAL '2 hours'
    RETURNING 1
  ), h AS (
    UPDATE public.nudge_held l SET returned_at = p.last_active_at
    FROM public.profiles p
    WHERE p.id = l.user_id AND l.returned_at IS NULL AND l.sent_at > now() - INTERVAL '3 hours'
      AND p.last_active_at > l.sent_at AND p.last_active_at <= l.sent_at + INTERVAL '2 hours'
  ) SELECT count(*)::INT FROM u;
$$;

CREATE OR REPLACE FUNCTION public.nudge_mark_goals()
RETURNS INT LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  WITH u AS (
    UPDATE public.nudge_log l SET acted_at = now()
    WHERE l.acted_at IS NULL AND l.sent_at > now() - INTERVAL '3 days'
      AND CASE WHEN l.reason IN ('viewed', 'streak', 'star') THEN l.returned_at IS NOT NULL ELSE public.nudge_goal_met(l.reason, l.user_id, l.subject, l.sent_at) END
    RETURNING 1
  ), h AS (
    UPDATE public.nudge_held l SET acted_at = now()
    WHERE l.acted_at IS NULL AND l.sent_at > now() - INTERVAL '3 days'
      AND CASE WHEN l.reason IN ('viewed', 'streak', 'star') THEN l.returned_at IS NOT NULL ELSE public.nudge_goal_met(l.reason, l.user_id, l.subject, l.sent_at) END
  ) SELECT count(*)::INT FROM u;
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY['notify_people(UUID, BOOLEAN, INT)', 'notify_claim(JSONB, UUID[])', 'nudge_goal_met(TEXT, UUID, TEXT, TIMESTAMPTZ)', 'nudge_mark_returns()', 'nudge_mark_goals()', 'creator_campaign_topics(JSONB)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;

-- Claude's read-only connection does not see a new table until this runs (265).
SELECT public.mcp_reader_sync();
