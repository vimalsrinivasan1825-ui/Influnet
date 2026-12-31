-- 281: reports know that Pro can be bought for a year.
--
-- Monthly revenue was "people on Pro x the price", which reads a Rs 999 year as
-- Rs 999 every month. It is now what each person really paid, spread over the
-- months it covers. Money received is unchanged: a payment counts in full on the
-- day it arrived.

-- ── 1. What a payment is worth per month ───────────────────────────────────
-- 30 days is one month, 365 days is twelve. Anything under a month counts whole.
CREATE OR REPLACE FUNCTION public.pro_monthly_paise(p_paise BIGINT, p_days INT)
RETURNS BIGINT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT round(p_paise / greatest(1, round(coalesce(p_days, 30) / 30.4375)))::BIGINT;
$$;

-- What this person's plan brings in per month now: the newest payment that still
-- covers today. A plan given free is 0. A store subscription, whose price we are
-- not told, counts at the normal price.
CREATE OR REPLACE FUNCTION public.pro_plan_monthly_paise(p_user UUID)
RETURNS BIGINT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    (SELECT public.pro_monthly_paise(x.paise, x.days) FROM (
        SELECT o.amount_paise::BIGINT AS paise, o.period_days AS days, o.paid_at AS at
          FROM public.pro_orders o
         WHERE o.user_id = p_user AND o.status = 'paid'
           AND (NOT s.manual OR o.paid_at + make_interval(days => o.period_days) > now())
        UNION ALL
        SELECT m.amount_paise, coalesce(m.period_days, greatest(1, (m.pro_until AT TIME ZONE 'Asia/Kolkata')::DATE - m.paid_on)),
               greatest(m.created_at, (m.paid_on::TIMESTAMP AT TIME ZONE 'Asia/Kolkata'))
          FROM public.manual_payments m
         WHERE m.user_id = p_user AND m.purpose = 'pro' AND m.voided_at IS NULL AND m.pro_until > now()
      ) x ORDER BY x.at DESC LIMIT 1),
    CASE WHEN s.manual THEN 0
         ELSE (SELECT public.pro_monthly_paise(b.pro_price_paise, b.pro_period_days) FROM public.billing_settings b WHERE b.id) END)
  FROM public.subscriptions s WHERE s.user_id = p_user;
$$;

-- ── 2. pro_income: as in 249, with how long each payment lasts ─────────────
CREATE OR REPLACE VIEW public.pro_income AS
  SELECT user_id, amount_paise::BIGINT AS amount_paise, paid_at, is_renewal, period_days
  FROM public.pro_orders
  WHERE status = 'paid'
  UNION ALL
  SELECT mp.user_id, mp.amount_paise,
         -- paid_on is a date in India; midday keeps it on that day.
         ((mp.paid_on + TIME '12:00') AT TIME ZONE 'Asia/Kolkata'),
         mp.user_id IS NOT NULL AND (
           EXISTS (SELECT 1 FROM public.pro_orders po
                   WHERE po.user_id = mp.user_id AND po.status = 'paid'
                     AND (po.paid_at AT TIME ZONE 'Asia/Kolkata')::DATE < mp.paid_on)
           OR EXISTS (SELECT 1 FROM public.manual_payments e
                      WHERE e.user_id = mp.user_id AND e.purpose = 'pro' AND e.voided_at IS NULL
                        AND (e.paid_on, e.created_at, e.id) < (mp.paid_on, mp.created_at, mp.id))),
         CASE WHEN mp.period_days IS NOT NULL THEN mp.period_days
              WHEN mp.pro_until IS NULL THEN 30
              ELSE greatest(1, (mp.pro_until AT TIME ZONE 'Asia/Kolkata')::DATE - mp.paid_on) END
  FROM public.manual_payments mp
  WHERE mp.purpose = 'pro' AND mp.voided_at IS NULL;
REVOKE ALL ON public.pro_income FROM PUBLIC, anon, authenticated;

