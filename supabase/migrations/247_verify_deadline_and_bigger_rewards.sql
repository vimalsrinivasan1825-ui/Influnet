-- 247: a deadline for verifying Instagram, bigger rewards, and a badge that follows the account.
--
-- A locked creator (short signup, or somebody else proved their name) gets a number of
-- days to verify. After that the account is FLAGGED: they are told so, and the console
-- lists them. Nothing is deleted, and nothing new is refused; the lock already refuses.
-- Flagged is worked out from the date, never stored, so it ends the moment they verify.

-- ── 1. The deadline ───────────────────────────────────────────────────────
ALTER TABLE public.app_card_settings
  ADD COLUMN IF NOT EXISTS verify_days INT NOT NULL DEFAULT 7 CHECK (verify_days BETWEEN 1 AND 60);
ALTER TABLE public.creator_setup
  -- They let go of a verified Instagram, so the days start again.
  ADD COLUMN IF NOT EXISTS verify_from TIMESTAMPTZ;

-- No row for anyone who is not locked.
CREATE OR REPLACE FUNCTION public.instagram_deadline(p_user UUID)
RETURNS TABLE (due_on DATE, days_left INT, flagged BOOLEAN) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT x.due_on, greatest(0, x.due_on - x.today), x.today > x.due_on
  FROM (SELECT (greatest(c.created_at, c.lost_at, c.verify_from) AT TIME ZONE 'Asia/Kolkata')::DATE + s.verify_days AS due_on,
               (now() AT TIME ZONE 'Asia/Kolkata')::DATE AS today
        FROM public.creator_setup c CROSS JOIN public.app_card_settings s
        WHERE c.user_id = p_user AND public.instagram_locked(p_user)) x;
$$;

-- ── 2. Changing a verified Instagram ──────────────────────────────────────
-- The Verified badge was granted for the old account. Without this it stayed on the
-- profile next to whatever name was typed next. A trigger, because several routes end here.
CREATE OR REPLACE FUNCTION public.instagram_let_go()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.has_verified_instagram_ownership(OLD.user_id) THEN RETURN NULL; END IF;
  UPDATE public.creator_setup SET verify_from = now() WHERE user_id = OLD.user_id;
  UPDATE public.profiles SET verification_status = 'unverified'
    WHERE id = OLD.user_id AND role = 'influencer' AND verification_status = 'verified';
  UPDATE public.influencer_profiles SET is_verified = FALSE WHERE user_id = OLD.user_id AND is_verified;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS social_claims_let_go ON public.social_account_claims;
CREATE TRIGGER social_claims_let_go AFTER DELETE ON public.social_account_claims
  FOR EACH ROW WHEN (OLD.platform = 'instagram' AND OLD.status = 'verified') EXECUTE FUNCTION public.instagram_let_go();

