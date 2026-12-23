-- 211: the Influnet dashboard — call tracking, money spent on ads, manual
-- payments, and how each payment and Pro plan is actually paid.
--
-- All three tables are service-role only. The API writes them (audited) and
-- the reports below read them, each guarded by its own console section.

CREATE TABLE IF NOT EXISTS public.admin_calls (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  contact_name     TEXT NOT NULL CHECK (char_length(btrim(contact_name)) BETWEEN 1 AND 120),
  contact_phone    TEXT CHECK (contact_phone IS NULL OR char_length(contact_phone) <= 40),
  direction        TEXT NOT NULL DEFAULT 'outgoing' CHECK (direction IN ('outgoing', 'incoming')),
  purpose          TEXT NOT NULL DEFAULT 'other'
                     CHECK (purpose IN ('onboarding', 'sales', 'renewal', 'payment', 'support', 'other')),
  outcome          TEXT NOT NULL
                     CHECK (outcome IN ('connected', 'no_answer', 'busy', 'call_back', 'converted', 'not_interested', 'wrong_number')),
  duration_minutes INT CHECK (duration_minutes IS NULL OR duration_minutes BETWEEN 0 AND 600),
  notes            TEXT CHECK (notes IS NULL OR char_length(notes) <= 2000),
  follow_up_on     DATE,
  follow_up_done   BOOLEAN NOT NULL DEFAULT FALSE,
  called_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  called_by        UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_calls_called_at_idx ON public.admin_calls (called_at DESC);
CREATE INDEX IF NOT EXISTS admin_calls_follow_up_idx ON public.admin_calls (follow_up_on)
  WHERE follow_up_on IS NOT NULL AND NOT follow_up_done;

CREATE TABLE IF NOT EXISTS public.ad_spend (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  spent_on     DATE NOT NULL,
  platform     TEXT NOT NULL CHECK (platform IN ('meta', 'google', 'youtube', 'linkedin', 'x', 'influencer', 'offline', 'other')),
  campaign     TEXT CHECK (campaign IS NULL OR char_length(campaign) <= 160),
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0 AND amount_paise <= 100000000000),
  impressions  INT CHECK (impressions IS NULL OR impressions >= 0),
  clicks       INT CHECK (clicks IS NULL OR clicks >= 0),
  signups      INT CHECK (signups IS NULL OR signups >= 0),
  note         TEXT CHECK (note IS NULL OR char_length(note) <= 500),
  created_by   UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ad_spend_spent_on_idx ON public.ad_spend (spent_on DESC);

-- Never deleted: a mistake is voided, so the books always show it happened.
CREATE TABLE IF NOT EXISTS public.manual_payments (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  payer_name   TEXT NOT NULL CHECK (char_length(btrim(payer_name)) BETWEEN 1 AND 120),
  purpose      TEXT NOT NULL CHECK (purpose IN ('pro', 'project', 'event', 'other')),
  project_id   BIGINT REFERENCES public.campaign_projects(id) ON DELETE SET NULL,
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0 AND amount_paise <= 100000000000),
  method       TEXT NOT NULL CHECK (method IN ('upi', 'bank_transfer', 'cash', 'cheque', 'card', 'other')),
  reference    TEXT CHECK (reference IS NULL OR char_length(reference) <= 120),
  paid_on      DATE NOT NULL,
  pro_until    TIMESTAMPTZ,
  note         TEXT CHECK (note IS NULL OR char_length(note) <= 500),
  recorded_by  UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  voided_at    TIMESTAMPTZ,
  voided_by    UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  void_reason  TEXT CHECK (void_reason IS NULL OR char_length(void_reason) <= 300)
);
CREATE INDEX IF NOT EXISTS manual_payments_paid_on_idx ON public.manual_payments (paid_on DESC);
CREATE INDEX IF NOT EXISTS manual_payments_user_idx ON public.manual_payments (user_id) WHERE voided_at IS NULL;
-- The same UPI or bank reference typed twice is the same money counted twice.
CREATE UNIQUE INDEX IF NOT EXISTS manual_payments_reference_idx
  ON public.manual_payments (method, lower(btrim(reference)))
  WHERE voided_at IS NULL AND nullif(btrim(reference), '') IS NOT NULL;