-- ── 3. admin_founder_dashboard: copied from 249, monthly revenue as above ───
CREATE OR REPLACE FUNCTION public.admin_founder_dashboard(p_from DATE, p_to DATE)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_from  TIMESTAMPTZ := (coalesce(p_from, current_date - 29)::timestamp AT TIME ZONE 'Asia/Kolkata');
  v_to    TIMESTAMPTZ := ((coalesce(p_to, current_date) + 1)::timestamp AT TIME ZONE 'Asia/Kolkata');
  v_len   INTERVAL;
  v_today DATE := (now() AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_result JSONB;
BEGIN
  IF NOT public.admin_has_permission('founder', 'view') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF v_to - v_from > INTERVAL '367 days' THEN
    RAISE EXCEPTION 'range too large';
  END IF;
  v_len := v_to - v_from;

  SELECT jsonb_build_object(
    'range', jsonb_build_object('from', (v_from AT TIME ZONE 'Asia/Kolkata')::DATE,
                                'to', ((v_to - INTERVAL '1 second') AT TIME ZONE 'Asia/Kolkata')::DATE),
    'current',  public.admin_period_kpis(v_from, v_to),
    'previous', public.admin_period_kpis(v_from - v_len, v_from),
    'totals', jsonb_build_object(
      'users',        (SELECT count(*) FROM public.profiles WHERE NOT is_test_user AND role <> 'admin'),
      'creators',     (SELECT count(*) FROM public.profiles WHERE NOT is_test_user AND role = 'influencer'),
      'businesses',   (SELECT count(*) FROM public.profiles WHERE NOT is_test_user AND role = 'business_owner'),
      'verified_creators', (SELECT count(*) FROM public.profiles WHERE NOT is_test_user AND role = 'influencer' AND verification_status = 'verified'),
      'approved_businesses', (SELECT count(*) FROM public.business_profiles WHERE approval_status = 'approved'),
      'pending_approvals', (SELECT count(*) FROM public.business_profiles WHERE approval_status = 'pending_review'),
      'pending_verifications', (SELECT count(*) FROM public.profiles WHERE NOT is_test_user AND verification_status = 'in_review'),
      'open_tickets', (SELECT count(*) FROM public.support_tickets WHERE status <> 'resolved'),
      'open_reports', (SELECT count(*) FROM public.user_reports WHERE coalesce(status, 'open') <> 'resolved'),
      'active_projects', (SELECT count(*) FROM public.campaign_projects WHERE status = 'active'),
      'live_campaigns',  (SELECT count(*) FROM public.campaigns WHERE status = 'live'),
      'lifetime_gmv_paise', (SELECT coalesce(sum(amount), 0) FROM public.project_payments WHERE status = 'paid'),
      'lifetime_pro_paise', (SELECT coalesce(sum(amount_paise), 0) FROM public.pro_income),
      'active_pro', (SELECT count(*) FROM public.subscriptions
                      WHERE tier = 'pro' AND status IN ('active', 'authenticated')
                        AND greatest(coalesce(current_period_end, '-infinity'::timestamptz),
                                     coalesce(grace_until, '-infinity'::timestamptz)) > now()),
      -- The same figure as Premium subscribers: a year counts as a twelfth, a free plan as nothing.
      'mrr_paise', (SELECT coalesce(sum(public.pro_plan_monthly_paise(s.user_id)), 0)
                      FROM public.subscriptions s JOIN public.profiles p ON p.id = s.user_id
                     WHERE s.tier = 'pro' AND s.status IN ('active', 'authenticated') AND NOT p.is_test_user
                       AND greatest(coalesce(s.current_period_end, '-infinity'::timestamptz),
                                    coalesce(s.grace_until, '-infinity'::timestamptz)) > now())
    ),
    'activity', jsonb_build_object(
      'dau', (SELECT count(DISTINCT user_id) FROM public.user_daily_activity WHERE day_ist = v_today),
      'wau', (SELECT count(DISTINCT user_id) FROM public.user_daily_activity WHERE day_ist > v_today - 7),
      'mau', (SELECT count(DISTINCT user_id) FROM public.user_daily_activity WHERE day_ist > v_today - 28),
      'stickiness', (SELECT CASE WHEN m = 0 THEN NULL ELSE round(100.0 * d / m, 1) END
                     FROM (SELECT (SELECT count(DISTINCT user_id) FROM public.user_daily_activity WHERE day_ist = v_today) d,
                                  (SELECT count(DISTINCT user_id) FROM public.user_daily_activity WHERE day_ist > v_today - 28) m) x)
    ),
    'liquidity', jsonb_build_object(
      'live_campaigns_with_applications_pct', (
        SELECT CASE WHEN count(*) = 0 THEN NULL
               ELSE round(100.0 * count(*) FILTER (WHERE EXISTS (
                      SELECT 1 FROM public.campaign_applications a WHERE a.campaign_id = c.id)) / count(*), 1) END
        FROM public.campaigns c WHERE c.status = 'live'),
      'request_to_project_pct', (
        SELECT CASE WHEN count(*) = 0 THEN NULL
               ELSE round(100.0 * count(*) FILTER (WHERE EXISTS (
                      SELECT 1 FROM public.campaign_projects p WHERE p.collab_request_id = r.id)) / count(*), 1) END
        FROM public.collab_requests r WHERE r.created_at >= v_from AND r.created_at < v_to),
      'creators_with_project_pct', (
        SELECT CASE WHEN count(*) = 0 THEN NULL
               ELSE round(100.0 * count(*) FILTER (WHERE EXISTS (
                      SELECT 1 FROM public.campaign_projects p
                      WHERE p.owner_user_id = pr.id OR p.counterparty_user_id = pr.id)) / count(*), 1) END
        FROM public.profiles pr WHERE NOT pr.is_test_user AND pr.role = 'influencer')
    ),
    -- G15: top niches by GMV. Keys off influencer_profiles.niche (free-text
    -- jsonb array) joined through campaign_projects' creator side — there is
    -- no shared taxonomy with campaigns.categories, so this is the creator
    -- side of the market, not the brand brief side.
    'top_niches', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('niche', niche, 'projects', projects, 'gmv_paise', gmv_paise) ORDER BY gmv_paise DESC)
      FROM (
        SELECT n.niche AS niche,
               count(DISTINCT p.id) AS projects,
               coalesce(sum(pay.amount), 0) AS gmv_paise
        FROM public.influencer_profiles ip
        CROSS JOIN LATERAL jsonb_array_elements_text(coalesce(ip.niche, '[]'::jsonb)) AS n(niche)
        JOIN public.campaign_projects p ON p.counterparty_user_id = ip.user_id
        LEFT JOIN public.project_payments pay ON pay.project_id = p.id AND pay.status = 'paid'
        GROUP BY n.niche
        ORDER BY gmv_paise DESC
        LIMIT 10
      ) t
    ), '[]'::jsonb),
    -- G15: top-spending brands, lifetime (not window-scoped — a brand's spend
    -- accumulates across many short windows, and "top this week" is mostly noise).
    'top_brands', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('business_user_id', business_user_id, 'company_name', company_name, 'projects', projects, 'gmv_paise', gmv_paise) ORDER BY gmv_paise DESC)
      FROM (
        SELECT p.owner_user_id AS business_user_id,
               bp.company_name,
               count(DISTINCT p.id) AS projects,
               coalesce(sum(pay.amount), 0) AS gmv_paise
        FROM public.campaign_projects p
        JOIN public.business_profiles bp ON bp.user_id = p.owner_user_id
        LEFT JOIN public.project_payments pay ON pay.project_id = p.id AND pay.status = 'paid'
        GROUP BY p.owner_user_id, bp.company_name
        HAVING coalesce(sum(pay.amount), 0) > 0
        ORDER BY gmv_paise DESC
        LIMIT 10
      ) t
    ), '[]'::jsonb),
    -- G15: campaign success rate. There is no FK from campaign_projects back
    -- to the campaign that produced it (accept_campaign_application only
    -- copies the campaign title into collab_requests.message) — same
    -- approximation style as request_to_project_pct above: a campaign
    -- "succeeded" if any of its ACCEPTED applicants ended up with a COMPLETED
    -- project against this same brand, started after that application
    -- resolved. Not a guaranteed 1:1 match if the same brand/creator pair runs
    -- concurrent threads, but the best available signal without a real FK.
    'campaign_success', (
      SELECT jsonb_build_object(
        'published', total,
        'with_completed_project', won,
        'success_rate_pct', CASE WHEN total = 0 THEN NULL ELSE round(100.0 * won / total, 1) END
      )
      FROM (
        SELECT count(*) AS total,
               count(*) FILTER (WHERE EXISTS (
                 SELECT 1 FROM public.campaign_applications a
                 JOIN public.campaign_projects p
                   ON p.owner_user_id = c.business_user_id
                  AND p.counterparty_user_id = a.creator_user_id
                  AND p.status = 'completed'
                  AND p.created_at >= a.resolved_at
                 WHERE a.campaign_id = c.id AND a.status = 'accepted'
               )) AS won
        FROM public.campaigns c WHERE c.published_at IS NOT NULL
      ) x
    ),
    -- G15: creator earnings distribution, lifetime paid amount bucketed.
    'creator_earnings_distribution', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('bucket', bucket, 'creators', creators) ORDER BY ord)
      FROM (
        SELECT
          CASE
            WHEN earned_paise < 500000   THEN '< ₹5,000'
            WHEN earned_paise < 2000000  THEN '₹5,000–20,000'
            WHEN earned_paise < 5000000  THEN '₹20,000–50,000'
            WHEN earned_paise < 10000000 THEN '₹50,000–1,00,000'
            ELSE '₹1,00,000+'
          END AS bucket,
          CASE
            WHEN earned_paise < 500000   THEN 0
            WHEN earned_paise < 2000000  THEN 1
            WHEN earned_paise < 5000000  THEN 2
            WHEN earned_paise < 10000000 THEN 3
            ELSE 4
          END AS ord,
          count(*) AS creators
        FROM (
          SELECT p.counterparty_user_id, coalesce(sum(pay.amount), 0) AS earned_paise
          FROM public.campaign_projects p
          JOIN public.project_payments pay ON pay.project_id = p.id AND pay.status = 'paid'
          GROUP BY p.counterparty_user_id
        ) e
        GROUP BY bucket, ord
      ) b
    ), '[]'::jsonb),
    'series', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'day', to_char(d.day, 'YYYY-MM-DD'),
        'signups', (SELECT count(*) FROM public.profiles p
                     WHERE NOT p.is_test_user AND (p.created_at AT TIME ZONE 'Asia/Kolkata')::DATE = d.day AND p.role <> 'admin'),
        'creators', (SELECT count(*) FROM public.profiles p
                     WHERE NOT p.is_test_user AND (p.created_at AT TIME ZONE 'Asia/Kolkata')::DATE = d.day AND p.role = 'influencer'),
        'businesses', (SELECT count(*) FROM public.profiles p
                     WHERE NOT p.is_test_user AND (p.created_at AT TIME ZONE 'Asia/Kolkata')::DATE = d.day AND p.role = 'business_owner'),
        'active', (SELECT count(DISTINCT user_id) FROM public.user_daily_activity a WHERE a.day_ist = d.day),
        'requests', (SELECT count(*) FROM public.collab_requests r
                     WHERE (r.created_at AT TIME ZONE 'Asia/Kolkata')::DATE = d.day),
        'projects', (SELECT count(*) FROM public.campaign_projects p
                     WHERE (p.created_at AT TIME ZONE 'Asia/Kolkata')::DATE = d.day),
        'completed', (SELECT count(*) FROM public.campaign_projects p
                     WHERE (p.completed_at AT TIME ZONE 'Asia/Kolkata')::DATE = d.day),
        'gmv_paise', (SELECT coalesce(sum(amount), 0) FROM public.project_payments pp
                     WHERE pp.status = 'paid' AND (pp.paid_at AT TIME ZONE 'Asia/Kolkata')::DATE = d.day),
        'pro_paise', (SELECT coalesce(sum(amount_paise), 0) FROM public.pro_income po WHERE (po.paid_at AT TIME ZONE 'Asia/Kolkata')::DATE = d.day),
        -- G15: payment-failure rate as a trend, not just a lifetime count.
        -- 'paid' is bucketed by paid_at (settlement day) and 'failed' by
        -- created_at (a failed payment never gets paid_at) — same bucketing
        -- choice admin_period_kpis already makes for payments_failed above.
        'payments_paid_count', (SELECT count(*) FROM public.project_payments pp
                     WHERE pp.status = 'paid' AND (pp.paid_at AT TIME ZONE 'Asia/Kolkata')::DATE = d.day),
        'payments_failed_count', (SELECT count(*) FROM public.project_payments pp
                     WHERE pp.status = 'failed' AND (pp.created_at AT TIME ZONE 'Asia/Kolkata')::DATE = d.day),
        'payment_failure_rate_pct', (
          SELECT CASE WHEN (paid_n + failed_n) = 0 THEN NULL ELSE round(100.0 * failed_n / (paid_n + failed_n), 1) END
          FROM (
            SELECT
              (SELECT count(*) FROM public.project_payments pp WHERE pp.status = 'paid' AND (pp.paid_at AT TIME ZONE 'Asia/Kolkata')::DATE = d.day) AS paid_n,
              (SELECT count(*) FROM public.project_payments pp WHERE pp.status = 'failed' AND (pp.created_at AT TIME ZONE 'Asia/Kolkata')::DATE = d.day) AS failed_n
          ) c
        )
      ) ORDER BY d.day)
      FROM (SELECT generate_series((v_from AT TIME ZONE 'Asia/Kolkata')::DATE,
                                   ((v_to - INTERVAL '1 second') AT TIME ZONE 'Asia/Kolkata')::DATE,
                                   INTERVAL '1 day')::DATE AS day) d
    ), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;

