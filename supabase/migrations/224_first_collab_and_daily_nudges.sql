-- 224: the first collab with Influnet itself, and the daily nudge engine.
--
--   FIRST COLLAB  one row per creator (first_collabs). A creator whose PROVEN
--                 Instagram has 10,000+ followers is offered it about 90 minutes
--                 after that is true. It is not a campaign_projects row: there is
--                 no second party to sign off, no payment, and it must not count
--                 as a brand deal in any report.
--   EVENTS        first_collab_events: every look, question, "later" and step, so
--                 the console can say who is interested and where people stop.
--   HELP          first_collab_help: "have your team contact me", by phone or in
--                 the app.
--   NUDGES        nudge_log holds everything sent. The unique index on
--                 (user_id, day) is the promise that nobody gets two reminders in
--                 one day, however many jobs run at once. `news` rows (their own
--                 reel, their own result) are outside it.
--   TIMER         pg_cron calls the web app every 10 minutes with a token that is
--                 made here and never leaves the database and the server.
--
-- Both features ship OFF. `test` reaches accounts marked as test accounts only.
-- Everything is server-only: no policy, no grant to anon or authenticated.

-- ── 1. Settings ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.first_collab_settings (
  id                 BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  mode               TEXT NOT NULL DEFAULT 'off' CHECK (mode IN ('off', 'test', 'everyone')),
  min_followers      INT  NOT NULL DEFAULT 10000 CHECK (min_followers >= 0),
  delay_minutes      INT  NOT NULL DEFAULT 90 CHECK (delay_minutes BETWEEN 0 AND 10080),
  -- Lowest follower count first; the last one a creator reaches is their goal.
  goals              JSONB NOT NULL DEFAULT '[{"from":0,"views":5000},{"from":25000,"views":10000},{"from":50000,"views":20000},{"from":100000,"views":40000},{"from":500000,"views":100000}]'::jsonb,
  post_days          SMALLINT NOT NULL DEFAULT 14 CHECK (post_days BETWEEN 1 AND 60),
  count_days         SMALLINT NOT NULL DEFAULT 14 CHECK (count_days BETWEEN 1 AND 60),
  reward_months      SMALLINT NOT NULL DEFAULT 12 CHECK (reward_months BETWEEN 1 AND 24),
  consolation_months SMALLINT NOT NULL DEFAULT 1 CHECK (consolation_months BETWEEN 0 AND 12),
  updated_by         UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO public.first_collab_settings (id) VALUES (TRUE) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.nudge_settings (
  id          BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  mode        TEXT NOT NULL DEFAULT 'off' CHECK (mode IN ('off', 'test', 'everyone')),
  -- India hours in which anything may be sent: from this hour, before that one.
  from_hour   SMALLINT NOT NULL DEFAULT 9  CHECK (from_hour BETWEEN 0 AND 23),
  until_hour  SMALLINT NOT NULL DEFAULT 21 CHECK (until_hour BETWEEN 1 AND 24),
  usual_hour  SMALLINT NOT NULL DEFAULT 18 CHECK (usual_hour BETWEEN 0 AND 23),
  base_url    TEXT,
  token       TEXT NOT NULL DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  last_run_at TIMESTAMPTZ,
  last_result JSONB,
  updated_by  UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (from_hour < until_hour)
);
INSERT INTO public.nudge_settings (id) VALUES (TRUE) ON CONFLICT DO NOTHING;

-- ── 2. The collab ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.first_collabs (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id       UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  -- offered → accepted → planned → counting → won | missed. A missed one can go
  -- back to accepted once, as the second try.
  status        TEXT NOT NULL DEFAULT 'offered' CHECK (status IN ('offered', 'accepted', 'planned', 'counting', 'won', 'missed')),
  -- When the current step began: reminders are spaced from it.
  step_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  attempt       SMALLINT NOT NULL DEFAULT 1 CHECK (attempt BETWEEN 1 AND 2),
  handle_key    TEXT UNIQUE,
  followers     BIGINT NOT NULL DEFAULT 0,
  goal_views    INT NOT NULL CHECK (goal_views > 0),
  offered_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  seen_at       TIMESTAMPTZ,
  snooze_until  TIMESTAMPTZ,
  accepted_at   TIMESTAMPTZ,
  post_by       DATE,
  idea          TEXT CHECK (idea IN ('projects', 'profile', 'day')),
  post_on       DATE,
  reel_url      TEXT,
  reel_code     TEXT UNIQUE,
  reel_checks   JSONB,
  posted_at     TIMESTAMPTZ,
  count_until   TIMESTAMPTZ,
  views         INT NOT NULL DEFAULT 0,
  proof_url     TEXT,
  proof_views   INT,
  proof_at      TIMESTAMPTZ,
  proof_status  TEXT CHECK (proof_status IN ('pending', 'approved', 'rejected')),
  proof_note    TEXT CHECK (proof_note IS NULL OR char_length(proof_note) <= 300),
  finished_at   TIMESTAMPTZ,
  reward_until  TIMESTAMPTZ,
  -- They already pay by autopay, so the free time has to be added by a person.
  reward_manual BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS first_collabs_status_idx ON public.first_collabs (status, step_at);
CREATE INDEX IF NOT EXISTS first_collabs_proof_idx ON public.first_collabs (proof_at) WHERE proof_status = 'pending';

-- An Instagram account is rewarded once, also after its Influnet account is
-- deleted and made again. A hash, so nothing about the person is kept.
CREATE TABLE IF NOT EXISTS public.first_collab_rewarded (
  handle_hash TEXT PRIMARY KEY,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.first_collab_events (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (char_length(kind) BETWEEN 1 AND 40),
  detail     TEXT CHECK (detail IS NULL OR char_length(detail) <= 200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS first_collab_events_user_idx ON public.first_collab_events (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS first_collab_events_kind_idx ON public.first_collab_events (kind, created_at DESC);

CREATE TABLE IF NOT EXISTS public.first_collab_help (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  way        TEXT NOT NULL CHECK (way IN ('call', 'app')),
  phone      TEXT CHECK (phone IS NULL OR char_length(phone) <= 20),
  best_time  TEXT CHECK (best_time IS NULL OR best_time IN ('morning', 'afternoon', 'evening')),
  reason     TEXT CHECK (reason IS NULL OR char_length(reason) <= 40),
  note       TEXT CHECK (note IS NULL OR char_length(note) <= 500),
  ticket_id  UUID REFERENCES public.support_tickets(id) ON DELETE SET NULL,
  status     TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
  handled_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  handled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- One open request at a time: asking twice updates it.
CREATE UNIQUE INDEX IF NOT EXISTS first_collab_help_open_idx ON public.first_collab_help (user_id) WHERE status = 'open';

-- ── 3. The nudge log ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.nudge_log (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reason      TEXT NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 40),
  -- Which wording of that reason, so the same line is never sent twice running.
  variant     SMALLINT NOT NULL DEFAULT 0,
  title       TEXT,
  -- News about something of theirs, not a reminder: outside the daily limit.
  news        BOOLEAN NOT NULL DEFAULT FALSE,
  day         DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Kolkata')::DATE),
  sent_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  opened_at   TIMESTAMPTZ,
  -- Used Influnet within two hours of it, tapped or not.
  returned_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS nudge_log_one_a_day ON public.nudge_log (user_id, day) WHERE NOT news;
CREATE INDEX IF NOT EXISTS nudge_log_user_idx ON public.nudge_log (user_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS nudge_log_sent_idx ON public.nudge_log (sent_at DESC);

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['first_collab_settings', 'nudge_settings', 'first_collabs', 'first_collab_rewarded',
                           'first_collab_events', 'first_collab_help', 'nudge_log'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

-- ── 4. Offering it ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.first_collab_goal(p_followers BIGINT)
RETURNS INT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(
    (SELECT (g ->> 'views')::INT FROM public.first_collab_settings s, jsonb_array_elements(s.goals) g
      WHERE (g ->> 'from')::BIGINT <= coalesce(p_followers, 0) ORDER BY (g ->> 'from')::BIGINT DESC LIMIT 1),
    5000);
$$;

-- Where a creator without an offer stands. `followers` is the number Influnet
-- read itself, and only from an account they have proven is theirs.
CREATE OR REPLACE FUNCTION public.first_collab_standing(p_user UUID)
RETURNS TABLE (handle_key TEXT, proven BOOLEAN, followers BIGINT, ready_at TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.social_handle_key(ip.instagram_handle),
         c.verified_at IS NOT NULL,
         CASE WHEN c.verified_at IS NOT NULL THEN s.follower_count::BIGINT END,
         greatest(p.created_at, c.verified_at)
  FROM public.profiles p
  JOIN public.influencer_profiles ip ON ip.user_id = p.id
  LEFT JOIN LATERAL (
    SELECT coalesce(x.verified_at, x.updated_at) AS verified_at FROM public.social_account_claims x
    WHERE x.user_id = p.id AND x.platform = 'instagram' AND x.status = 'verified'
      AND x.handle = public.social_handle_key(ip.instagram_handle) LIMIT 1
  ) c ON TRUE
  LEFT JOIN LATERAL (
    SELECT x.follower_count FROM public.social_snapshots x
    WHERE x.user_id = p.id AND x.platform = 'instagram'
      AND public.social_handle_key(x.handle) = public.social_handle_key(ip.instagram_handle)
    ORDER BY x.fetched_at DESC LIMIT 1
  ) s ON TRUE
  WHERE p.id = p_user AND p.role = 'influencer';
$$;

-- Everyone who is due the offer now, given it in the same statement. Never in the
-- quiet hours: the message goes out with it.
CREATE OR REPLACE FUNCTION public.first_collab_claim_offers(p_limit INT DEFAULT 100)
RETURNS TABLE (user_id UUID, followers BIGINT, goal_views INT, opted_out BOOLEAN)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  WITH due AS (
    SELECT p.id, p.nudges_opt_out, st.handle_key, st.followers
    FROM public.first_collab_settings s
    CROSS JOIN public.nudge_settings n
    JOIN public.profiles p ON p.role = 'influencer' AND (s.mode = 'everyone' OR (s.mode = 'test' AND p.is_test_user))
    CROSS JOIN LATERAL public.first_collab_standing(p.id) st
    WHERE s.mode <> 'off'
      AND extract(hour FROM now() AT TIME ZONE 'Asia/Kolkata') >= n.from_hour
      AND extract(hour FROM now() AT TIME ZONE 'Asia/Kolkata') < n.until_hour
      AND st.proven AND st.followers >= s.min_followers
      AND st.ready_at <= now() - make_interval(mins => s.delay_minutes)
      AND NOT EXISTS (SELECT 1 FROM public.first_collabs f WHERE f.user_id = p.id OR f.handle_key = st.handle_key)
      AND NOT EXISTS (SELECT 1 FROM public.first_collab_rewarded r WHERE r.handle_hash = md5(st.handle_key))
    ORDER BY st.ready_at DESC
    LIMIT p_limit
  ), ins AS (
    INSERT INTO public.first_collabs AS f (user_id, handle_key, followers, goal_views)
    SELECT id, handle_key, followers, public.first_collab_goal(followers) FROM due
    ON CONFLICT DO NOTHING
    RETURNING f.user_id, f.followers, f.goal_views
  )
  SELECT ins.user_id, ins.followers, ins.goal_views, due.nudges_opt_out FROM ins JOIN due ON due.id = ins.user_id;
$$;

-- A person on the team gives it to one creator by hand, whatever their numbers.
CREATE OR REPLACE FUNCTION public.first_collab_start(p_user UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v RECORD; v_followers BIGINT; v_id BIGINT;
BEGIN
  SELECT * INTO v FROM public.first_collab_standing(p_user);
  IF NOT FOUND THEN RETURN FALSE; END IF;
  v_followers := coalesce(v.followers, (SELECT instagram_followers FROM public.influencer_profiles WHERE user_id = p_user), 0);
  -- The handle is only held when it is proven; two accounts may type the same one.
  INSERT INTO public.first_collabs (user_id, handle_key, followers, goal_views)
  VALUES (p_user, CASE WHEN v.proven THEN v.handle_key END, v_followers, public.first_collab_goal(v_followers))
  ON CONFLICT DO NOTHING RETURNING id INTO v_id;
  RETURN v_id IS NOT NULL;
END;
$$;

-- ── 5. The reward ──────────────────────────────────────────────────────────
-- Adds free Pro after whatever they already have. An autopay subscription is
-- never touched: that row is flagged for a person instead.
CREATE OR REPLACE FUNCTION public.first_collab_grant(p_user UUID, p_months INT)
RETURNS TIMESTAMPTZ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.subscriptions%ROWTYPE; v_live BOOLEAN; v_until TIMESTAMPTZ;
BEGIN
  IF coalesce(p_months, 0) < 1 THEN RETURN NULL; END IF;
  SELECT * INTO v FROM public.subscriptions WHERE user_id = p_user FOR UPDATE;
  v_live := FOUND AND v.status IN ('active', 'authenticated') AND coalesce(v.current_period_end, '-infinity') > now();
  IF v_live AND NOT v.manual THEN RETURN NULL; END IF;
  v_until := (CASE WHEN v_live THEN v.current_period_end ELSE now() END) + make_interval(months => p_months);
  INSERT INTO public.subscriptions AS s (user_id, tier, status, manual, provider, auto_renewing, starts_at, current_period_end, grace_until, cancel_at_period_end, grant_note)
  VALUES (p_user, 'pro', 'active', TRUE, 'manual', FALSE, now(), v_until, NULL, TRUE, 'First collab with Influnet')
  ON CONFLICT (user_id) DO UPDATE SET
    tier = 'pro', status = 'active', manual = TRUE, provider = 'manual', auto_renewing = FALSE,
    starts_at = CASE WHEN v_live THEN least(coalesce(s.starts_at, now()), now()) ELSE now() END,
    current_period_end = EXCLUDED.current_period_end, grace_until = NULL, cancel_at_period_end = TRUE,
    grant_note = EXCLUDED.grant_note;
  RETURN v_until;
END;
$$;

-- The team has read the screenshot. Returns what it came to: counting (goal not
-- reached yet, days left), won, missed, rejected, or NULL when nothing waited.
CREATE OR REPLACE FUNCTION public.first_collab_review(p_user UUID, p_ok BOOLEAN, p_views INT DEFAULT NULL, p_note TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.first_collabs%ROWTYPE; s public.first_collab_settings%ROWTYPE; v_views INT; v_until TIMESTAMPTZ; v_out TEXT; v_months INT;
BEGIN
  SELECT * INTO c FROM public.first_collabs WHERE user_id = p_user FOR UPDATE;
  IF NOT FOUND OR c.status <> 'counting' OR c.proof_status IS DISTINCT FROM 'pending' THEN RETURN NULL; END IF;
  IF NOT p_ok THEN
    UPDATE public.first_collabs SET proof_status = 'rejected', proof_note = left(p_note, 300) WHERE id = c.id;
    RETURN jsonb_build_object('outcome', 'rejected');
  END IF;
  SELECT * INTO s FROM public.first_collab_settings;
  v_views := greatest(coalesce(p_views, c.proof_views, 0), 0);
  v_out := CASE WHEN v_views >= c.goal_views THEN 'won' WHEN c.proof_at > c.count_until THEN 'missed' ELSE 'counting' END;
  IF v_out <> 'counting' THEN
    v_months := CASE WHEN v_out = 'won' THEN s.reward_months WHEN c.attempt = 1 THEN s.consolation_months ELSE 0 END;
    v_until := public.first_collab_grant(p_user, v_months);
    IF v_out = 'won' AND c.handle_key IS NOT NULL THEN
      INSERT INTO public.first_collab_rewarded (handle_hash) VALUES (md5(c.handle_key)) ON CONFLICT DO NOTHING;
    END IF;
  END IF;
  UPDATE public.first_collabs SET
    views = v_views, proof_status = 'approved', proof_note = left(p_note, 300), status = v_out,
    step_at = CASE WHEN v_out = 'counting' THEN step_at ELSE now() END,
    finished_at = CASE WHEN v_out = 'counting' THEN NULL ELSE now() END,
    reward_until = coalesce(v_until, reward_until),
    reward_manual = (v_out <> 'counting' AND v_months > 0 AND v_until IS NULL)
  WHERE id = c.id;
  RETURN jsonb_build_object('outcome', v_out, 'views', v_views, 'goal', c.goal_views, 'reward_until', v_until);
END;
$$;

-- ── 6. Who gets today's nudge, and about what ──────────────────────────────
-- Days in a row the app was opened, ending yesterday or today.
CREATE OR REPLACE FUNCTION public.creator_open_streak(p_user UUID)
RETURNS INT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH d AS (
    SELECT substr(dedupe_key, 6)::DATE AS day FROM public.creator_stars
    WHERE user_id = p_user AND action = 'open' AND revoked_at IS NULL
  ), g AS (
    SELECT day, day - (row_number() OVER (ORDER BY day))::INT AS grp FROM d
  )
  SELECT coalesce((SELECT count(*)::INT FROM g WHERE grp = (SELECT grp FROM g ORDER BY day DESC LIMIT 1)
                    AND (SELECT max(day) FROM d) >= (now() AT TIME ZONE 'Asia/Kolkata')::DATE - 1), 0);
$$;

-- The hour of the day they are most often here, from the last 30 days.
CREATE OR REPLACE FUNCTION public.nudge_usual_hour(p_user UUID)
RETURNS INT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN count(DISTINCT a.day_ist) >= 3 THEN
           (SELECT h FROM (
              SELECT h, count(*) AS n FROM public.user_daily_activity b, generate_series(0, 23) h
              WHERE b.user_id = p_user AND b.day_ist > current_date - 30 AND (b.hours_bitmap >> h) & 1 = 1
              GROUP BY h ORDER BY n DESC, h DESC LIMIT 1) x)
         END
  FROM public.user_daily_activity a WHERE a.user_id = p_user AND a.day_ist > current_date - 30;
$$;

-- Days to leave between reminders about the collab step they are on. NULL = not now.
CREATE OR REPLACE FUNCTION public.first_collab_gap(c public.first_collabs, p_today DATE)
RETURNS INT LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT CASE
    WHEN c.snooze_until > now() THEN NULL
    WHEN c.status IN ('offered', 'accepted') OR (c.status = 'planned' AND p_today > c.post_on)
      -- Every day at first, then every second day, then weekly. It never gives up.
      THEN CASE WHEN x.days < 6 THEN 1 WHEN x.days < 15 THEN 2 ELSE 7 END
    WHEN c.status = 'planned' AND p_today >= c.post_on - 1 THEN 1
    WHEN c.status = 'counting' AND c.proof_status IS DISTINCT FROM 'pending'
      THEN CASE WHEN now() < c.count_until THEN 3 WHEN now() < c.count_until + INTERVAL '5 days' THEN 1 ELSE 7 END
  END
  FROM (SELECT p_today - (CASE WHEN c.status = 'planned' THEN c.post_on ELSE (c.step_at AT TIME ZONE 'Asia/Kolkata')::DATE END) AS days) x;
$$;

-- p_user sends one person theirs now, outside the hour and the daily limit.
CREATE OR REPLACE FUNCTION public.nudge_claim(p_limit INT DEFAULT 200, p_user UUID DEFAULT NULL)
RETURNS TABLE (id BIGINT, user_id UUID, reason TEXT, variant SMALLINT, detail JSONB)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  WITH clock AS (
    SELECT (now() AT TIME ZONE 'Asia/Kolkata')::DATE AS today, extract(hour FROM now() AT TIME ZONE 'Asia/Kolkata')::INT AS hour,
           public.level_up_enabled() AS stars_on
  ),
  people AS (
    SELECT p.id, p.role = 'influencer' AS creator, k.today, k.stars_on,
           coalesce(p.last_active_at, p.created_at) > now() - INTERVAL '3 hours' AS just_here,
           (SELECT max(l.day) FROM public.nudge_log l WHERE l.user_id = p.id AND l.reason LIKE 'collab%') AS collab_day,
           -- Seven reminders in a row that brought nobody back: ease off.
           (SELECT count(*) = 7 AND bool_and(l.opened_at IS NULL AND l.returned_at IS NULL)
              FROM (SELECT opened_at, returned_at FROM public.nudge_log WHERE nudge_log.user_id = p.id AND NOT news ORDER BY sent_at DESC LIMIT 7) l) AS ignoring,
           (SELECT max(l.day) FROM public.nudge_log l WHERE l.user_id = p.id AND NOT l.news) AS last_day
    FROM public.nudge_settings n CROSS JOIN clock k
    JOIN public.profiles p ON p.role IN ('influencer', 'business_owner')
    WHERE p.nudges_opt_out = FALSE
      AND CASE WHEN p_user IS NOT NULL THEN p.id = p_user ELSE
            (n.mode = 'everyone' OR (n.mode = 'test' AND p.is_test_user))
            AND k.hour >= n.from_hour AND k.hour < n.until_hour
            AND k.hour >= least(greatest(coalesce(public.nudge_usual_hour(p.id), n.usual_hour), n.from_hour), n.until_hour - 1)
            AND p.created_at < now() - INTERVAL '20 hours'
            AND coalesce(p.last_active_at, p.created_at) > now() - INTERVAL '60 days'
            AND NOT EXISTS (SELECT 1 FROM public.nudge_log l WHERE l.user_id = p.id AND l.day = k.today)
          END
  ),
  -- Everything there is to say to each person. tier 1 beats 2 beats 3.
  options AS (
    SELECT p.id, 1 AS tier, 1 AS rank, 'request' AS reason,
           jsonb_build_object('count', count(*), 'id', (array_agg(r.id ORDER BY r.created_at DESC))[1],
             'brand', (array_agg(coalesce(nullif(btrim(b.company_name), ''), bp.name) ORDER BY r.created_at DESC))[1]) AS detail
    FROM people p JOIN public.collab_requests r ON r.to_user_id = p.id AND r.status = 'pending' AND r.created_at < now() - INTERVAL '3 hours'
    JOIN public.profiles bp ON bp.id = r.from_user_id LEFT JOIN public.business_profiles b ON b.user_id = r.from_user_id
    WHERE p.creator GROUP BY p.id
    UNION ALL
    SELECT p.id, 1, 2, 'collab_' || CASE
             WHEN c.status = 'planned' AND p.today = c.post_on - 1 THEN 'tomorrow'
             WHEN c.status = 'planned' AND p.today = c.post_on THEN 'today'
             WHEN c.status = 'planned' THEN 'late'
             WHEN c.status = 'counting' AND now() >= c.count_until THEN 'final' ELSE c.status END,
           jsonb_build_object('goal', c.goal_views, 'followers', c.followers, 'idea', c.idea, 'views', c.views,
             'days_left', greatest(0, c.count_until::DATE - p.today))
    FROM people p JOIN public.first_collabs c ON c.user_id = p.id
    WHERE public.first_collab_gap(c, p.today) IS NOT NULL
      AND (p_user IS NOT NULL OR p.collab_day IS NULL OR p.today - p.collab_day >= public.first_collab_gap(c, p.today))
      AND (SELECT mode FROM public.first_collab_settings) <> 'off'
    UNION ALL
    SELECT p.id, 2, 1, 'turn', jsonb_build_object('count', count(*), 'id', (array_agg(cp.id ORDER BY cp.updated_at DESC))[1],
             'title', (array_agg(cp.title ORDER BY cp.updated_at DESC))[1])
    FROM people p JOIN public.campaign_projects cp ON p.id IN (cp.owner_user_id, cp.counterparty_user_id)
     AND cp.status = 'active' AND cp.manually_deleted_at IS NULL AND cp.deleted_at IS NULL
     AND cp.stage_progress -> cp.current_stage ->> (CASE WHEN cp.owner_user_id = p.id THEN 'owner_signoff_at' ELSE 'creator_signoff_at' END) IS NULL
     AND cp.updated_at < now() - INTERVAL '12 hours'
    GROUP BY p.id
    UNION ALL
    SELECT p.id, 2, 2, 'unread', jsonb_build_object('count', count(*))
    FROM people p JOIN public.notifications m ON m.user_id = p.id AND m.type = 'message' AND m.read_at IS NULL
     AND m.created_at BETWEEN now() - INTERVAL '14 days' AND now() - INTERVAL '3 hours'
    GROUP BY p.id
    UNION ALL
    SELECT p.id, 2, 3, 'applicants', jsonb_build_object('count', count(*), 'title', (array_agg(c.title ORDER BY a.created_at DESC))[1])
    FROM people p JOIN public.campaigns c ON c.business_user_id = p.id AND c.status = 'live'
    JOIN public.campaign_applications a ON a.campaign_id = c.id AND a.resolved_at IS NULL AND a.created_at > now() - INTERVAL '14 days'
    WHERE NOT p.creator GROUP BY p.id
    UNION ALL
    SELECT p.id, 3, 1, CASE WHEN s.days >= 2 THEN 'streak' ELSE 'star' END,
           jsonb_build_object('days', s.days, 'stars', (SELECT coalesce(sum(points), 0) FROM public.creator_stars x WHERE x.user_id = p.id AND x.revoked_at IS NULL))
    FROM people p CROSS JOIN LATERAL (SELECT public.creator_open_streak(p.id) AS days) s
    WHERE p.creator AND p.stars_on
      AND NOT EXISTS (SELECT 1 FROM public.creator_stars x WHERE x.user_id = p.id AND x.dedupe_key = 'open:' || p.today)
    UNION ALL
    SELECT p.id, 3, 2, 'viewed', jsonb_build_object('count', count(*))
    FROM people p JOIN public.creator_profile_views v ON v.creator_id = p.id AND v.last_viewed_at > now() - INTERVAL '3 days'
    WHERE p.creator GROUP BY p.id
    UNION ALL
    SELECT p.id, 3, 3, 'campaigns', jsonb_build_object('count', o.n)
    FROM people p CROSS JOIN LATERAL (
      SELECT count(*) AS n FROM public.campaigns c WHERE c.status = 'live' AND coalesce(c.applications_close_at, now()) >= now()
        AND NOT EXISTS (SELECT 1 FROM public.campaign_applications a WHERE a.campaign_id = c.id AND a.creator_user_id = p.id)) o
    WHERE p.creator AND o.n > 0
    UNION ALL
    SELECT p.id, 3, 4, 'verify', jsonb_build_object('stars', p.stars_on)
    FROM people p JOIN public.influencer_profiles ip ON ip.user_id = p.id
    WHERE p.creator AND NOT coalesce((SELECT st.proven FROM public.first_collab_standing(p.id) st), FALSE)
    UNION ALL
    SELECT p.id, 3, 5, 'portfolio', jsonb_build_object('count', w.n, 'stars', p.stars_on)
    FROM people p CROSS JOIN LATERAL (SELECT count(*) AS n FROM public.creator_portfolio_items i WHERE i.user_id = p.id) w
    WHERE p.creator AND w.n < 5
  ),
  scored AS (
    SELECT o.*, h.week, h.recent, h.ever,
           row_number() OVER (PARTITION BY o.id ORDER BY o.tier, CASE WHEN o.tier = 3 THEN h.week ELSE 0 END, o.rank) AS n
    FROM options o JOIN people p ON p.id = o.id
    CROSS JOIN LATERAL (
      SELECT count(*) FILTER (WHERE l.day > p.today - 7) AS week, count(*) FILTER (WHERE l.day > p.today - 3) AS recent, count(*) AS ever
      FROM public.nudge_log l WHERE l.user_id = o.id AND l.reason = o.reason) h
    WHERE p_user IS NOT NULL OR (
      -- Someone waiting is worth saying twice in three days, not every day.
      (o.reason LIKE 'collab%' OR o.tier = 3 OR h.recent < 2)
      AND (o.tier < 3 OR NOT p.just_here)
      AND (o.reason LIKE 'collab%' OR o.reason = 'request' OR NOT coalesce(p.ignoring, FALSE) OR p.today - p.last_day >= 3))
  ),
  ins AS (
    INSERT INTO public.nudge_log AS l (user_id, reason, variant, news)
    SELECT s.id, s.reason, (s.ever % 100)::SMALLINT, p_user IS NOT NULL FROM scored s WHERE s.n = 1 LIMIT p_limit
    ON CONFLICT DO NOTHING
    RETURNING l.id, l.user_id, l.reason, l.variant
  )
  SELECT ins.id, ins.user_id, ins.reason, ins.variant, s.detail
  FROM ins JOIN scored s ON s.id = ins.user_id AND s.n = 1;
$$;

-- Did they come back within two hours? Asked on every run, so none is missed.
CREATE OR REPLACE FUNCTION public.nudge_mark_returns()
RETURNS INT LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  WITH u AS (
    UPDATE public.nudge_log l SET returned_at = p.last_active_at
    FROM public.profiles p
    WHERE p.id = l.user_id AND l.returned_at IS NULL AND l.sent_at > now() - INTERVAL '3 hours'
      AND p.last_active_at > l.sent_at AND p.last_active_at <= l.sent_at + INTERVAL '2 hours'
    RETURNING 1
  ) SELECT count(*)::INT FROM u;
$$;

-- ── 7. The timer ───────────────────────────────────────────────────────────
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE OR REPLACE FUNCTION public.engage_tick()
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.nudge_settings%ROWTYPE;
BEGIN
  SELECT * INTO s FROM public.nudge_settings;
  IF s.base_url IS NULL THEN RETURN; END IF;
  IF s.mode = 'off' AND (SELECT mode FROM public.first_collab_settings) = 'off' THEN RETURN; END IF;
  PERFORM net.http_post(
    url := s.base_url || '/api/cron/engage', body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || s.token),
    timeout_milliseconds := 60000);
END;
$$;
SELECT cron.schedule('influnet-engage', '*/10 * * * *', 'SELECT public.engage_tick()');

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'first_collab_goal(bigint)', 'first_collab_standing(uuid)', 'first_collab_claim_offers(integer)', 'first_collab_start(uuid)',
    'first_collab_grant(uuid, integer)', 'first_collab_review(uuid, boolean, integer, text)', 'creator_open_streak(uuid)',
    'nudge_usual_hour(uuid)', 'first_collab_gap(public.first_collabs, date)', 'nudge_claim(integer, uuid)', 'nudge_mark_returns()', 'engage_tick()'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;

-- ── 8. Console ─────────────────────────────────────────────────────────────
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
    'broadcasts', 'leads', 'early_access', 'events', 'level_up', 'first_collab',
    'approvals', 'users', 'access', 'support', 'moderation', 'feedback',
    'report_builder', 'errors', 'otp',
    'team'
  ]::TEXT[];
$$;

CREATE OR REPLACE FUNCTION public.admin_first_collab_report(
  p_search TEXT DEFAULT NULL,
  p_filter TEXT DEFAULT NULL,  -- a status, or: help | proof | interested | pushed_back | unopened
  p_limit  INT DEFAULT 50,
  p_offset INT DEFAULT 0
)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_q TEXT := nullif(lower(btrim(coalesce(p_search, ''))), ''); v_result JSONB;
BEGIN
  IF NOT public.admin_has_permission('first_collab', 'view') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  WITH base AS (
    SELECT c.*, p.name, p.email, ip.username, coalesce(p.is_test_user, FALSE) AS is_test,
           e.opens, e.questions, e.laters, e.last_reason, e.last_at,
           h.id AS help_id, h.way AS help_way, h.phone AS help_phone, h.best_time AS help_time, h.reason AS help_reason, h.note AS help_note, h.created_at AS help_at, h.ticket_id,
           CASE WHEN c.status <> 'offered' THEN 'started' WHEN h.id IS NOT NULL THEN 'help'
                WHEN e.laters >= 2 THEN 'pushed_back' WHEN e.questions > 0 OR e.opens >= 2 THEN 'interested'
                WHEN c.seen_at IS NOT NULL THEN 'looked' ELSE 'unopened' END AS interest
    FROM public.first_collabs c
    JOIN public.profiles p ON p.id = c.user_id
    LEFT JOIN public.influencer_profiles ip ON ip.user_id = c.user_id
    LEFT JOIN public.first_collab_help h ON h.user_id = c.user_id AND h.status = 'open'
    CROSS JOIN LATERAL (
      SELECT count(*) FILTER (WHERE x.kind = 'open') AS opens, count(*) FILTER (WHERE x.kind = 'question') AS questions,
             count(*) FILTER (WHERE x.kind = 'later') AS laters, max(x.created_at) AS last_at,
             (array_agg(x.detail ORDER BY x.created_at DESC) FILTER (WHERE x.kind = 'later' AND x.detail IS NOT NULL))[1] AS last_reason
      FROM public.first_collab_events x WHERE x.user_id = c.user_id) e
  ), filtered AS (
    SELECT * FROM base
    WHERE (p_filter IS NULL OR status = p_filter OR interest = p_filter
           OR (p_filter = 'help' AND help_id IS NOT NULL) OR (p_filter = 'proof' AND proof_status = 'pending'))
      AND (v_q IS NULL OR lower(coalesce(name, '')) LIKE '%' || v_q || '%' OR lower(coalesce(email, '')) LIKE '%' || v_q || '%'
           OR lower(coalesce(username, '')) LIKE '%' || v_q || '%')
  ), counted AS (SELECT * FROM base WHERE NOT is_test)
  SELECT jsonb_build_object(
    'settings', (SELECT to_jsonb(s) - 'id' - 'updated_by' FROM public.first_collab_settings s),
    'nudges', (SELECT jsonb_build_object('mode', n.mode, 'last_run_at', n.last_run_at, 'last_result', n.last_result, 'timer_ready', n.base_url IS NOT NULL) FROM public.nudge_settings n),
    'funnel', (SELECT jsonb_build_object('offered', count(*), 'opened', count(*) FILTER (WHERE seen_at IS NOT NULL),
        'accepted', count(*) FILTER (WHERE accepted_at IS NOT NULL), 'planned', count(*) FILTER (WHERE idea IS NOT NULL),
        'posted', count(*) FILTER (WHERE posted_at IS NOT NULL), 'won', count(*) FILTER (WHERE status = 'won')) FROM counted),
    'waiting', (SELECT jsonb_build_object('help', count(*) FILTER (WHERE help_id IS NOT NULL), 'proof', count(*) FILTER (WHERE proof_status = 'pending'),
        'reward', count(*) FILTER (WHERE reward_manual)) FROM base),
    'interest', (SELECT coalesce(jsonb_object_agg(interest, n), '{}') FROM (SELECT interest, count(*) AS n FROM counted GROUP BY 1) x),
    'questions', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM (SELECT ev.detail AS key, count(*) AS n FROM public.first_collab_events ev JOIN counted b ON b.user_id = ev.user_id
        WHERE ev.kind = 'question' GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 8) x),
    'reasons', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM (SELECT coalesce(ev.detail, 'none') AS key, count(*) AS n FROM public.first_collab_events ev JOIN counted b ON b.user_id = ev.user_id
        WHERE ev.kind = 'later' GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 8) x),
    'sends', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM (SELECT reason, count(*) AS sent, count(opened_at) AS opened, count(coalesce(opened_at, returned_at)) AS returned
        FROM public.nudge_log WHERE sent_at > now() - INTERVAL '30 days' GROUP BY 1 ORDER BY 2 DESC, 1) x),
    'total', (SELECT count(*) FROM filtered),
    'rows', coalesce((SELECT jsonb_agg(to_jsonb(f) - 'reel_code' - 'handle_key' ORDER BY (f.proof_status = 'pending') DESC NULLS LAST, (f.help_id IS NOT NULL) DESC, f.offered_at DESC, f.id)
      FROM (SELECT * FROM filtered ORDER BY (proof_status = 'pending') DESC NULLS LAST, (help_id IS NOT NULL) DESC, offered_at DESC, id
            LIMIT least(greatest(coalesce(p_limit, 50), 1), 200) OFFSET greatest(coalesce(p_offset, 0), 0)) f), '[]')
  ) INTO v_result;
  RETURN v_result;
END;
$$;

-- One creator's path, newest first: what they looked at, asked and were sent.
CREATE OR REPLACE FUNCTION public.admin_first_collab_history(p_user UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.admin_has_permission('first_collab', 'view') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object('rows', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.at DESC) FROM (
    SELECT * FROM (
      SELECT kind, detail, created_at AS at, NULL::TIMESTAMPTZ AS opened_at, NULL::TIMESTAMPTZ AS returned_at FROM public.first_collab_events WHERE user_id = p_user
      UNION ALL SELECT 'sent', title, sent_at, opened_at, returned_at FROM public.nudge_log WHERE user_id = p_user) u
    ORDER BY at DESC LIMIT 200) x), '[]'));
END;
$$;

-- Find any creator, so the team can give one the collab by hand.
CREATE OR REPLACE FUNCTION public.admin_first_collab_people(p_search TEXT)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_q TEXT := nullif(lower(btrim(coalesce(p_search, ''), ' @')), '');
BEGIN
  IF NOT public.admin_has_permission('first_collab', 'manage') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object('rows', coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (
    SELECT p.id AS user_id, p.name, p.email, ip.username, coalesce(p.is_test_user, FALSE) AS is_test,
           EXISTS (SELECT 1 FROM public.first_collabs c WHERE c.user_id = p.id) AS has_collab
    FROM public.profiles p LEFT JOIN public.influencer_profiles ip ON ip.user_id = p.id
    WHERE p.role = 'influencer' AND v_q IS NOT NULL
      AND (strpos(lower(coalesce(p.name, '')), v_q) > 0 OR strpos(lower(coalesce(p.email, '')), v_q) > 0 OR strpos(lower(coalesce(ip.username, '')), v_q) > 0)
    ORDER BY (lower(ip.username) = v_q) DESC NULLS LAST, p.name LIMIT 8) x), '[]'));
END;
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY['admin_first_collab_report(text, text, integer, integer)', 'admin_first_collab_history(uuid)', 'admin_first_collab_people(text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END $$;
