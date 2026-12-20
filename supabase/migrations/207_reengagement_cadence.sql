-- Migration 207: a firmer re-engagement rhythm.
--
-- 142 built the dormant-account query with a 3 / 7 day ladder, a 72 h gap
-- between nudges and a 45 day cut-off. The founder wants it closer to a
-- daily-habit app: away 2+ days gets the first nudge, 5+ days the "come back"
-- ones, a nudge at most every 48 h, and the run only stops after 60 days away.
-- Only the defaults and the two windows inside the body change; the signal,
-- opt-out and everything else stay as 142 defined them. Nothing fires until the
-- scheduler secrets exist (docs/operations/REENGAGEMENT_NUDGES.md).

-- The signature's defaults change, so replace rather than alter.
DROP FUNCTION IF EXISTS public.nudge_candidates(INT, INT, INT);

CREATE OR REPLACE FUNCTION public.nudge_candidates(
  p_soft_days INT DEFAULT 2,
  p_hard_days INT DEFAULT 5,
  p_limit     INT DEFAULT 500
)
RETURNS TABLE (user_id UUID, reason TEXT, detail JSONB)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH dormant AS (
    SELECT p.id, p.last_active_at
    FROM public.profiles p
    WHERE p.nudges_opt_out = FALSE
      AND p.last_active_at IS NOT NULL
      AND p.last_active_at < now() - make_interval(days => p_soft_days)
      -- Stop nagging after a while: only nudge accounts seen within 60 days.
      AND p.last_active_at > now() - INTERVAL '60 days'
      -- Not if any nudge already went out in the last 48h.
      AND NOT EXISTS (
        SELECT 1 FROM public.notifications n
        WHERE n.user_id = p.id
          AND n.type = 'nudge'
          AND n.created_at > now() - INTERVAL '48 hours'
      )
  ),
  unread AS (
    SELECT d.id, count(*) AS c
    FROM dormant d
    JOIN public.notifications n
      ON n.user_id = d.id AND n.type = 'message' AND n.read_at IS NULL
    GROUP BY d.id
  ),
  turn AS (
    -- A live project whose last stage entry was posted by the OTHER party,
    -- i.e. the ball is in this user's court. Approximate but cheap.
    SELECT DISTINCT d.id
    FROM dormant d
    JOIN public.campaign_projects cp
      ON (cp.owner_user_id = d.id OR cp.counterparty_user_id = d.id)
     AND cp.status = 'active'
     AND cp.manually_deleted_at IS NULL
  ),
  new_camps AS (
    SELECT d.id, count(*) AS c
    FROM dormant d
    JOIN public.campaigns c
      ON c.status = 'live' AND c.created_at > d.last_active_at
    GROUP BY d.id
  )
  SELECT
    d.id,
    CASE
      WHEN u.c IS NOT NULL          THEN 'unread_messages'
      WHEN t.id IS NOT NULL         THEN 'your_turn'
      WHEN d.last_active_at < now() - make_interval(days => p_hard_days)
           AND nc.c IS NOT NULL     THEN 'new_campaigns'
      WHEN d.last_active_at < now() - make_interval(days => p_hard_days)
                                    THEN 'comeback'
      ELSE NULL
    END AS reason,
    jsonb_build_object(
      'unread', COALESCE(u.c, 0),
      'newCampaigns', COALESCE(nc.c, 0),
      'lastActiveAt', d.last_active_at
    ) AS detail
  FROM dormant d
  LEFT JOIN unread u     ON u.id = d.id
  LEFT JOIN turn t       ON t.id = d.id
  LEFT JOIN new_camps nc ON nc.id = d.id
  WHERE CASE
      WHEN u.c IS NOT NULL          THEN TRUE
      WHEN t.id IS NOT NULL         THEN TRUE
      WHEN d.last_active_at < now() - make_interval(days => p_hard_days) THEN TRUE
      ELSE FALSE
    END
  LIMIT p_limit;
$$;

-- Service role only — this reads across every user.
REVOKE EXECUTE ON FUNCTION public.nudge_candidates(INT, INT, INT) FROM PUBLIC, authenticated, anon;
