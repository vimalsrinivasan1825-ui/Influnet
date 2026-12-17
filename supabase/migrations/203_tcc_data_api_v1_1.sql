-- Migration 203: TCC Data API 1.1 (docs/integrations/tcc/TCC_API_V1_1_BUILD.md).
--
-- Read only, like 202. Adds what TCC's Overview needs and the customer list
-- can't give: deleted accounts as stubs, when a Pro run started and ended, and
-- daily counts (sign-ups, deletions, active users, Pro bought, lapsed, renewed,
-- money). Every function is SECURITY DEFINER and granted to service_role only.
--
-- Pro is a 30-day pass bought as a one-off Razorpay order (lib/payments/
-- subscription.ts, PRO_PERIOD_DAYS). pro_orders (migration 155) keeps one row
-- per order. A "run" is a chain of paid orders, each bought before the previous
-- one's 30 days ran out: its first order is a start, the rest are renewals, and
-- it lapses 30 days after its last order.

-- ── Pro runs per user ───────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.tcc_pro_runs()
RETURNS TABLE (user_id UUID, started_at TIMESTAMPTZ, last_paid_at TIMESTAMPTZ, access_until TIMESTAMPTZ)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH paid AS (
    SELECT o.user_id, o.paid_at,
           lag(o.paid_at) OVER (PARTITION BY o.user_id ORDER BY o.paid_at) AS prev
    FROM public.pro_orders o
    WHERE o.status = 'paid' AND o.user_id IS NOT NULL AND o.paid_at IS NOT NULL
  ),
  numbered AS (
    SELECT p.user_id, p.paid_at,
           sum(CASE WHEN p.prev IS NULL OR p.paid_at > p.prev + interval '30 days' THEN 1 ELSE 0 END)
             OVER (PARTITION BY p.user_id ORDER BY p.paid_at) AS run
    FROM paid p
  )
  SELECT n.user_id, min(n.paid_at), max(n.paid_at), max(n.paid_at) + interval '30 days'
  FROM numbered n
  GROUP BY n.user_id, n.run;
$$;

-- ── Plan dates for the customer record ──────────────────────────────────────
-- started_at: first order of the latest run. cancelled_at: when the latest run
-- ran out, for someone no longer Pro.
CREATE OR REPLACE FUNCTION public.tcc_plan_dates(p_ids UUID[])
RETURNS TABLE (user_id UUID, started_at TIMESTAMPTZ, cancelled_at TIMESTAMPTZ)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT DISTINCT ON (r.user_id)
         r.user_id,
         r.started_at,
         CASE WHEN public.current_tier(r.user_id) = 'pro' THEN NULL
              WHEN r.access_until <= now() THEN r.access_until
              -- Ended early (refund, admin): when the subscription row last changed.
              ELSE COALESCE((SELECT s.updated_at FROM public.subscriptions s WHERE s.user_id = r.user_id), r.access_until) END
  FROM public.tcc_pro_runs() r
  WHERE r.user_id = ANY (p_ids)
  ORDER BY r.user_id, r.started_at DESC;
$$;

-- ── Deleted accounts as stubs, keyset paged like tcc_customer_facts ─────────
-- No name, phone or email is kept for them (migration 153), and none is sent.
CREATE OR REPLACE FUNCTION public.tcc_deleted_facts(
  p_id               UUID        DEFAULT NULL,
  p_updated_since    TIMESTAMPTZ DEFAULT NULL,
  p_after_updated_at TIMESTAMPTZ DEFAULT NULL,
  p_after_id         UUID        DEFAULT NULL,
  p_limit            INTEGER     DEFAULT 200
)
RETURNS SETOF JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'id', d.user_id,
    'role', d.role,
    'updated_at', d.stamp,
    'deleted_at', d.deleted_at,
    'registered_at', d.signed_up_at,
    'last_active_at', d.last_active_at,
    'city', d.city
  )
  FROM (
    SELECT da.*, date_trunc('milliseconds', da.deleted_at) AS stamp
    FROM public.deleted_accounts da
    WHERE da.role IN ('influencer', 'business_owner')
  ) d
  WHERE (p_id IS NULL OR d.user_id = p_id)
    AND (p_updated_since IS NULL OR d.stamp >= p_updated_since)
    AND (p_after_updated_at IS NULL OR (d.stamp, d.user_id) > (p_after_updated_at, p_after_id))
  ORDER BY d.stamp, d.user_id
  LIMIT LEAST(GREATEST(p_limit, 1), 501);
$$;