ALTER TABLE public.admin_calls     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_spend        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manual_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_calls, public.ad_spend, public.manual_payments FROM anon, authenticated;
GRANT ALL ON public.admin_calls, public.ad_spend, public.manual_payments TO service_role;

-- ── Console sections ───────────────────────────────────────────────────────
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
    'broadcasts', 'leads', 'early_access', 'events',
    'approvals', 'users', 'access', 'support', 'moderation', 'feedback',
    'report_builder', 'errors', 'otp',
    'team'
  ]::TEXT[];
$$;

-- ── Call tracking ──────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_calls_report(
  p_from    DATE,
  p_to      DATE,
  p_outcome TEXT DEFAULT NULL,
  p_purpose TEXT DEFAULT NULL,
  p_search  TEXT DEFAULT NULL,
  p_due     BOOLEAN DEFAULT FALSE,   -- open follow-ups due by today, any call date
  p_limit   INT DEFAULT 50,
  p_offset  INT DEFAULT 0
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
  v_today  DATE := (now() AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_from   TIMESTAMPTZ := (coalesce(p_from, v_today - 29)::timestamp AT TIME ZONE 'Asia/Kolkata');
  v_to     TIMESTAMPTZ := ((coalesce(p_to, v_today) + 1)::timestamp AT TIME ZONE 'Asia/Kolkata');
  v_q      TEXT := nullif(lower(btrim(coalesce(p_search, ''))), '');
  v_result JSONB;
BEGIN
  IF NOT public.admin_has_permission('calls', 'view') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF v_to - v_from > INTERVAL '367 days' THEN RAISE EXCEPTION 'range too large'; END IF;

  WITH named AS (
    SELECT c.*, u.name AS user_name, u.email AS user_email, u.role::TEXT AS user_role, b.name AS called_by_name,
           (c.follow_up_on <= v_today AND NOT c.follow_up_done) IS TRUE AS follow_up_due
    FROM public.admin_calls c
    LEFT JOIN public.profiles u ON u.id = c.user_id
    LEFT JOIN public.profiles b ON b.id = c.called_by
  ),
  ranged AS (SELECT * FROM named WHERE called_at >= v_from AND called_at < v_to),
  filtered AS (
    SELECT * FROM named
    WHERE ((coalesce(p_due, FALSE) AND follow_up_due)
           OR (NOT coalesce(p_due, FALSE) AND called_at >= v_from AND called_at < v_to))
      AND (p_outcome IS NULL OR outcome = p_outcome)
      AND (p_purpose IS NULL OR purpose = p_purpose)
      AND (v_q IS NULL OR lower(contact_name) LIKE '%' || v_q || '%'
                       OR lower(coalesce(user_name, '')) LIKE '%' || v_q || '%'
                       OR coalesce(contact_phone, '') LIKE '%' || v_q || '%'
                       OR lower(coalesce(notes, '')) LIKE '%' || v_q || '%')
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM filtered),
    'summary', jsonb_build_object(
      'calls',     (SELECT count(*) FROM ranged),
      'reached',   (SELECT count(*) FROM ranged WHERE outcome IN ('connected', 'call_back', 'converted', 'not_interested')),
      'converted', (SELECT count(*) FROM ranged WHERE outcome = 'converted'),
      'minutes',   (SELECT coalesce(sum(duration_minutes), 0) FROM ranged),
      'due',       (SELECT count(*) FROM named WHERE follow_up_due)),
    'series', coalesce((SELECT jsonb_agg(jsonb_build_object('day', d, 'reached', r, 'missed', m) ORDER BY d)
                FROM (SELECT to_char((called_at AT TIME ZONE 'Asia/Kolkata')::DATE, 'YYYY-MM-DD') d,
                             count(*) FILTER (WHERE outcome IN ('connected', 'call_back', 'converted', 'not_interested')) r,
                             count(*) FILTER (WHERE outcome IN ('no_answer', 'busy', 'wrong_number')) m
                      FROM ranged GROUP BY 1) x), '[]'::jsonb),
    'by_outcome', coalesce((SELECT jsonb_agg(jsonb_build_object('key', outcome, 'count', n) ORDER BY n DESC)
                    FROM (SELECT outcome, count(*) n FROM ranged GROUP BY 1) x), '[]'::jsonb),
    'by_caller', coalesce((SELECT jsonb_agg(jsonb_build_object('name', nm, 'calls', n, 'converted', cv) ORDER BY n DESC)
                   FROM (SELECT coalesce(called_by_name, 'Removed member') nm, count(*) n,
                                count(*) FILTER (WHERE outcome = 'converted') cv
                         FROM ranged GROUP BY called_by, called_by_name) x), '[]'::jsonb),
    'rows', coalesce((SELECT jsonb_agg(to_jsonb(f) ORDER BY f.called_at DESC, f.id)
              FROM (SELECT * FROM filtered ORDER BY called_at DESC, id LIMIT v_limit OFFSET v_offset) f), '[]'::jsonb)
  ) INTO v_result;
  RETURN v_result;
END;
$$;

-- ── Spent on ads ───────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_ad_spend_report(
  p_from     DATE,
  p_to       DATE,
  p_platform TEXT DEFAULT NULL,
  p_limit    INT DEFAULT 50,
  p_offset   INT DEFAULT 0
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
  v_today  DATE := (now() AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_from   DATE := coalesce(p_from, v_today - 29);
  v_to     DATE := coalesce(p_to, v_today);
  v_result JSONB;
BEGIN
  IF NOT public.admin_has_permission('ad_spend', 'view') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF v_to - v_from > 367 THEN RAISE EXCEPTION 'range too large'; END IF;

  WITH ranged AS (
    SELECT a.*, p.name AS created_by_name FROM public.ad_spend a
    LEFT JOIN public.profiles p ON p.id = a.created_by
    WHERE a.spent_on BETWEEN v_from AND v_to
  ),
  filtered AS (SELECT * FROM ranged WHERE p_platform IS NULL OR platform = p_platform),
  joins AS (
    SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::DATE AS d, count(*) AS n
    FROM public.profiles
    WHERE role::TEXT <> 'admin'
      AND created_at >= (v_from::timestamp AT TIME ZONE 'Asia/Kolkata')
      AND created_at < ((v_to + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
    GROUP BY 1
  ),
  tot AS (SELECT coalesce(sum(amount_paise), 0) spend, (SELECT coalesce(sum(n), 0) FROM joins) joined FROM ranged)
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM filtered),
    'summary', jsonb_build_object(
      'spend_paise', (SELECT spend FROM tot),
      'clicks',      (SELECT coalesce(sum(clicks), 0) FROM ranged),
      'impressions', (SELECT coalesce(sum(impressions), 0) FROM ranged),
      -- Every new account in the range, not only those an ad brought.
      'new_accounts', (SELECT joined FROM tot),
      'cost_per_account_paise', (SELECT round(spend / nullif(joined, 0)) FROM tot),
      -- Sign-ups the ad platform itself reported, and the spend that reported them.
      'reported_signups', (SELECT coalesce(sum(signups), 0) FROM ranged),
      'cost_per_reported_signup_paise', (SELECT round(sum(amount_paise) / nullif(sum(signups), 0)) FROM ranged WHERE signups IS NOT NULL)),
    'by_platform', coalesce((SELECT jsonb_agg(jsonb_build_object(
                       'platform', platform, 'spend_paise', s, 'clicks', c, 'impressions', i, 'signups', g,
                       'cost_per_click_paise', round(sc / nullif(c, 0))) ORDER BY s DESC)
                     FROM (SELECT platform, sum(amount_paise) s, sum(clicks) c, sum(impressions) i, sum(signups) g,
                                  sum(amount_paise) FILTER (WHERE clicks IS NOT NULL) sc
                           FROM ranged GROUP BY 1) x), '[]'::jsonb),
    'series', (SELECT coalesce(jsonb_agg(jsonb_build_object('day', to_char(d, 'YYYY-MM-DD'), 'spend_paise', s, 'new_accounts', n) ORDER BY d), '[]'::jsonb)
               FROM (SELECT g::DATE d,
                            coalesce((SELECT sum(amount_paise) FROM ranged r WHERE r.spent_on = g::DATE), 0) s,
                            coalesce((SELECT n FROM joins j WHERE j.d = g::DATE), 0) n
                     FROM generate_series(v_from::timestamp, v_to::timestamp, INTERVAL '1 day') g) x),
    'rows', coalesce((SELECT jsonb_agg(to_jsonb(f) ORDER BY f.spent_on DESC, f.created_at DESC)
              FROM (SELECT * FROM filtered ORDER BY spent_on DESC, created_at DESC LIMIT v_limit OFFSET v_offset) f), '[]'::jsonb)
  ) INTO v_result;
  RETURN v_result;
END;
$$;

-- ── Manual payments ────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_manual_payments_report(
  p_from    DATE,
  p_to      DATE,
  p_method  TEXT DEFAULT NULL,
  p_purpose TEXT DEFAULT NULL,
  p_search  TEXT DEFAULT NULL,
  p_limit   INT DEFAULT 50,
  p_offset  INT DEFAULT 0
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
  v_today  DATE := (now() AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_from   DATE := coalesce(p_from, v_today - 29);
  v_to     DATE := coalesce(p_to, v_today);
  v_q      TEXT := nullif(lower(btrim(coalesce(p_search, ''))), '');
  v_result JSONB;
BEGIN
  IF NOT public.admin_has_permission('manual_payments', 'view') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF v_to - v_from > 367 THEN RAISE EXCEPTION 'range too large'; END IF;

  WITH ranged AS (
    SELECT m.*, u.name AS user_name, u.email AS user_email, r.name AS recorded_by_name, cp.title AS project_title
    FROM public.manual_payments m
    LEFT JOIN public.profiles u ON u.id = m.user_id
    LEFT JOIN public.profiles r ON r.id = m.recorded_by
    LEFT JOIN public.campaign_projects cp ON cp.id = m.project_id
    WHERE m.paid_on BETWEEN v_from AND v_to
  ),
  good AS (SELECT * FROM ranged WHERE voided_at IS NULL),
  filtered AS (
    SELECT * FROM ranged
    WHERE (p_method IS NULL OR method = p_method) AND (p_purpose IS NULL OR purpose = p_purpose)
      AND (v_q IS NULL OR lower(payer_name) LIKE '%' || v_q || '%'
                       OR lower(coalesce(user_name, '')) LIKE '%' || v_q || '%'
                       OR lower(coalesce(user_email, '')) LIKE '%' || v_q || '%'
                       OR lower(coalesce(reference, '')) LIKE '%' || v_q || '%')
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM filtered),
    'summary', jsonb_build_object(
      'amount_paise', (SELECT coalesce(sum(amount_paise), 0) FROM good),
      'payments',     (SELECT count(*) FROM good),
      'pro_paise',    (SELECT coalesce(sum(amount_paise), 0) FROM good WHERE purpose = 'pro'),
      'pro_payments', (SELECT count(*) FROM good WHERE purpose = 'pro'),
      'voided',       (SELECT count(*) FROM ranged WHERE voided_at IS NOT NULL)),
    'by_method',  coalesce((SELECT jsonb_agg(jsonb_build_object('key', method, 'count', n, 'amount_paise', a) ORDER BY a DESC)
                    FROM (SELECT method, count(*) n, sum(amount_paise) a FROM good GROUP BY 1) x), '[]'::jsonb),
    'by_purpose', coalesce((SELECT jsonb_agg(jsonb_build_object('key', purpose, 'count', n, 'amount_paise', a) ORDER BY a DESC)
                    FROM (SELECT purpose, count(*) n, sum(amount_paise) a FROM good GROUP BY 1) x), '[]'::jsonb),
    'rows', coalesce((SELECT jsonb_agg(to_jsonb(f) ORDER BY f.paid_on DESC, f.created_at DESC)
              FROM (SELECT * FROM filtered ORDER BY paid_on DESC, created_at DESC LIMIT v_limit OFFSET v_offset) f), '[]'::jsonb)
  ) INTO v_result;
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_calls_report(DATE, DATE, TEXT, TEXT, TEXT, BOOLEAN, INT, INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_ad_spend_report(DATE, DATE, TEXT, INT, INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_manual_payments_report(DATE, DATE, TEXT, TEXT, TEXT, INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_calls_report(DATE, DATE, TEXT, TEXT, TEXT, BOOLEAN, INT, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_ad_spend_report(DATE, DATE, TEXT, INT, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_manual_payments_report(DATE, DATE, TEXT, TEXT, TEXT, INT, INT) TO authenticated;

-- ── Payment history: manual payments join the ledger, plus the split-up ─────
CREATE OR REPLACE FUNCTION public.admin_payments_ledger(
  p_from   DATE,
  p_to     DATE,
  p_flow   TEXT DEFAULT NULL,   -- project | pro | manual
  p_status TEXT DEFAULT NULL,   -- pending | abandoned | paid | failed | refunded
  p_search TEXT DEFAULT NULL,   -- name / email / order id / payment id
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
  v_limit  INT := least(greatest(coalesce(p_limit, 50), 1), 1000);
  v_offset INT := greatest(coalesce(p_offset, 0), 0);
  v_from   TIMESTAMPTZ := (coalesce(p_from, current_date - 30)::timestamp AT TIME ZONE 'Asia/Kolkata');
  v_to     TIMESTAMPTZ := ((coalesce(p_to, current_date) + 1)::timestamp AT TIME ZONE 'Asia/Kolkata');
  v_q      TEXT := nullif(lower(trim(coalesce(p_search, ''))), '');
  v_result JSONB;
BEGIN
  IF NOT public.admin_has_permission('payments', 'view') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF v_to - v_from > INTERVAL '367 days' THEN
    RAISE EXCEPTION 'range too large';
  END IF;

  WITH ledger AS (
    SELECT pp.id::TEXT AS id,
           'project'::TEXT AS flow,
           pp.stage_key AS kind,
           pp.amount AS amount_paise,
           pp.currency,
           CASE WHEN pp.status = 'created' AND pp.created_at < now() - INTERVAL '1 hour' THEN 'abandoned'
                WHEN pp.status = 'created' THEN 'pending'
                ELSE pp.status END AS status,
           pp.payer_id,
           CASE WHEN cp.owner_user_id = pp.payer_id THEN cp.counterparty_user_id ELSE cp.owner_user_id END AS payee_id,
           pp.project_id,
           cp.title AS project_title,
           pp.razorpay_order_id,
           pp.razorpay_payment_id,
           pp.failure_reason,
           pp.created_at,
           pp.paid_at,
           'razorpay'::TEXT AS method,
           NULL::TEXT AS typed_name
    FROM public.project_payments pp
    LEFT JOIN public.campaign_projects cp ON cp.id = pp.project_id
    WHERE pp.created_at >= v_from AND pp.created_at < v_to
    UNION ALL
    SELECT po.razorpay_order_id,
           'pro',
           CASE WHEN po.is_renewal THEN 'pro_renewal' ELSE 'pro_new' END,
           po.amount_paise,
           po.currency,
           CASE WHEN po.status = 'created' AND po.created_at < now() - INTERVAL '1 hour' THEN 'abandoned'
                WHEN po.status = 'created' THEN 'pending'
                ELSE po.status END,
           po.user_id,
           NULL::UUID,
           NULL::BIGINT,
           NULL::TEXT,
           po.razorpay_order_id,
           po.razorpay_payment_id,
           po.failure_reason,
           po.created_at,
           po.paid_at,
           'razorpay',
           NULL
    FROM public.pro_orders po
    WHERE po.created_at >= v_from AND po.created_at < v_to
    UNION ALL
    -- Money taken outside Razorpay and typed in by the team (211).
    SELECT mp.id::TEXT, 'manual', 'manual_' || mp.purpose, mp.amount_paise, 'INR', 'paid',
           mp.user_id, NULL::UUID, mp.project_id, cp.title, NULL, mp.reference, NULL,
           mp.created_at, mp.paid_on::timestamp AT TIME ZONE 'Asia/Kolkata', mp.method, mp.payer_name
    FROM public.manual_payments mp
    LEFT JOIN public.campaign_projects cp ON cp.id = mp.project_id
    WHERE mp.voided_at IS NULL
      AND mp.paid_on >= coalesce(p_from, current_date - 30) AND mp.paid_on <= coalesce(p_to, current_date)
  ),
  named AS (
    SELECT l.*, coalesce(payer.name, l.typed_name) AS payer_name, payer.email AS payer_email, payer.role::TEXT AS payer_role,
           payee.name AS payee_name
    FROM ledger l
    LEFT JOIN public.profiles payer ON payer.id = l.payer_id
    LEFT JOIN public.profiles payee ON payee.id = l.payee_id
  ),
  filtered AS (
    SELECT * FROM named
    WHERE (p_flow IS NULL OR flow = p_flow)
      AND (p_status IS NULL OR status = p_status)
      AND (v_q IS NULL
           OR lower(coalesce(payer_name, '')) LIKE '%' || v_q || '%'
           OR lower(coalesce(payer_email, '')) LIKE '%' || v_q || '%'
           OR lower(coalesce(payee_name, '')) LIKE '%' || v_q || '%'
           OR lower(coalesce(razorpay_order_id, '')) LIKE '%' || v_q || '%'
           OR lower(coalesce(razorpay_payment_id, '')) LIKE '%' || v_q || '%'
           OR lower(coalesce(project_title, '')) LIKE '%' || v_q || '%')
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM filtered),
    'summary', jsonb_build_object(
      'gmv_paise',        (SELECT coalesce(sum(amount_paise), 0) FROM named WHERE flow = 'project' AND status = 'paid'),
      'pro_revenue_paise',(SELECT coalesce(sum(amount_paise), 0) FROM named WHERE flow = 'pro' AND status = 'paid'),
      'manual_paise',     (SELECT coalesce(sum(amount_paise), 0) FROM named WHERE flow = 'manual'),
      'total_paise',      (SELECT coalesce(sum(amount_paise), 0) FROM named WHERE status = 'paid'),
      'paid',      (SELECT count(*) FROM named WHERE status = 'paid'),
      'failed',    (SELECT count(*) FROM named WHERE status = 'failed'),
      'pending',   (SELECT count(*) FROM named WHERE status = 'pending'),
      'abandoned', (SELECT count(*) FROM named WHERE status = 'abandoned'),
      'refunded',  (SELECT count(*) FROM named WHERE status = 'refunded'),
      'pro_new',     (SELECT count(*) FROM named WHERE kind = 'pro_new' AND status = 'paid'),
      'pro_renewals',(SELECT count(*) FROM named WHERE kind = 'pro_renewal' AND status = 'paid'),
      'success_rate', (SELECT CASE WHEN count(*) FILTER (WHERE status IN ('paid', 'failed', 'abandoned')) = 0 THEN NULL
                              ELSE round(100.0 * count(*) FILTER (WHERE status = 'paid')
                                   / count(*) FILTER (WHERE status IN ('paid', 'failed', 'abandoned')), 1) END
                       FROM named WHERE flow <> 'manual'),
      'avg_project_payment_paise', (SELECT round(avg(amount_paise)) FROM named WHERE flow = 'project' AND status = 'paid')
    ),
    -- Money received, split three ways. Each list adds up to total_paise.
    'split', (SELECT jsonb_build_object(
        'flow',   (SELECT coalesce(jsonb_agg(jsonb_build_object('key', k, 'count', c, 'amount_paise', a) ORDER BY a DESC), '[]'::jsonb)
                   FROM (SELECT flow k, count(*) c, sum(amount_paise) a FROM named WHERE status = 'paid' GROUP BY 1) x),
        'method', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', k, 'count', c, 'amount_paise', a) ORDER BY a DESC), '[]'::jsonb)
                   FROM (SELECT method k, count(*) c, sum(amount_paise) a FROM named WHERE status = 'paid' GROUP BY 1) x),
        'kind',   (SELECT coalesce(jsonb_agg(jsonb_build_object('key', k, 'count', c, 'amount_paise', a) ORDER BY a DESC), '[]'::jsonb)
                   FROM (SELECT kind k, count(*) c, sum(amount_paise) a FROM named WHERE status = 'paid' GROUP BY 1) x))),
    'by_kind', COALESCE((SELECT jsonb_agg(jsonb_build_object('kind', kind, 'paid', paid, 'failed', failed, 'amount_paise', amt) ORDER BY amt DESC)
                  FROM (SELECT kind, count(*) FILTER (WHERE status = 'paid') paid,
                               count(*) FILTER (WHERE status IN ('failed', 'abandoned')) failed,
                               coalesce(sum(amount_paise) FILTER (WHERE status = 'paid'), 0) amt
                        FROM named GROUP BY kind) x), '[]'::jsonb),
    'series', COALESCE((SELECT jsonb_agg(jsonb_build_object('day', d, 'project_paise', pj, 'pro_paise', pr, 'manual_paise', mn,
                                                            'paid', pd, 'failed', fl) ORDER BY d)
                 FROM (SELECT to_char((coalesce(paid_at, created_at) AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') d,
                              coalesce(sum(amount_paise) FILTER (WHERE flow = 'project' AND status = 'paid'), 0) pj,
                              coalesce(sum(amount_paise) FILTER (WHERE flow = 'pro' AND status = 'paid'), 0) pr,
                              coalesce(sum(amount_paise) FILTER (WHERE flow = 'manual'), 0) mn,
                              count(*) FILTER (WHERE status = 'paid') pd,
                              count(*) FILTER (WHERE status IN ('failed', 'abandoned')) fl
                       FROM named GROUP BY 1) x), '[]'::jsonb),
    'failure_reasons', COALESCE((SELECT jsonb_agg(jsonb_build_object('reason', r, 'count', c) ORDER BY c DESC)
                          FROM (SELECT coalesce(failure_reason, CASE WHEN status = 'abandoned' THEN 'Checkout not completed' ELSE 'Unknown' END) r,
                                       count(*) c
                                FROM named WHERE status IN ('failed', 'abandoned') GROUP BY 1) x), '[]'::jsonb),
    'rows', COALESCE((SELECT jsonb_agg(to_jsonb(f) ORDER BY f.created_at DESC)
               FROM (SELECT * FROM filtered ORDER BY created_at DESC LIMIT v_limit OFFSET v_offset) f), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;

-- ── Pro subscribers: how each one pays ─────────────────────────────────────
-- A new argument is a new signature, so the old one goes first.
DROP FUNCTION IF EXISTS public.admin_pro_subscribers(TEXT, INT, INT, INT);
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
             WHEN s.razorpay_subscription_id IS NOT NULL AND NOT s.cancel_at_period_end THEN 'autopay'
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
    WHERE s.tier = 'pro'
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
               'pay_mode', pay_mode, 'payments', payments, 'paid_paise', paid_paise + offline_paise, 'first_paid_at', first_paid_at,
               'last_paid_at', last_paid_at, 'last_active_at', last_active_at, 'last_reminded_at', last_reminded_at
             ) ORDER BY current_period_end ASC NULLS LAST)
             FROM (SELECT * FROM filtered ORDER BY current_period_end ASC NULLS LAST LIMIT v_limit OFFSET v_offset) f), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_pro_subscribers(TEXT, INT, INT, INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_pro_subscribers(TEXT, INT, INT, INT, TEXT) TO authenticated;
