-- 292: reminders follow each person's own day, and ask twice before they ease off.
--
-- The owner, 2026-12-31: a morning is 6 for one person and 11 for another, and somebody
-- who ignores a reminder should hear a little more, not less. So:
--
--   * nudge_usual_hour() is now the hour they usually FIRST open Influnet, not the hour
--     they open it most.
--   * Somebody who let the first reminder pass and has not opened Influnet by their
--     evening gets a second, different one. Two a day is the most (nudge_settings.per_day).
--   * How long that goes on is nudgePace() in packages/core/src/nudge-pick.ts.
--
-- An older copy of the server keeps working on this: it writes slot 1 and stops at one.

-- ── 1. Settings ──────────────────────────────────────────────────────────────
ALTER TABLE public.nudge_settings
  ADD COLUMN IF NOT EXISTS per_day SMALLINT NOT NULL DEFAULT 2 CHECK (per_day BETWEEN 1 AND 2),
  ALTER COLUMN from_hour SET DEFAULT 6,
  ALTER COLUMN usual_hour SET DEFAULT 9;
-- Nobody hears at 6 unless 6 is when they get up: usual_hour is for people we do not know.
UPDATE public.nudge_settings SET from_hour = 6, usual_hour = 9 WHERE from_hour = 9 AND usual_hour = 18;

-- ── 2. A second one in a day ─────────────────────────────────────────────────
ALTER TABLE public.nudge_log ADD COLUMN IF NOT EXISTS slot SMALLINT NOT NULL DEFAULT 1 CHECK (slot IN (1, 2));
CREATE UNIQUE INDEX IF NOT EXISTS nudge_log_one_a_slot ON public.nudge_log (user_id, day, slot) WHERE NOT news;
DROP INDEX IF EXISTS public.nudge_log_one_a_day;
ALTER TABLE public.nudge_held ADD COLUMN IF NOT EXISTS slot SMALLINT NOT NULL DEFAULT 1 CHECK (slot IN (1, 2));
ALTER TABLE public.nudge_held DROP CONSTRAINT nudge_held_pkey, ADD PRIMARY KEY (user_id, day, slot);

CREATE OR REPLACE FUNCTION public.notify_claim(p_rows JSONB, p_seen UUID[] DEFAULT '{}')
RETURNS TABLE (id BIGINT, user_id UUID) LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
BEGIN
  INSERT INTO public.nudge_seen (user_id) SELECT DISTINCT u FROM unnest(p_seen) u
  ON CONFLICT (user_id) DO UPDATE SET at = now();
  INSERT INTO public.nudge_held (user_id, reason, subject, channel, slot)
  SELECT (r ->> 'user_id')::UUID, r ->> 'reason', r ->> 'subject', r ->> 'channel', coalesce((r ->> 'slot')::SMALLINT, 1)
  FROM jsonb_array_elements(p_rows) r WHERE (r ->> 'held')::BOOLEAN
  ON CONFLICT DO NOTHING;
  RETURN QUERY
  INSERT INTO public.nudge_log AS l (user_id, reason, variant, title, subject, detail, channel, news, slot)
  SELECT (r ->> 'user_id')::UUID, r ->> 'reason', (r ->> 'variant')::SMALLINT, r ->> 'title', r ->> 'subject', r -> 'detail', r ->> 'channel',
         coalesce((r ->> 'news')::BOOLEAN, FALSE), coalesce((r ->> 'slot')::SMALLINT, 1)
  FROM jsonb_array_elements(p_rows) r WHERE NOT coalesce((r ->> 'held')::BOOLEAN, FALSE)
  ON CONFLICT DO NOTHING
  RETURNING l.id, l.user_id;
END;
$$;

