-- 280: Pro at a special price for a longer time, for the first N customers.
--
-- Asked for by the owner 2026-12-31: Rs 999 buys a year instead of a month, for
-- the first 1,000 customers. Off until a super admin turns it on.
--
-- 1. What is being sold comes from one place, pro_terms_for(): the offer while
--    it is open to that person, the normal price otherwise.
-- 2. How long a payment lasts is written on the order, the request or the typed-in
--    payment itself, so a later change never touches what somebody already bought.
-- 3. The limit is counted from the payments, not from a counter. The offer row is
--    locked while a place is taken, so two people cannot both take the last one.

-- ── 1. Settings ────────────────────────────────────────────────────────────
ALTER TABLE public.billing_settings
  ADD COLUMN IF NOT EXISTS pro_period_days INT NOT NULL DEFAULT 30
    CHECK (pro_period_days BETWEEN 1 AND 731);

CREATE TABLE IF NOT EXISTS public.pro_offer (
  id            BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  enabled       BOOLEAN NOT NULL DEFAULT FALSE,
  price_paise   INT NOT NULL DEFAULT 99900 CHECK (price_paise BETWEEN 100 AND 100000000),
  period_days   INT NOT NULL DEFAULT 365 CHECK (period_days BETWEEN 1 AND 731),
  max_customers INT NOT NULL DEFAULT 1000 CHECK (max_customers BETWEEN 1 AND 1000000),
  ends_at       TIMESTAMPTZ,
  updated_by    UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO public.pro_offer (id) VALUES (TRUE) ON CONFLICT (id) DO NOTHING;
-- Server only: the limit is never shown to customers.
ALTER TABLE public.pro_offer ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pro_offer FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.pro_offer TO service_role;

-- ── 2. The length of what was bought ───────────────────────────────────────
ALTER TABLE public.pro_orders
  ADD COLUMN IF NOT EXISTS period_days INT NOT NULL DEFAULT 30 CHECK (period_days BETWEEN 1 AND 731),
  ADD COLUMN IF NOT EXISTS offer       BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.manual_payments
  -- NULL: typed in before this, or with an end date only.
  ADD COLUMN IF NOT EXISTS period_days INT CHECK (period_days BETWEEN 1 AND 3700),
  ADD COLUMN IF NOT EXISTS offer       BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.subscription_requests
  -- Both set while the request is at the offer price; both NULL otherwise.
  ADD COLUMN IF NOT EXISTS offer_paise INT CHECK (offer_paise > 0),
  ADD COLUMN IF NOT EXISTS offer_days  INT CHECK (offer_days BETWEEN 1 AND 731);
ALTER TABLE public.subscription_requests DROP CONSTRAINT IF EXISTS subscription_requests_offer_whole;
ALTER TABLE public.subscription_requests
  ADD CONSTRAINT subscription_requests_offer_whole CHECK ((offer_paise IS NULL) = (offer_days IS NULL));

CREATE INDEX IF NOT EXISTS pro_orders_offer_idx ON public.pro_orders (status, created_at) WHERE offer;

-- ── 3. Who has taken a place ───────────────────────────────────────────────
-- paid: bought it. held: a checkout opened in the last 30 minutes, or a request to
-- the team that moved in the last 7 days. Test accounts never use up a place.
CREATE OR REPLACE FUNCTION public.pro_offer_taken(p_except UUID DEFAULT NULL)
RETURNS TABLE (paid INT, held INT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH bought AS (
    -- Somebody who deleted their account was still a customer.
    SELECT coalesce(o.user_id::TEXT, o.razorpay_order_id) AS who
      FROM public.pro_orders o WHERE o.offer AND o.status = 'paid' AND o.user_id IS DISTINCT FROM p_except
    UNION
    SELECT coalesce(m.user_id::TEXT, m.id::TEXT)
      FROM public.manual_payments m WHERE m.offer AND m.voided_at IS NULL AND m.user_id IS DISTINCT FROM p_except
  ), waiting AS (
    SELECT o.user_id::TEXT AS who
      FROM public.pro_orders o
     WHERE o.offer AND o.status <> 'paid' AND o.created_at > now() - INTERVAL '30 minutes'
       AND o.user_id IS DISTINCT FROM p_except
    UNION
    SELECT r.user_id::TEXT
      FROM public.subscription_requests r
     WHERE r.offer_paise IS NOT NULL AND r.status IN ('pending', 'contacted')
       -- A receipt means they have already paid: that place is theirs.
       AND (r.receipt_at IS NOT NULL OR greatest(r.created_at, r.payment_sent_at) > now() - INTERVAL '7 days')
       AND r.user_id IS DISTINCT FROM p_except
  ), test AS (
    SELECT p.id::TEXT AS who FROM public.profiles p WHERE p.is_test_user
  )
  SELECT (SELECT count(*) FROM bought WHERE who NOT IN (SELECT who FROM test))::INT,
         (SELECT count(*) FROM waiting
           WHERE who IS NOT NULL AND who NOT IN (SELECT who FROM bought) AND who NOT IN (SELECT who FROM test))::INT;
$$;

-- ── 4. What this person pays, and for how long ─────────────────────────────
-- { paise, currency, days, offer, order_id }. `order_id` is an order they opened a
-- moment ago and did not pay: paying that one again, not a new one, is what stops
-- a double charge, and it keeps the price they were shown even if the offer ends.
-- One offer per customer: paying again after the year is at the normal price.
CREATE OR REPLACE FUNCTION public.pro_terms_for(p_user UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  s        public.billing_settings%ROWTYPE;
  o        public.pro_offer%ROWTYPE;
  v_open   public.pro_orders%ROWTYPE;
  v_offer  BOOLEAN := FALSE;
  v_paise  INT;
  v_days   INT;
BEGIN
  SELECT * INTO s FROM public.billing_settings WHERE id;
  SELECT * INTO v_open FROM public.pro_orders
   WHERE user_id = p_user AND offer AND status <> 'paid' AND created_at > now() - INTERVAL '30 minutes'
   ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('paise', v_open.amount_paise, 'currency', v_open.currency,
      'days', v_open.period_days, 'offer', TRUE, 'order_id', v_open.razorpay_order_id);
  END IF;

  -- Already asked the team at the offer price: the same promise online.
  SELECT offer_paise, offer_days INTO v_paise, v_days FROM public.subscription_requests
   WHERE user_id = p_user AND offer_paise IS NOT NULL AND status IN ('pending', 'contacted') LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('paise', v_paise, 'currency', s.pro_currency, 'days', v_days, 'offer', TRUE, 'order_id', NULL);
  END IF;

  SELECT * INTO o FROM public.pro_offer WHERE id;
  v_offer := coalesce(o.enabled, FALSE)
    AND (o.ends_at IS NULL OR o.ends_at > now())
    AND public.billing_applies(p_user)
    AND NOT EXISTS (SELECT 1 FROM public.pro_orders x WHERE x.user_id = p_user AND x.offer AND x.status = 'paid')
    AND NOT EXISTS (SELECT 1 FROM public.manual_payments m WHERE m.user_id = p_user AND m.offer AND m.voided_at IS NULL)
    AND (SELECT t.paid + t.held < o.max_customers FROM public.pro_offer_taken(p_user) t);
  v_paise := CASE WHEN v_offer THEN o.price_paise ELSE s.pro_price_paise END;
  v_days  := CASE WHEN v_offer THEN o.period_days ELSE s.pro_period_days END;

  SELECT * INTO v_open FROM public.pro_orders
   WHERE user_id = p_user AND NOT v_offer AND NOT offer AND status <> 'paid'
     AND amount_paise = v_paise AND period_days = v_days AND currency = s.pro_currency
     AND created_at > now() - INTERVAL '30 minutes'
   ORDER BY created_at DESC LIMIT 1;
  RETURN jsonb_build_object('paise', v_paise, 'currency', s.pro_currency, 'days', v_days,
    'offer', v_offer, 'order_id', v_open.razorpay_order_id);
END;
$$;

-- ── 5. Taking a place ──────────────────────────────────────────────────────
-- A new argument is a new signature, so the old ones go first. The defaults keep
-- a server that is still on the old code working while this deploys.
DROP FUNCTION IF EXISTS public.record_pro_order(TEXT, UUID, INTEGER, TEXT);
CREATE OR REPLACE FUNCTION public.record_pro_order(
  p_order_id    TEXT,
  p_user_id     UUID,
  p_amount      INTEGER,
  p_currency    TEXT,
  p_period_days INTEGER DEFAULT 30,
  p_offer       BOOLEAN DEFAULT FALSE
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v JSONB;
BEGIN
  IF p_offer THEN
    -- One at a time from here on: the next caller sees this row once we commit.
    PERFORM 1 FROM public.pro_offer WHERE id FOR UPDATE;
    v := public.pro_terms_for(p_user_id);
    IF NOT (v->>'offer')::BOOLEAN OR (v->>'paise')::INT <> p_amount OR (v->>'days')::INT <> p_period_days THEN
      RAISE EXCEPTION 'offer_over';
    END IF;
  END IF;
  INSERT INTO public.pro_orders (razorpay_order_id, user_id, amount_paise, currency, period_days, offer, is_renewal)
  VALUES (p_order_id, p_user_id, p_amount, COALESCE(p_currency, 'INR'), p_period_days, p_offer,
          EXISTS (SELECT 1 FROM public.pro_orders WHERE user_id = p_user_id AND status = 'paid'))
  ON CONFLICT (razorpay_order_id) DO NOTHING;
END;
$$;

DROP FUNCTION IF EXISTS public.settle_pro_order(TEXT, UUID, TEXT, TEXT, INTEGER, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.settle_pro_order(
  p_order_id    TEXT,
  p_user_id     UUID,
  p_status      TEXT,           -- paid | failed
  p_payment_id  TEXT,
  p_amount      INTEGER,
  p_currency    TEXT,
  p_reason      TEXT,
  -- Only used when the order was never written down at checkout.
  p_period_days INTEGER DEFAULT 30,
  p_offer       BOOLEAN DEFAULT FALSE
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_order_id IS NULL OR p_status NOT IN ('paid', 'failed') THEN
    RETURN;
  END IF;

  INSERT INTO public.pro_orders (razorpay_order_id, user_id, amount_paise, currency, period_days, offer, is_renewal)
  VALUES (p_order_id,
          CASE WHEN EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id) THEN p_user_id END,
          COALESCE(p_amount, 0), COALESCE(p_currency, 'INR'), COALESCE(p_period_days, 30), COALESCE(p_offer, FALSE),
          EXISTS (SELECT 1 FROM public.pro_orders WHERE user_id = p_user_id AND status = 'paid'))
  ON CONFLICT (razorpay_order_id) DO NOTHING;

  UPDATE public.pro_orders
     SET status = CASE
                    -- A late failure for an order that was ultimately paid on retry
                    -- must not undo the payment.
                    WHEN status = 'paid' THEN 'paid'
                    ELSE p_status END,
         razorpay_payment_id = CASE WHEN p_status = 'paid' THEN COALESCE(p_payment_id, razorpay_payment_id)
                                    ELSE razorpay_payment_id END,
         paid_at = CASE WHEN p_status = 'paid' THEN COALESCE(paid_at, now()) ELSE paid_at END,
         failure_reason = CASE WHEN p_status = 'failed' AND status <> 'paid'
                               THEN left(p_reason, 300) ELSE failure_reason END,
         amount_paise = CASE WHEN p_status = 'paid' AND p_amount IS NOT NULL THEN p_amount ELSE amount_paise END,
         updated_at = now()
   WHERE razorpay_order_id = p_order_id;
END;
$$;

-- An open request to the team gets the offer. Asking twice changes nothing.
CREATE OR REPLACE FUNCTION public.claim_pro_offer(p_request UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE r public.subscription_requests%ROWTYPE; v JSONB;
BEGIN
  PERFORM 1 FROM public.pro_offer WHERE id FOR UPDATE;
  SELECT * INTO r FROM public.subscription_requests WHERE id = p_request FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'request_not_found'; END IF;
  IF r.status NOT IN ('pending', 'contacted') THEN RAISE EXCEPTION 'request_closed'; END IF;
  IF r.offer_paise IS NULL THEN
    v := public.pro_terms_for(r.user_id);
    IF NOT (v->>'offer')::BOOLEAN THEN RAISE EXCEPTION 'offer_over'; END IF;
    UPDATE public.subscription_requests
       SET offer_paise = (v->>'paise')::INT, offer_days = (v->>'days')::INT,
           -- Older apps and the payment page read the length in months.
           months = least(24, greatest(1, round((v->>'days')::INT / 30.4375)))
     WHERE id = p_request RETURNING * INTO r;
  END IF;
  RETURN jsonb_build_object('paise', r.offer_paise, 'days', r.offer_days, 'months', r.months);
END;
$$;

-- ── 6. Online payment: what it writes on the plan ──────────────────────────
-- As in 115, and:
--   * a payment marks the plan as paid online from today. Before this, somebody
--     who once had a free plan stayed "given by the team" after paying;
--   * it says the plan does not renew by itself, because an order never does;
--   * it never shortens a plan, and a card that fails never ends one that is on.
CREATE OR REPLACE FUNCTION public.apply_billing_event(
  p_event_id    TEXT,
  p_user_id     UUID,
  p_kind        TEXT,
  p_payload     JSONB,
  p_status      TEXT,
  p_tier        public.plan_tier,
  p_period_end  TIMESTAMPTZ,
  p_grace_until TIMESTAMPTZ,
  p_cancel_at_period_end BOOLEAN,
  p_subscription_id TEXT,
  p_customer_id     TEXT,
  p_event_at    TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sub  public.subscriptions%ROWTYPE;
  v_live BOOLEAN;
  v_paid BOOLEAN := p_status = 'active' AND p_period_end IS NOT NULL;
BEGIN
  -- Idempotency first. If this event id has been seen, stop.
  BEGIN
    INSERT INTO public.billing_events (razorpay_event_id, user_id, kind, payload)
    VALUES (p_event_id, p_user_id, p_kind, p_payload);
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('applied', FALSE, 'reason', 'duplicate_event');
  END;

  IF p_user_id IS NULL THEN
    RETURN jsonb_build_object('applied', FALSE, 'reason', 'unknown_user');
  END IF;

  SELECT * INTO v_sub FROM public.subscriptions WHERE user_id = p_user_id FOR UPDATE;
  IF v_sub.last_event_at IS NOT NULL AND p_event_at IS NOT NULL AND p_event_at < v_sub.last_event_at THEN
    RETURN jsonb_build_object('applied', FALSE, 'reason', 'stale_event');
  END IF;

  v_live := coalesce(v_sub.tier = 'pro' AND v_sub.status IN ('active', 'authenticated')
                     AND v_sub.current_period_end > now(), FALSE);
  IF v_live AND NOT v_paid THEN
    RETURN jsonb_build_object('applied', FALSE, 'reason', 'plan_still_on');
  END IF;

  INSERT INTO public.subscriptions AS s (
    user_id, tier, status, razorpay_subscription_id, razorpay_customer_id,
    current_period_end, grace_until, cancel_at_period_end, last_event_at, updated_at,
    manual, provider, starts_at, auto_renewing
  ) VALUES (
    p_user_id, p_tier, p_status, p_subscription_id, p_customer_id,
    p_period_end, p_grace_until, COALESCE(p_cancel_at_period_end, FALSE),
    p_event_at, now(),
    FALSE, 'razorpay', CASE WHEN v_paid THEN now() END, CASE WHEN v_paid THEN p_subscription_id IS NOT NULL END
  )
  ON CONFLICT (user_id) DO UPDATE SET
    tier                     = EXCLUDED.tier,
    status                   = EXCLUDED.status,
    razorpay_subscription_id = COALESCE(EXCLUDED.razorpay_subscription_id, s.razorpay_subscription_id),
    razorpay_customer_id     = COALESCE(EXCLUDED.razorpay_customer_id,     s.razorpay_customer_id),
    current_period_end       = CASE WHEN v_live THEN greatest(s.current_period_end, EXCLUDED.current_period_end)
                                    ELSE COALESCE(EXCLUDED.current_period_end, s.current_period_end) END,
    grace_until              = EXCLUDED.grace_until,
    cancel_at_period_end     = EXCLUDED.cancel_at_period_end,
    last_event_at            = COALESCE(EXCLUDED.last_event_at, s.last_event_at),
    updated_at               = now(),
    manual                   = CASE WHEN v_paid THEN FALSE ELSE s.manual END,
    provider                 = CASE WHEN v_paid THEN 'razorpay' ELSE s.provider END,
    -- Razorpay tells us about one payment twice; the second must not move the start.
    starts_at                = CASE WHEN NOT v_paid THEN s.starts_at
                                    WHEN v_live AND NOT s.manual THEN coalesce(s.starts_at, now())
                                    ELSE now() END,
    auto_renewing            = CASE WHEN v_paid THEN EXCLUDED.auto_renewing ELSE s.auto_renewing END,
    granted_by               = CASE WHEN v_paid THEN NULL ELSE s.granted_by END,
    grant_note               = CASE WHEN v_paid THEN NULL ELSE s.grant_note END;

  RETURN jsonb_build_object('applied', TRUE, 'tier', p_tier, 'status', p_status);
END;
$$;
REVOKE ALL ON FUNCTION public.apply_billing_event(
  TEXT, UUID, TEXT, JSONB, TEXT, public.plan_tier, TIMESTAMPTZ, TIMESTAMPTZ,
  BOOLEAN, TEXT, TEXT, TIMESTAMPTZ
) FROM PUBLIC, authenticated, anon;

-- Plans already paid online: say when they started and that they do not renew.
UPDATE public.subscriptions s
   SET auto_renewing = FALSE,
       starts_at = coalesce((SELECT max(o.paid_at) FROM public.pro_orders o WHERE o.user_id = s.user_id AND o.status = 'paid'), s.starts_at)
 WHERE s.provider = 'razorpay' AND NOT s.manual AND s.razorpay_subscription_id IS NULL AND s.auto_renewing IS NULL;

-- ── 7. The team says the money is here ─────────────────────────────────────
-- As in 236. A request at the offer price gets the days it was promised, and the
-- payment is written down with its length, which is what the reports read.
CREATE OR REPLACE FUNCTION public.approve_subscription_request(
  p_id           UUID,
  p_actor        UUID,
  p_amount_paise BIGINT      DEFAULT NULL,   -- NULL: Pro given without a payment
  p_method       TEXT        DEFAULT 'upi',
  p_reference    TEXT        DEFAULT NULL,
  p_starts_at    TIMESTAMPTZ DEFAULT NULL,
  p_ends_at      TIMESTAMPTZ DEFAULT NULL,
  p_note         TEXT        DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req     public.subscription_requests%ROWTYPE;
  v_sub     public.subscriptions%ROWTYPE;
  v_live    BOOLEAN;
  v_starts  TIMESTAMPTZ;
  v_from    TIMESTAMPTZ;
  v_ends    TIMESTAMPTZ;
  v_payment UUID;
BEGIN
  SELECT * INTO v_req FROM public.subscription_requests WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'request_not_found'; END IF;
  IF v_req.status NOT IN ('pending', 'contacted') THEN RAISE EXCEPTION 'request_closed'; END IF;

  SELECT * INTO v_sub FROM public.subscriptions WHERE user_id = v_req.user_id FOR UPDATE;
  v_live := coalesce(v_sub.status = 'active' AND v_sub.current_period_end > now(), FALSE);
  IF v_live AND NOT coalesce(v_sub.manual, FALSE) AND v_sub.provider IN ('razorpay', 'google_play') THEN
    RAISE EXCEPTION 'pays_automatically';
  END IF;

  -- Days already paid for are kept: the new ones are added after them.
  v_starts := coalesce(p_starts_at, CASE WHEN v_live THEN coalesce(v_sub.starts_at, now()) ELSE now() END);
  v_from := CASE WHEN p_starts_at IS NULL AND v_live THEN v_sub.current_period_end ELSE v_starts END;
  v_ends := coalesce(p_ends_at, v_from + CASE WHEN v_req.offer_days IS NOT NULL THEN make_interval(days => v_req.offer_days)
                                              ELSE make_interval(months => v_req.months) END);
  IF v_ends <= v_starts THEN RAISE EXCEPTION 'bad_dates'; END IF;

  IF p_amount_paise IS NOT NULL THEN
    INSERT INTO public.manual_payments
      (user_id, payer_name, purpose, amount_paise, method, reference, paid_on, pro_until, note, recorded_by, period_days, offer)
    SELECT v_req.user_id, coalesce(nullif(btrim(left(p.name, 120)), ''), 'Creator'), 'pro', p_amount_paise, p_method,
           nullif(btrim(p_reference), ''),
           (coalesce(v_req.receipt_at, now()) AT TIME ZONE 'Asia/Kolkata')::DATE, v_ends, 'Pro request', p_actor,
           least(3700, greatest(1, round(extract(epoch FROM v_ends - least(v_from, v_ends - INTERVAL '1 day')) / 86400)))::INT,
           v_req.offer_paise IS NOT NULL
      FROM public.profiles p WHERE p.id = v_req.user_id
    RETURNING id INTO v_payment;
  END IF;

  INSERT INTO public.subscriptions
    (user_id, tier, status, manual, provider, starts_at, current_period_end, grace_until,
     cancel_at_period_end, auto_renewing, granted_by, grant_note)
  VALUES
    (v_req.user_id, 'pro', 'active', TRUE, 'manual', v_starts, v_ends, NULL,
     TRUE, FALSE, p_actor, coalesce(nullif(btrim(p_note), ''), 'Approved subscription request'))
  ON CONFLICT (user_id) DO UPDATE SET
    tier = EXCLUDED.tier, status = EXCLUDED.status, manual = EXCLUDED.manual, provider = EXCLUDED.provider,
    starts_at = EXCLUDED.starts_at, current_period_end = EXCLUDED.current_period_end, grace_until = NULL,
    cancel_at_period_end = TRUE, auto_renewing = FALSE,
    granted_by = EXCLUDED.granted_by, grant_note = EXCLUDED.grant_note;

  UPDATE public.subscription_requests
     SET status = 'approved', admin_note = nullif(btrim(p_note), ''), handled_by = p_actor, handled_at = now()
   WHERE id = p_id;

  RETURN jsonb_build_object('user_id', v_req.user_id, 'ends_at', v_ends, 'payment_id', v_payment);
EXCEPTION WHEN unique_violation THEN
  -- manual_payments_reference_idx: this UPI or bank reference was used before.
  RAISE EXCEPTION 'reference_used';
END;
$$;

-- ── 8. For the console ─────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.pro_offer_state()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'enabled', o.enabled, 'price_paise', o.price_paise, 'period_days', o.period_days,
    'max_customers', o.max_customers, 'ends_at', o.ends_at, 'paid', t.paid, 'held', t.held,
    'open', o.enabled AND (o.ends_at IS NULL OR o.ends_at > now()) AND t.paid + t.held < o.max_customers)
  FROM public.pro_offer o, public.pro_offer_taken() t WHERE o.id;
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'pro_offer_taken(uuid)', 'pro_terms_for(uuid)', 'pro_offer_state()', 'claim_pro_offer(uuid)',
    'record_pro_order(text,uuid,integer,text,integer,boolean)',
    'settle_pro_order(text,uuid,text,text,integer,text,text,integer,boolean)',
    'approve_subscription_request(uuid,uuid,bigint,text,text,timestamptz,timestamptz,text)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