-- ── 4. admin_pro_subscribers: copied from 249, monthly revenue as above, and
-- the renewal rate waits for each person's own first period to end ───────────
CREATE OR REPLACE FUNCTION public.admin_pro_subscribers(
  p_state         TEXT DEFAULT NULL,  -- active | expiring | grace | halted | expired
  p_expiring_days INT DEFAULT 7,
  p_limit         INT DEFAULT 50,
  p_offset        INT DEFAULT 0,
  p_pay_mode      TEXT DEFAULT NULL   -- autopay | online | offline | granted
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit  INT := least(greatest(coalesce(p_limit, 50), 1), 1000);
  v_offset INT := greatest(coalesce(p_offset, 0), 0);
  v_days   INT := least(greatest(coalesce(p_expiring_days, 7), 1), 60);
  v_price  INT;
  v_result JSONB;
BEGIN
  IF NOT public.admin_has_permission('subscribers', 'view') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT pro_price_paise INTO v_price FROM public.billing_settings LIMIT 1;

  WITH subs AS (
    SELECT s.*,
           p.name, p.email, p.role::TEXT AS role, p.last_active_at,
           CASE
             WHEN s.status IN ('active', 'authenticated')
                  AND s.current_period_end > now() + make_interval(days => v_days) THEN 'active'
             WHEN s.status IN ('active', 'authenticated') AND s.current_period_end > now() THEN 'expiring'
             WHEN s.status IN ('active', 'authenticated') AND s.grace_until > now() THEN 'grace'
             WHEN s.status IN ('halted', 'pending') THEN 'halted'
             ELSE 'expired'
           END AS state,
           -- How the current period was paid for:
           --   autopay  Razorpay charges them each month on a mandate
           --   online   they pay each month themselves, through checkout
           --   offline  the team took the money and typed it in (manual_payments)
           --   granted  given free by the team
           CASE
             WHEN s.manual AND EXISTS (SELECT 1 FROM public.manual_payments mp
                                       WHERE mp.user_id = s.user_id AND mp.purpose = 'pro' AND mp.voided_at IS NULL
                                         AND mp.pro_until >= s.current_period_end - INTERVAL '1 day') THEN 'offline'
             WHEN s.manual THEN 'granted'
             WHEN (s.razorpay_subscription_id IS NOT NULL OR s.provider = 'google_play') AND NOT s.cancel_at_period_end THEN 'autopay'
             ELSE 'online'
           END AS pay_mode,
           (SELECT coalesce(sum(mp.amount_paise), 0) FROM public.manual_payments mp
             WHERE mp.user_id = s.user_id AND mp.purpose = 'pro' AND mp.voided_at IS NULL) AS offline_paise,
           (SELECT count(*) FROM public.pro_orders po WHERE po.user_id = s.user_id AND po.status = 'paid') AS payments,
           (SELECT coalesce(sum(amount_paise), 0) FROM public.pro_orders po WHERE po.user_id = s.user_id AND po.status = 'paid') AS paid_paise,
           (SELECT min(paid_at) FROM public.pro_orders po WHERE po.user_id = s.user_id AND po.status = 'paid') AS first_paid_at,
           (SELECT max(paid_at) FROM public.pro_orders po WHERE po.user_id = s.user_id AND po.status = 'paid') AS last_paid_at,
           (SELECT max(n.created_at) FROM public.notifications n
             WHERE n.user_id = s.user_id AND n.type = 'reminder') AS last_reminded_at
    FROM public.subscriptions s
    JOIN public.profiles p ON p.id = s.user_id
    WHERE s.tier = 'pro' AND NOT p.is_test_user
  ),
  filtered AS (SELECT * FROM subs WHERE (p_state IS NULL OR state = p_state) AND (p_pay_mode IS NULL OR pay_mode = p_pay_mode)),
  months AS (
    SELECT generate_series(date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') - INTERVAL '11 months',
                           date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata'), INTERVAL '1 month')::date AS m
  )
  SELECT jsonb_build_object(
    'price_paise', v_price,
    'total', (SELECT count(*) FROM filtered),
    'summary', jsonb_build_object(
      'active',   (SELECT count(*) FROM subs WHERE state IN ('active', 'expiring', 'grace')),
      'expiring', (SELECT count(*) FROM subs WHERE state = 'expiring'),
      'grace',    (SELECT count(*) FROM subs WHERE state = 'grace'),
      'halted',   (SELECT count(*) FROM subs WHERE state = 'halted'),
      'expired',  (SELECT count(*) FROM subs WHERE state = 'expired'),
      'expired_last_30d', (SELECT count(*) FROM subs WHERE state = 'expired'
                            AND current_period_end > now() - INTERVAL '30 days'),
      -- A plan given free earns nothing, so it is not monthly revenue.
      'mrr_paise', (SELECT coalesce(sum(public.pro_plan_monthly_paise(user_id)), 0) FROM subs WHERE state IN ('active', 'expiring', 'grace')),
      'lifetime_revenue_paise', (SELECT coalesce(sum(amount_paise), 0) FROM public.pro_income),
      'paying_customers_ever', (SELECT count(DISTINCT user_id) FROM public.pro_income),
      'churn_rate_30d', (SELECT CASE WHEN (a + e) = 0 THEN NULL ELSE round(100.0 * e / (a + e), 1) END
                         FROM (SELECT count(*) FILTER (WHERE state IN ('active', 'expiring', 'grace')) a,
                                      count(*) FILTER (WHERE state = 'expired' AND current_period_end > now() - INTERVAL '30 days') e
                               FROM subs) x),
      -- Of customers whose FIRST paid period has run out, the share who paid again.
      'renewal_rate', (SELECT CASE WHEN count(*) = 0 THEN NULL
                              ELSE round(100.0 * count(*) FILTER (WHERE n > 1) / count(*), 1) END
                       FROM (SELECT user_id, count(*) n, min(paid_at) first_paid,
                                    (array_agg(period_days ORDER BY paid_at))[1] first_days
                             FROM public.pro_income WHERE user_id IS NOT NULL
                             GROUP BY user_id) c
                       WHERE c.first_paid < now() - make_interval(days => c.first_days))
    ),
    -- Everyone on Pro right now, by how they pay.
    'pay_modes', (SELECT jsonb_agg(jsonb_build_object(
                     'mode', m.mode,
                     'active', (SELECT count(*) FROM subs WHERE pay_mode = m.mode AND state IN ('active', 'expiring', 'grace')),
                     'expiring', (SELECT count(*) FROM subs WHERE pay_mode = m.mode AND state = 'expiring')
                   ) ORDER BY m.ord)
                  FROM (VALUES (1, 'autopay'), (2, 'online'), (3, 'offline'), (4, 'granted')) AS m(ord, mode)),
    'monthly', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                  'month', to_char(m, 'YYYY-MM'),
                  'new', (SELECT count(*) FROM public.pro_income po WHERE NOT po.is_renewal
                           AND date_trunc('month', po.paid_at AT TIME ZONE 'Asia/Kolkata')::date = m),
                  'renewals', (SELECT count(*) FROM public.pro_income po WHERE po.is_renewal
                           AND date_trunc('month', po.paid_at AT TIME ZONE 'Asia/Kolkata')::date = m),
                  'revenue_paise', (SELECT coalesce(sum(amount_paise), 0) FROM public.pro_income po WHERE date_trunc('month', po.paid_at AT TIME ZONE 'Asia/Kolkata')::date = m),
                  'expired', (SELECT count(*) FROM public.subscriptions s2 WHERE s2.tier = 'pro'
                           AND s2.current_period_end < now()
                           AND date_trunc('month', s2.current_period_end AT TIME ZONE 'Asia/Kolkata')::date = m)
                ) ORDER BY m) FROM months), '[]'::jsonb),
    'rows', COALESCE((SELECT jsonb_agg(jsonb_build_object(
               'user_id', user_id, 'name', name, 'email', email, 'role', role, 'state', state,
               'status', status, 'current_period_end', current_period_end, 'grace_until', grace_until,
               'days_left', CASE WHEN current_period_end IS NULL THEN NULL
                                 ELSE floor(extract(epoch FROM current_period_end - now()) / 86400)::INT END,
               'pay_mode', pay_mode, 'provider', provider, 'payments', payments, 'paid_paise', paid_paise + offline_paise, 'first_paid_at', first_paid_at,
               'last_paid_at', last_paid_at, 'last_active_at', last_active_at, 'last_reminded_at', last_reminded_at
             ) ORDER BY current_period_end ASC NULLS LAST)
             FROM (SELECT * FROM filtered ORDER BY current_period_end ASC NULLS LAST LIMIT v_limit OFFSET v_offset) f), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;

-- ── 5. TCC data API: runs of any length ────────────────────────────────────
-- As in 203, with each order's own length instead of 30 days for all.
CREATE OR REPLACE FUNCTION public.tcc_pro_runs()
RETURNS TABLE (user_id UUID, started_at TIMESTAMPTZ, last_paid_at TIMESTAMPTZ, access_until TIMESTAMPTZ)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH paid AS (
    SELECT o.user_id, o.paid_at, o.paid_at + make_interval(days => o.period_days) AS until
    FROM public.pro_orders o
    WHERE o.status = 'paid' AND o.user_id IS NOT NULL AND o.paid_at IS NOT NULL
  ),
  chained AS (
    SELECT p.*, max(p.until) OVER (PARTITION BY p.user_id ORDER BY p.paid_at
                                   ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS covered_until
    FROM paid p
  ),
  numbered AS (
    SELECT c.user_id, c.paid_at, c.until,
           sum(CASE WHEN c.covered_until IS NULL OR c.paid_at > c.covered_until THEN 1 ELSE 0 END)
             OVER (PARTITION BY c.user_id ORDER BY c.paid_at) AS run
    FROM chained c
  )
  SELECT n.user_id, min(n.paid_at), max(n.paid_at), max(n.until)
  FROM numbered n
  GROUP BY n.user_id, n.run;
$$;

-- plan.monthly_value: what each paid plan is worth per month.
CREATE OR REPLACE FUNCTION public.tcc_plan_values(p_ids UUID[])
RETURNS TABLE (user_id UUID, monthly_paise BIGINT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.user_id, public.pro_plan_monthly_paise(s.user_id)
  FROM public.subscriptions s WHERE s.user_id = ANY (p_ids) AND s.tier = 'pro';
$$;

REVOKE ALL ON FUNCTION public.pro_monthly_paise(BIGINT, INT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pro_plan_monthly_paise(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tcc_pro_runs() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tcc_plan_values(UUID[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pro_monthly_paise(BIGINT, INT) TO service_role;
GRANT EXECUTE ON FUNCTION public.pro_plan_monthly_paise(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.tcc_plan_values(UUID[]) TO service_role;

NOTIFY pgrst, 'reload schema';