-- ── 3. Their own day ─────────────────────────────────────────────────────────
-- The hour they usually first open Influnet, from 3 days of use in the last 30. Before
-- 4 AM is still last night. NULL: not known yet.
CREATE OR REPLACE FUNCTION public.nudge_usual_hour(p_user UUID)
RETURNS INT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN count(*) >= 3 THEN (percentile_disc(0.5) WITHIN GROUP (ORDER BY d.first))::INT END
  FROM (
    SELECT (SELECT min(h) FROM generate_series(4, 23) h WHERE (bit_or(a.hours_bitmap) >> h) & 1 = 1) AS first
    FROM public.user_daily_activity a WHERE a.user_id = p_user AND a.day_ist > (now() AT TIME ZONE 'Asia/Kolkata')::DATE - 30
    GROUP BY a.day_ist
  ) d WHERE d.first IS NOT NULL;
$$;

-- The evening hour they are most often here, from 5 PM on. NULL: not known.
CREATE OR REPLACE FUNCTION public.nudge_evening_hour(p_user UUID)
RETURNS INT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT h FROM public.user_daily_activity a CROSS JOIN generate_series(17, 22) h
  WHERE a.user_id = p_user AND a.day_ist > (now() AT TIME ZONE 'Asia/Kolkata')::DATE - 30 AND (a.hours_bitmap >> h) & 1 = 1
  GROUP BY h HAVING count(DISTINCT a.day_ist) >= 3 ORDER BY count(DISTINCT a.day_ist) DESC, h LIMIT 1;
$$;