-- ── Daily counts, by India day, every day in the range ──────────────────────
CREATE OR REPLACE FUNCTION public.tcc_daily_stats(p_from DATE, p_to DATE)
RETURNS TABLE (
  day DATE, signups INTEGER, deletions INTEGER, active_users INTEGER,
  premium_started INTEGER, premium_cancelled INTEGER, renewals INTEGER, revenue_paise BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH days AS (
    SELECT g::date AS day FROM generate_series(p_from, p_to, interval '1 day') g
  ),
  -- Real accounts only: the same test fixtures tcc_eligible() leaves out.
  people AS (
    SELECT p.id, p.created_at
    FROM public.profiles p
    LEFT JOIN public.business_profiles bp ON bp.user_id = p.id AND p.role = 'business_owner'
    LEFT JOIN public.influencer_profiles ip ON ip.user_id = p.id AND p.role = 'influencer'
    WHERE p.role IN ('influencer', 'business_owner')
      AND lower(COALESCE(p.email, '')) NOT LIKE '%@influnet-audit.test'
      AND lower(COALESCE(p.email, '')) NOT LIKE '%@test.influnet.com'
      AND lower(COALESCE(p.email, '')) NOT IN ('qa.creator@influnet.io', 'qa.business@influnet.io')
      AND COALESCE(lower(ip.username), lower(bp.username), '') NOT IN ('qacreator', 'qabusiness')
      AND NOT EXISTS (SELECT 1 FROM public.tcc_excluded_accounts x WHERE x.user_id = p.id)
  ),
  ist AS (SELECT 'Asia/Kolkata'::text AS tz),
  signed AS (
    SELECT (pe.created_at AT TIME ZONE (SELECT tz FROM ist))::date AS day, count(*) AS n FROM people pe GROUP BY 1
    UNION ALL
    -- Deleted accounts still signed up on the day they did.
    SELECT (da.signed_up_at AT TIME ZONE (SELECT tz FROM ist))::date, count(*)
    FROM public.deleted_accounts da
    WHERE da.role IN ('influencer', 'business_owner') AND da.signed_up_at IS NOT NULL
    GROUP BY 1
  ),
  deleted AS (
    SELECT (da.deleted_at AT TIME ZONE (SELECT tz FROM ist))::date AS day, count(*) AS n
    FROM public.deleted_accounts da
    WHERE da.role IN ('influencer', 'business_owner')
    GROUP BY 1
  ),
  active AS (
    SELECT u.day_ist AS day, count(DISTINCT u.user_id) AS n
    FROM public.user_daily_activity u
    WHERE u.day_ist BETWEEN p_from AND p_to AND u.user_id IN (SELECT id FROM people)
    GROUP BY 1
  ),
  runs AS (SELECT * FROM public.tcc_pro_runs()),
  orders AS (
    SELECT o.user_id, o.paid_at, o.amount_paise, o.is_renewal,
           (o.paid_at AT TIME ZONE (SELECT tz FROM ist))::date AS day,
           r.user_id IS NOT NULL AS first_of_run
    FROM public.pro_orders o
    LEFT JOIN runs r ON r.user_id = o.user_id AND r.started_at = o.paid_at
    WHERE o.status = 'paid' AND o.paid_at IS NOT NULL
  ),
  bought AS (
    SELECT o.day,
           -- An order whose account was deleted has lost its user: fall back to its own flag.
           count(*) FILTER (WHERE CASE WHEN o.user_id IS NULL THEN NOT o.is_renewal ELSE o.first_of_run END) AS started,
           count(*) FILTER (WHERE CASE WHEN o.user_id IS NULL THEN o.is_renewal ELSE NOT o.first_of_run END) AS renewed,
           sum(o.amount_paise) AS paise
    FROM orders o
    GROUP BY 1
  ),
  lapsed AS (
    SELECT (r.access_until AT TIME ZONE (SELECT tz FROM ist))::date AS day, count(*) AS n
    FROM runs r
    WHERE r.access_until <= now()
    GROUP BY 1
  )
  SELECT d.day,
         COALESCE((SELECT sum(s.n) FROM signed s WHERE s.day = d.day), 0)::INTEGER,
         COALESCE((SELECT x.n FROM deleted x WHERE x.day = d.day), 0)::INTEGER,
         COALESCE((SELECT a.n FROM active a WHERE a.day = d.day), 0)::INTEGER,
         COALESCE(b.started, 0)::INTEGER,
         COALESCE((SELECT l.n FROM lapsed l WHERE l.day = d.day), 0)::INTEGER,
         COALESCE(b.renewed, 0)::INTEGER,
         COALESCE(b.paise, 0)::BIGINT
  FROM days d
  LEFT JOIN bought b ON b.day = d.day
  ORDER BY d.day;
$$;

-- First India day with any account, for /meta stats_since.
CREATE OR REPLACE FUNCTION public.tcc_stats_since()
RETURNS DATE
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT (LEAST(
    (SELECT min(p.created_at) FROM public.profiles p WHERE p.role IN ('influencer', 'business_owner')),
    (SELECT min(da.signed_up_at) FROM public.deleted_accounts da)
  ) AT TIME ZONE 'Asia/Kolkata')::date;
$$;

REVOKE ALL ON FUNCTION public.tcc_pro_runs() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tcc_plan_dates(UUID[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tcc_deleted_facts(UUID, TIMESTAMPTZ, TIMESTAMPTZ, UUID, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tcc_daily_stats(DATE, DATE) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tcc_stats_since() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tcc_plan_dates(UUID[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.tcc_deleted_facts(UUID, TIMESTAMPTZ, TIMESTAMPTZ, UUID, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.tcc_daily_stats(DATE, DATE) TO service_role;
GRANT EXECUTE ON FUNCTION public.tcc_stats_since() TO service_role;

NOTIFY pgrst, 'reload schema';