-- ── 3. Bigger rewards: 10 for what brands search by, 5 for the rest ───────
CREATE OR REPLACE FUNCTION public.creator_setup_items(p_user UUID)
RETURNS TABLE (key TEXT, done BOOLEAN, stars SMALLINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT v.key, coalesce(v.done, FALSE), v.stars::SMALLINT
  FROM public.influencer_profiles ip
  CROSS JOIN LATERAL (VALUES
    ('price',     ip.pricing_min > 0 OR btrim(coalesce(ip.price_range, '')) <> '', 10),
    ('work',      coalesce(jsonb_typeof(ip.niche) = 'array' AND ip.niche <> '[]'::jsonb, FALSE)
                  AND coalesce(jsonb_typeof(ip.collab_types) = 'array' AND ip.collab_types <> '[]'::jsonb, FALSE), 10),
    ('place',     btrim(coalesce(ip.city, '')) <> '' OR btrim(coalesce(ip.state, '')) <> '', 10),
    ('about',     char_length(btrim(coalesce(ip.bio, ''))) >= 20, 5),
    ('languages', coalesce(jsonb_typeof(ip.languages) = 'array' AND ip.languages <> '[]'::jsonb, FALSE)
                  AND btrim(coalesce(ip.gender, '')) <> '', 5),
    ('photo',     btrim(coalesce(ip.avatar_url, '')) <> '', 5)
  ) AS v(key, done, stars)
  WHERE ip.user_id = p_user;
$$;

-- ── 4. What the app reads. As in 246, plus the deadline ───────────────────
CREATE OR REPLACE FUNCTION public.creator_setup_state(p_user UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'short', coalesce(c.short, FALSE),
    'locked', public.instagram_locked(p_user),
    'verified', public.has_verified_instagram_ownership(p_user),
    'handle', ip.instagram_handle,
    'lost_handle', CASE WHEN public.instagram_locked(p_user) THEN c.lost_handle END,
    'days_left', (SELECT d.days_left FROM public.instagram_deadline(p_user) d),
    'flagged', coalesce((SELECT d.flagged FROM public.instagram_deadline(p_user) d), FALSE),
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

-- ── 5. The console: as in 245, plus who is flagged ────────────────────────
CREATE OR REPLACE FUNCTION public.admin_app_cards_report(p_from DATE, p_to DATE)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v JSONB;
BEGIN
  IF NOT public.admin_has_permission('broadcasts', 'view') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  WITH views AS (
    SELECT v.* FROM public.app_card_views v JOIN public.profiles p ON p.id = v.user_id AND NOT coalesce(p.is_test_user, FALSE)
    WHERE (v.shown_at AT TIME ZONE 'Asia/Kolkata')::DATE BETWEEN p_from AND p_to
  ), per AS (
    SELECT card_id, count(*) AS shown, count(DISTINCT user_id) AS people, count(tapped_at) AS tapped FROM views GROUP BY card_id
  ), did AS (
    SELECT w.card_id, count(*) AS done
    FROM (SELECT DISTINCT card_id, user_id FROM views) w JOIN public.app_cards c ON c.id = w.card_id AND c.need IS NOT NULL
    WHERE NOT public.app_need_open(w.user_id, c.need) GROUP BY w.card_id
  ), joined AS (
    SELECT p.id, coalesce(c.short, FALSE) AS short, public.has_verified_instagram_ownership(p.id) AS verified
    FROM public.profiles p LEFT JOIN public.creator_setup c ON c.user_id = p.id
    WHERE p.role = 'influencer' AND NOT coalesce(p.is_test_user, FALSE)
      AND (p.created_at AT TIME ZONE 'Asia/Kolkata')::DATE BETWEEN p_from AND p_to
  )
  SELECT jsonb_build_object(
    'settings', (SELECT to_jsonb(s) - 'id' - 'updated_by' FROM public.app_card_settings s),
    -- NULL = no row, so the server's own default applies.
    'short_signup', (SELECT enabled FROM public.feature_flags WHERE key = 'short_signup'),
    'cards', (SELECT coalesce(jsonb_agg(to_jsonb(c) - 'created_by' || jsonb_build_object('shown', coalesce(per.shown, 0), 'people', coalesce(per.people, 0),
                'tapped', coalesce(per.tapped, 0), 'done', CASE WHEN c.need IS NULL THEN NULL ELSE coalesce(did.done, 0) END) ORDER BY c.active DESC, c.priority DESC, c.created_at), '[]'::jsonb)
              FROM public.app_cards c LEFT JOIN per ON per.card_id = c.id LEFT JOIN did ON did.card_id = c.id),
    -- Everyone past the deadline today, whatever dates are chosen above.
    'flagged', (SELECT jsonb_build_object('total', count(*), 'rows', coalesce(jsonb_agg(to_jsonb(f) ORDER BY f.due_on) FILTER (WHERE f.n <= 50), '[]'::jsonb))
                FROM (SELECT p.id, ip.username, ip.instagram_handle, d.due_on, row_number() OVER (ORDER BY d.due_on) AS n
                      FROM public.creator_setup c JOIN public.profiles p ON p.id = c.user_id AND NOT coalesce(p.is_test_user, FALSE)
                      JOIN public.influencer_profiles ip ON ip.user_id = c.user_id CROSS JOIN LATERAL public.instagram_deadline(c.user_id) d
                      WHERE d.flagged) f),
    'signup', jsonb_build_object(
      -- Confirmed their phone and never finished. Kept for 60 days only.
      'left', (SELECT count(*) FROM public.signup_starts WHERE role = 'influencer' AND (updated_at AT TIME ZONE 'Asia/Kolkata')::DATE BETWEEN p_from AND p_to),
      'accounts', (SELECT count(*) FROM joined), 'verified', (SELECT count(*) FROM joined WHERE verified),
      'short_accounts', (SELECT count(*) FROM joined WHERE short), 'short_verified', (SELECT count(*) FROM joined WHERE short AND verified),
      'items', (SELECT coalesce(jsonb_object_agg(x.key, x.n), '{}'::jsonb) FROM (
          SELECT i.key, count(*) FILTER (WHERE i.done) AS n FROM joined j CROSS JOIN LATERAL public.creator_setup_items(j.id) i WHERE j.short GROUP BY i.key) x))
  ) INTO v;
  RETURN v;
END;
$$;

-- ── 6. Daily reminders: as in 245, but `verify` says how many days are left ─
CREATE OR REPLACE FUNCTION public.nudge_claim(p_limit INT DEFAULT 200, p_user UUID DEFAULT NULL)
RETURNS TABLE (id BIGINT, user_id UUID, reason TEXT, variant SMALLINT, detail JSONB)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  WITH clock AS (
    SELECT (now() AT TIME ZONE 'Asia/Kolkata')::DATE AS today, extract(hour FROM now() AT TIME ZONE 'Asia/Kolkata')::INT AS hour,
           public.level_up_enabled() AS stars_on
  ),
  people AS (
    SELECT p.id, p.role = 'influencer' AS creator, public.instagram_locked(p.id) AS locked, k.today, k.stars_on,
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
            -- One push a day in total: a broadcast today is today's push.
            AND NOT EXISTS (SELECT 1 FROM public.broadcast_deliveries bd
                             WHERE bd.user_id = p.id AND bd.channel = 'push' AND bd.status IN ('sent', 'delivered')
                               AND bd.sent_at >= k.today::TIMESTAMP AT TIME ZONE 'Asia/Kolkata')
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
    WHERE p.creator AND NOT p.locked AND o.n > 0
    UNION ALL
    -- Locked out until they verify, so it matters as much as someone waiting.
    SELECT p.id, CASE WHEN p.locked THEN 2 ELSE 3 END, CASE WHEN p.locked THEN 0 ELSE 4 END, 'verify', jsonb_build_object('stars', p.stars_on, 'locked', p.locked, 'handle', ip.instagram_handle, 'days_left', d.days_left, 'flagged', d.flagged)
    FROM people p JOIN public.influencer_profiles ip ON ip.user_id = p.id LEFT JOIN LATERAL public.instagram_deadline(p.id) d ON TRUE
    WHERE p.creator AND NOT coalesce((SELECT st.proven FROM public.first_collab_standing(p.id) st), FALSE)
    UNION ALL
    SELECT p.id, 3, 5, 'portfolio', jsonb_build_object('count', w.n, 'stars', p.stars_on)
    FROM people p CROSS JOIN LATERAL (SELECT count(*) AS n FROM public.creator_portfolio_items i WHERE i.user_id = p.id) w
    WHERE p.creator AND w.n < 5
    UNION ALL
    SELECT p.id, 3, 2, 'setup', jsonb_build_object('count', count(*), 'item', (array_agg(i.key ORDER BY i.stars DESC, i.key))[1], 'stars', CASE WHEN p.stars_on THEN sum(i.stars) FILTER (WHERE NOT i.key = ANY (coalesce(c.had, '{}'))) END)
    FROM people p CROSS JOIN LATERAL public.creator_setup_items(p.id) i LEFT JOIN public.creator_setup c ON c.user_id = p.id
    WHERE p.creator AND NOT i.done GROUP BY p.id, p.stars_on
  ),
  scored AS (
    SELECT o.*, h.week, h.recent, h.ever,
           row_number() OVER (PARTITION BY o.id ORDER BY o.tier, CASE WHEN o.tier = 3 THEN h.week ELSE 0 END, o.rank) AS n
    FROM options o JOIN people p ON p.id = o.id
    CROSS JOIN LATERAL (
      SELECT count(*) FILTER (WHERE l.day > p.today - 7) AS week, count(*) FILTER (WHERE l.day > p.today - 3) AS recent, count(*) AS ever
      FROM public.nudge_log l WHERE l.user_id = o.id AND l.reason = o.reason) h
    WHERE p_user IS NOT NULL OR (
      -- Someone waiting is worth saying twice in three days, not every day. Verifying is
      -- said every day until its deadline, then like the rest.
      (o.reason LIKE 'collab%' OR o.tier = 3 OR h.recent < 2 OR (o.reason = 'verify' AND NOT coalesce((o.detail->>'flagged')::BOOLEAN, TRUE)))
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

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY['instagram_deadline(UUID)', 'instagram_let_go()', 'creator_setup_items(UUID)', 'creator_setup_state(UUID)', 'nudge_claim(INT, UUID)']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END;
$$;