-- ── 4. The facts about each person ───────────────────────────────────────────
-- notify_people() is patched in place, as in 287: a piece that is not there exactly once
-- stops the migration.
-- An earlier file may have left its own in this session (it stopped the release of 2026-12-31).
DROP FUNCTION IF EXISTS pg_temp.change(TEXT, TEXT, TEXT);
CREATE FUNCTION pg_temp.change(p_fn TEXT, p_find TEXT, p_with TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE def TEXT := pg_get_functiondef(('public.' || p_fn)::regproc);
BEGIN
  IF (length(def) - length(replace(def, p_find, ''))) <> length(p_find) THEN
    RAISE EXCEPTION '%: expected exactly one "%"', p_fn, p_find;
  END IF;
  EXECUTE replace(def, p_find, p_with);
END;
$$;

SELECT pg_temp.change('notify_people', $f$public.nudge_usual_hour(p.id) AS usual, k.*,$f$,
  $w$public.nudge_usual_hour(p.id) AS usual, public.nudge_evening_hour(p.id) AS evening, k.*,$w$);

-- This older job leaned on the one-a-day index by its columns.
SELECT pg_temp.change('claim_instagram_verify_later', 'ON CONFLICT (user_id, day) WHERE NOT news', 'ON CONFLICT (user_id, day, slot) WHERE NOT news');

-- The second one is only looked at in the second half of the day; pickNudge() has the last word.
SELECT pg_temp.change('notify_people', $f$AND NOT EXISTS (SELECT 1 FROM public.nudge_log l WHERE l.user_id = p.id AND l.day = k.today)
            AND NOT EXISTS (SELECT 1 FROM public.nudge_held h WHERE h.user_id = p.id AND h.day = k.today)$f$,
  $w$AND (SELECT count(*) FROM (SELECT 1 FROM public.nudge_log l WHERE l.user_id = p.id AND l.day = k.today
                                 UNION ALL SELECT 1 FROM public.nudge_held h WHERE h.user_id = p.id AND h.day = k.today) x) < CASE WHEN k.hour >= 15 THEN n.per_day ELSE 1 END$w$);

SELECT pg_temp.change('notify_people', $f$'usual_hour', p.usual,$f$, $w$'usual_hour', p.usual, 'evening_hour', p.evening,
    'sent_today', (SELECT coalesce(jsonb_agg(x.sent_at ORDER BY x.sent_at), '[]') FROM (SELECT l.sent_at FROM public.nudge_log l WHERE l.user_id = p.id AND l.day = p.today
                     UNION ALL SELECT h.sent_at FROM public.nudge_held h WHERE h.user_id = p.id AND h.day = p.today) x),
    -- A broadcast or a live notice, apart from the reminders themselves.
    'heard_today', EXISTS (SELECT 1 FROM public.broadcast_deliveries d WHERE d.user_id = p.id AND d.channel IN ('push', 'email')
                             AND ((d.status IN ('sent', 'delivered') AND d.sent_at >= p.midnight) OR (d.status IN ('queued', 'deferred', 'sending') AND d.created_at >= p.midnight)))
                   OR EXISTS (SELECT 1 FROM public.notifications m WHERE m.user_id = p.id AND m.created_at >= p.midnight AND m.type NOT IN ('profile_view', 'nudge')),$w$);

-- Two new things to say. "Good morning", "ends tonight" and "we will send fewer" are
-- worked out from the rest by the server, like whose step it is in a project.
SELECT pg_temp.change('notify_people', $f$SELECT p.id, 'share_link', NULL, '{}'::JSONB$f$, $w$SELECT p.id, 'away', NULL,
           jsonb_build_object('days', p.today - (p.last_active_at AT TIME ZONE 'Asia/Kolkata')::DATE,
             'count', (SELECT count(*) FROM public.creator_profile_views v WHERE v.creator_id = p.id AND v.last_viewed_at > p.last_active_at))
    FROM creators p WHERE p.last_active_at < now() - INTERVAL '3 days'
    UNION ALL
    -- For the deals they find themselves: any creator who can take a request and has no project running.
    SELECT p.id, 'one_place', NULL, '{}'::JSONB
    FROM creators p WHERE NOT p.locked
      AND EXISTS (SELECT 1 FROM public.influencer_profiles u WHERE u.user_id = p.id AND u.username IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM public.campaign_projects x WHERE p.id IN (x.owner_user_id, x.counterparty_user_id) AND x.status = 'active' AND x.manually_deleted_at IS NULL)
    UNION ALL
    SELECT p.id, 'share_link', NULL, '{}'::JSONB$w$);

-- ── 5. What came of it ───────────────────────────────────────────────────────
SELECT pg_temp.change('nudge_goal_met', $f$WHEN p_reason = 'share_link' THEN$f$, $w$WHEN p_reason IN ('share_link', 'one_place') THEN$w$);

-- For the ones that only ask people to come back, coming back is the goal.
CREATE OR REPLACE FUNCTION public.nudge_mark_goals()
RETURNS INT LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  WITH habit AS (SELECT ARRAY['viewed', 'streak', 'star', 'morning', 'streak_tonight', 'away', 'quieter'] AS keys),
  u AS (
    UPDATE public.nudge_log l SET acted_at = now() FROM habit
    WHERE l.acted_at IS NULL AND l.sent_at > now() - INTERVAL '3 days'
      AND CASE WHEN l.reason = ANY (habit.keys) THEN l.returned_at IS NOT NULL ELSE public.nudge_goal_met(l.reason, l.user_id, l.subject, l.sent_at) END
    RETURNING 1
  ), h AS (
    UPDATE public.nudge_held l SET acted_at = now() FROM habit
    WHERE l.acted_at IS NULL AND l.sent_at > now() - INTERVAL '3 days'
      AND CASE WHEN l.reason = ANY (habit.keys) THEN l.returned_at IS NOT NULL ELSE public.nudge_goal_met(l.reason, l.user_id, l.subject, l.sent_at) END
  ) SELECT count(*)::INT FROM u;
$$;

SELECT pg_temp.change('admin_reminders_report', $f$'usual_hour', n.usual_hour,$f$, $w$'usual_hour', n.usual_hour, 'per_day', n.per_day,$w$);

-- Test accounts can get the new ones straight away. Real people only when a super admin says so.
INSERT INTO public.nudge_kinds (key, mode)
SELECT k, 'test' FROM unnest(ARRAY['morning', 'streak_tonight', 'away', 'one_place', 'quieter']) k
ON CONFLICT DO NOTHING;

REVOKE ALL ON FUNCTION public.nudge_evening_hour(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nudge_evening_hour(UUID) TO service_role;
SELECT public.mcp_reader_sync();
