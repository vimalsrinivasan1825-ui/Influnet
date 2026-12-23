-- 212: Test accounts, Google Play autopay, manual subscription requests.
--
-- 1. TEST ACCOUNTS. The team tests on many real-looking accounts, so every
--    count in the console was inflated and real users could meet a tester.
--    `profiles.is_test_user` is set ONLY from the admin console (service role;
--    `authenticated` has column-level UPDATE grants on profiles and this column
--    is not among them). The rule:
--      * a real user never sees a test account (campaign lists via RLS here;
--        creator lookup, applicants, viewers and requests in the API);
--      * test accounts see each other, so the team can still run whole deals;
--      * nobody can START contact across the line (request, application,
--        conversation), because the first message would put a tester in front
--        of a real person. Enforced here, so a direct PostgREST call can't skip it.
--
-- 2. GOOGLE PLAY AUTOPAY. A Play subscription lands in the same
--    `subscriptions` row the Razorpay webhook and manual grants use, so
--    current_tier() stays the one gate. `provider` says where it came from.
--    The purchase token is unique, so one Play purchase can never be claimed
--    by two accounts.
--
-- 3. MANUAL SUBSCRIPTION REQUESTS. A creator asks for Pro, the team calls them,
--    takes the money, and approves from the console, which writes a manual
--    grant (208). Users read their own rows; every write goes through the API.
--
-- 4. Console counts (founder dashboard, customers, Pro subscribers) leave test
--    accounts out.

-- ── 1. Test accounts ───────────────────────────────────────────────────────
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_test_user   BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS test_marked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS test_marked_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS profiles_is_test_user_idx
  ON public.profiles (id) WHERE is_test_user;

CREATE OR REPLACE FUNCTION public.is_test_account(p_user UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce((SELECT pr.is_test_user FROM public.profiles pr WHERE pr.id = p_user), FALSE);
$$;
REVOKE ALL ON FUNCTION public.is_test_account(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_test_account(UUID) TO authenticated;

-- True when exactly one side is a test account. NULL on either side is "no".
CREATE OR REPLACE FUNCTION public.crosses_test_boundary(a UUID, b UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT a IS NOT NULL AND b IS NOT NULL
     AND public.is_test_account(a) <> public.is_test_account(b);
$$;
REVOKE ALL ON FUNCTION public.crosses_test_boundary(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crosses_test_boundary(UUID, UUID) TO authenticated;

-- Is p_target hidden from the CALLER? Anonymous callers count as real.
CREATE OR REPLACE FUNCTION public.hidden_test_account(p_target UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_test_account(p_target)
     AND NOT (auth.uid() IS NOT NULL AND public.is_test_account(auth.uid()));
$$;
REVOKE ALL ON FUNCTION public.hidden_test_account(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.hidden_test_account(UUID) TO authenticated, anon;

-- Campaign lists: a real user never sees a test business's campaign.
DROP POLICY IF EXISTS campaigns_hide_test_accounts ON public.campaigns;
CREATE POLICY campaigns_hide_test_accounts
  ON public.campaigns AS RESTRICTIVE
  FOR SELECT TO authenticated, anon
  USING (NOT public.hidden_test_account(business_user_id));

-- No contact across the line.
DROP POLICY IF EXISTS collab_requests_insert_same_world ON public.collab_requests;
CREATE POLICY collab_requests_insert_same_world
  ON public.collab_requests AS RESTRICTIVE
  FOR INSERT TO authenticated
  WITH CHECK (NOT public.crosses_test_boundary(from_user_id, to_user_id));

CREATE OR REPLACE FUNCTION public.application_crosses_test_boundary(p_campaign UUID, p_creator UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.crosses_test_boundary(p_creator,
           (SELECT c.business_user_id FROM public.campaigns c WHERE c.id = p_campaign));
$$;
REVOKE ALL ON FUNCTION public.application_crosses_test_boundary(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.application_crosses_test_boundary(UUID, UUID) TO authenticated;

DROP POLICY IF EXISTS campaign_applications_insert_same_world ON public.campaign_applications;
CREATE POLICY campaign_applications_insert_same_world
  ON public.campaign_applications AS RESTRICTIVE
  FOR INSERT TO authenticated
  WITH CHECK (NOT public.application_crosses_test_boundary(campaign_id, creator_user_id));

-- 189's guard, plus the test line.
CREATE OR REPLACE FUNCTION public.conversation_participants_guard_blocks()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.conversation_participants cp
    WHERE cp.conversation_id = NEW.conversation_id
      AND cp.user_id <> NEW.user_id
      AND public.is_blocked_pair(cp.user_id, NEW.user_id)
  ) THEN
    RAISE EXCEPTION 'blocked' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.conversation_participants cp
    WHERE cp.conversation_id = NEW.conversation_id
      AND cp.user_id <> NEW.user_id
      AND public.crosses_test_boundary(cp.user_id, NEW.user_id)
  ) THEN
    RAISE EXCEPTION 'test_account_boundary' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

-- ── 2. Google Play autopay ─────────────────────────────────────────────────
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS provider            TEXT,
  ADD COLUMN IF NOT EXISTS play_purchase_token TEXT,
  ADD COLUMN IF NOT EXISTS play_product_id     TEXT,
  ADD COLUMN IF NOT EXISTS play_order_id       TEXT,
  ADD COLUMN IF NOT EXISTS auto_renewing       BOOLEAN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'subscriptions_provider_check') THEN
    ALTER TABLE public.subscriptions
      ADD CONSTRAINT subscriptions_provider_check
      CHECK (provider IS NULL OR provider IN ('razorpay', 'google_play', 'manual'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_play_purchase_token_key
  ON public.subscriptions (play_purchase_token) WHERE play_purchase_token IS NOT NULL;

-- Backfill where the row says where it came from.
UPDATE public.subscriptions SET provider = 'manual'
 WHERE provider IS NULL AND manual;
UPDATE public.subscriptions SET provider = 'razorpay'
 WHERE provider IS NULL AND razorpay_subscription_id IS NOT NULL;

-- ── 3. Manual subscription requests ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.subscription_requests (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  months        INT  NOT NULL DEFAULT 1 CHECK (months BETWEEN 1 AND 24),
  contact_phone TEXT CHECK (contact_phone IS NULL OR char_length(contact_phone) <= 40),
  note          TEXT CHECK (note IS NULL OR char_length(note) <= 1000),
  status        TEXT NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'contacted', 'approved', 'declined', 'cancelled')),
  admin_note    TEXT CHECK (admin_note IS NULL OR char_length(admin_note) <= 1000),
  handled_by    UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  handled_at    TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One open request per person.
CREATE UNIQUE INDEX IF NOT EXISTS subscription_requests_one_open
  ON public.subscription_requests (user_id) WHERE status IN ('pending', 'contacted');
CREATE INDEX IF NOT EXISTS subscription_requests_status_idx
  ON public.subscription_requests (status, created_at DESC);

ALTER TABLE public.subscription_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.subscription_requests FROM anon, authenticated;
GRANT SELECT ON public.subscription_requests TO authenticated;
DROP POLICY IF EXISTS subscription_requests_select_own ON public.subscription_requests;
CREATE POLICY subscription_requests_select_own ON public.subscription_requests
  FOR SELECT TO authenticated USING (user_id = auth.uid());

DROP TRIGGER IF EXISTS subscription_requests_updated_at ON public.subscription_requests;
CREATE TRIGGER subscription_requests_updated_at
  BEFORE UPDATE ON public.subscription_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ── 4. Console counts without test accounts ────────────────────────────────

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
  v_price INT;
  v_result JSONB;
BEGIN
  IF NOT public.admin_has_permission('founder', 'view') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF v_to - v_from > INTERVAL '367 days' THEN
    RAISE EXCEPTION 'range too large';
  END IF;
  v_len := v_to - v_from;
  SELECT pro_price_paise INTO v_price FROM public.billing_settings LIMIT 1;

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
      'lifetime_pro_paise', (SELECT coalesce(sum(amount_paise), 0) FROM public.pro_orders WHERE status = 'paid'),
      'active_pro', (SELECT count(*) FROM public.subscriptions
                      WHERE tier = 'pro' AND status IN ('active', 'authenticated')
                        AND greatest(coalesce(current_period_end, '-infinity'::timestamptz),
                                     coalesce(grace_until, '-infinity'::timestamptz)) > now()),
      'mrr_paise', (SELECT count(*) FROM public.subscriptions
                     WHERE tier = 'pro' AND status IN ('active', 'authenticated')
                       AND greatest(coalesce(current_period_end, '-infinity'::timestamptz),
                                    coalesce(grace_until, '-infinity'::timestamptz)) > now()) * coalesce(v_price, 0)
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
        'pro_paise', (SELECT coalesce(sum(amount_paise), 0) FROM public.pro_orders po
                     WHERE po.status = 'paid' AND (po.paid_at AT TIME ZONE 'Asia/Kolkata')::DATE = d.day),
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

CREATE OR REPLACE FUNCTION public.admin_customer_tracking(
  p_search TEXT DEFAULT NULL,
  p_role   TEXT DEFAULT NULL,
  p_stage  TEXT DEFAULT NULL,
  p_tier   TEXT DEFAULT NULL,
  p_city   TEXT DEFAULT NULL,
  p_dormant_days INT DEFAULT NULL,
  p_sort   TEXT DEFAULT 'recent',   -- recent | gmv | projects | oldest | followers | views | requests
  p_limit  INT DEFAULT 50,
  p_offset INT DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit  INT := least(greatest(coalesce(p_limit, 50), 1), 500);
  v_offset INT := greatest(coalesce(p_offset, 0), 0);
  v_q      TEXT := nullif(lower(trim(coalesce(p_search, ''))), '');
  v_super  BOOLEAN := public.caller_is_super_admin();
  v_sort   TEXT := coalesce(p_sort, 'recent');
  v_result JSONB;
BEGIN
  IF NOT public.admin_has_permission('customers', 'view') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  WITH people AS (
    SELECT p.id, p.name, p.email, p.phone, p.role::TEXT AS role, p.created_at, p.last_active_at,
           p.verification_status,
           COALESCE(ip.city, bp.city, p.location) AS city,
           bp.approval_status, bp.company_name, ip.username AS creator_username,
           bp.username AS business_username,
           public.current_tier(p.id)::TEXT AS tier,
           public.user_lifecycle_stage(p.id, p.role::TEXT) AS stage,
           (SELECT count(*) FROM public.collab_requests r WHERE r.from_user_id = p.id OR r.to_user_id = p.id) AS requests,
           (SELECT count(*) FROM public.campaign_projects c WHERE c.owner_user_id = p.id OR c.counterparty_user_id = p.id) AS projects,
           (SELECT count(*) FROM public.campaign_projects c WHERE c.status = 'completed'
             AND (c.owner_user_id = p.id OR c.counterparty_user_id = p.id)) AS completed,
           (SELECT coalesce(sum(pp.amount), 0) FROM public.project_payments pp
             WHERE pp.status = 'paid' AND pp.payer_id = p.id) AS paid_paise,
           (SELECT coalesce(sum(pp.amount), 0) FROM public.project_payments pp
             JOIN public.campaign_projects c ON c.id = pp.project_id
             WHERE pp.status = 'paid' AND pp.payer_id <> p.id
               AND (c.owner_user_id = p.id OR c.counterparty_user_id = p.id)) AS earned_paise,
           (SELECT count(*) FROM public.support_tickets t WHERE t.user_id = p.id AND t.status <> 'resolved') AS open_tickets,
           (SELECT count(*) FROM public.user_reports r WHERE r.reported_id = p.id) AS reports_against,
           (SELECT count(*) FROM public.push_devices d WHERE d.user_id = p.id AND d.disabled_at IS NULL) AS devices
    FROM public.profiles p
    LEFT JOIN public.influencer_profiles ip ON ip.user_id = p.id
    LEFT JOIN public.business_profiles  bp ON bp.user_id = p.id
    WHERE p.role::TEXT IN ('influencer', 'business_owner')
      AND NOT p.is_test_user
  ),
  filtered AS (
    SELECT * FROM people
    WHERE (p_role IS NULL OR role = p_role)
      AND (p_stage IS NULL OR stage = p_stage)
      AND (p_tier IS NULL OR tier = p_tier)
      AND (p_city IS NULL OR lower(coalesce(city, '')) = lower(p_city))
      AND (p_dormant_days IS NULL OR last_active_at IS NULL
           OR last_active_at < now() - make_interval(days => p_dormant_days))
      AND (v_q IS NULL
           OR lower(coalesce(name, '')) LIKE '%' || v_q || '%'
           OR lower(coalesce(email, '')) LIKE '%' || v_q || '%'
           OR lower(coalesce(company_name, '')) LIKE '%' || v_q || '%'
           OR lower(coalesce(creator_username, '')) LIKE '%' || v_q || '%'
           OR replace(coalesce(phone, ''), ' ', '') LIKE '%' || replace(v_q, ' ', '') || '%')
  ),
  stats AS (
    SELECT * FROM public.people_stats(ARRAY(SELECT id FROM filtered))
  ),
  joined AS (
    SELECT f.*, s.social_handles, s.followers, s.portfolio_items, s.profile_views,
           s.profile_views_30d, s.invoices, s.tax_invoices, s.requests_received,
           s.requests_sent, s.requests_accepted, s.requests_declined,
           s.requests_on_hold, s.requests_pending
    FROM filtered f
    LEFT JOIN stats s ON s.user_id = f.id
  ),
  paged AS (
    SELECT j.*,
           row_number() OVER (ORDER BY
             CASE WHEN v_sort = 'gmv' THEN (j.paid_paise + j.earned_paise) END DESC NULLS LAST,
             CASE WHEN v_sort = 'projects' THEN j.projects END DESC NULLS LAST,
             CASE WHEN v_sort = 'followers' THEN j.followers END DESC NULLS LAST,
             CASE WHEN v_sort = 'views' THEN j.profile_views END DESC NULLS LAST,
             CASE WHEN v_sort = 'requests' THEN (j.requests_received + j.requests_sent) END DESC NULLS LAST,
             CASE WHEN v_sort = 'oldest' THEN j.created_at END ASC,
             coalesce(j.last_active_at, j.created_at) DESC
           ) AS rn
    FROM joined j
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM filtered),
    'summary', jsonb_build_object(
      'creators',   (SELECT count(*) FROM people WHERE role = 'influencer'),
      'businesses', (SELECT count(*) FROM people WHERE role = 'business_owner'),
      'pro',        (SELECT count(*) FROM people WHERE tier = 'pro'),
      'dormant_14d',(SELECT count(*) FROM people WHERE last_active_at IS NULL OR last_active_at < now() - INTERVAL '14 days'),
      'by_stage', COALESCE((SELECT jsonb_agg(jsonb_build_object('role', role, 'stage', stage, 'count', c))
                    FROM (SELECT role, stage, count(*) c FROM people GROUP BY 1, 2) x), '[]'::jsonb),
      'profile_views_since', (SELECT min(first_seen_at) FROM public.profile_visits)
    ),
    'rows', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id', g.id, 'name', g.name, 'email', g.email,
        'phone', CASE WHEN v_super THEN g.phone ELSE public.mask_phone(g.phone) END,
        'role', g.role, 'company_name', g.company_name,
        'username', coalesce(g.creator_username, g.business_username),
        'city', g.city, 'tier', g.tier, 'stage', g.stage,
        'verification_status', g.verification_status, 'approval_status', g.approval_status,
        'created_at', g.created_at, 'last_active_at', g.last_active_at,
        'requests', g.requests, 'projects', g.projects, 'completed', g.completed,
        'paid_paise', g.paid_paise, 'earned_paise', g.earned_paise,
        'open_tickets', g.open_tickets, 'reports_against', g.reports_against, 'devices', g.devices,
        'social_handles', g.social_handles, 'followers', g.followers,
        'portfolio_items', g.portfolio_items,
        'profile_views', g.profile_views, 'profile_views_30d', g.profile_views_30d,
        'invoices', g.invoices, 'tax_invoices', g.tax_invoices,
        'requests_received', g.requests_received, 'requests_sent', g.requests_sent,
        'requests_accepted', g.requests_accepted, 'requests_declined', g.requests_declined,
        'requests_on_hold', g.requests_on_hold, 'requests_pending', g.requests_pending)
      ORDER BY g.rn)
      FROM paged g
      WHERE g.rn > v_offset AND g.rn <= v_offset + v_limit), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;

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
      'mrr_paise', (SELECT count(*) FROM subs WHERE state IN ('active', 'expiring', 'grace') AND pay_mode <> 'granted') * coalesce(v_price, 0),
      'lifetime_revenue_paise', (SELECT coalesce(sum(amount_paise), 0) FROM public.pro_orders WHERE status = 'paid'),
      'paying_customers_ever', (SELECT count(DISTINCT user_id) FROM public.pro_orders WHERE status = 'paid'),
      'churn_rate_30d', (SELECT CASE WHEN (a + e) = 0 THEN NULL ELSE round(100.0 * e / (a + e), 1) END
                         FROM (SELECT count(*) FILTER (WHERE state IN ('active', 'expiring', 'grace')) a,
                                      count(*) FILTER (WHERE state = 'expired' AND current_period_end > now() - INTERVAL '30 days') e
                               FROM subs) x),
      -- Of customers whose FIRST paid period has run out, the share who paid again.
      'renewal_rate', (SELECT CASE WHEN count(*) = 0 THEN NULL
                              ELSE round(100.0 * count(*) FILTER (WHERE n > 1) / count(*), 1) END
                       FROM (SELECT user_id, count(*) n, min(paid_at) first_paid
                             FROM public.pro_orders WHERE status = 'paid' AND user_id IS NOT NULL
                             GROUP BY user_id) c
                       WHERE c.first_paid < now() - INTERVAL '30 days')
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
                  'new', (SELECT count(*) FROM public.pro_orders po WHERE po.status = 'paid' AND NOT po.is_renewal
                           AND date_trunc('month', po.paid_at AT TIME ZONE 'Asia/Kolkata')::date = m),
                  'renewals', (SELECT count(*) FROM public.pro_orders po WHERE po.status = 'paid' AND po.is_renewal
                           AND date_trunc('month', po.paid_at AT TIME ZONE 'Asia/Kolkata')::date = m),
                  'revenue_paise', (SELECT coalesce(sum(amount_paise), 0) FROM public.pro_orders po WHERE po.status = 'paid'
                           AND date_trunc('month', po.paid_at AT TIME ZONE 'Asia/Kolkata')::date = m),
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
