-- 236: collect the money for a Pro request (212).
--
-- A creator asks for Pro; the team sends them a payment card with the amount;
-- they pay by UPI or bank transfer on /pay/<pay_token> and add the receipt; the
-- team checks the money arrived and gives Pro.
--
-- `status` keeps its old values, because installed apps read it: a request with
-- a card sent is still `contacted`. Where the payment is up to is in the new
-- columns: payment_sent_at (card sent) and receipt_at (receipt waiting for us).

ALTER TABLE public.subscription_requests
  ADD COLUMN IF NOT EXISTS amount_paise     BIGINT CHECK (amount_paise BETWEEN 100 AND 100000000),
  ADD COLUMN IF NOT EXISTS pay_token        TEXT,
  ADD COLUMN IF NOT EXISTS payment_sent_at  TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS payment_message  TEXT CHECK (char_length(payment_message) <= 300),
  ADD COLUMN IF NOT EXISTS paid_method      TEXT CHECK (paid_method IN ('upi', 'bank_transfer')),
  ADD COLUMN IF NOT EXISTS paid_reference   TEXT CHECK (char_length(paid_reference) <= 100),
  ADD COLUMN IF NOT EXISTS receipt_path     TEXT CHECK (char_length(receipt_path) <= 200),
  ADD COLUMN IF NOT EXISTS receipt_at       TIMESTAMPTZ,
  -- Why the last receipt was sent back, in words the creator reads.
  ADD COLUMN IF NOT EXISTS receipt_problem  TEXT CHECK (char_length(receipt_problem) <= 300);

CREATE UNIQUE INDEX IF NOT EXISTS subscription_requests_pay_token_idx
  ON public.subscription_requests (pay_token) WHERE pay_token IS NOT NULL;

-- Where the money goes. One row, server only: this decides whose account
-- customers pay into, so only a super admin may change it (the API checks).
CREATE TABLE IF NOT EXISTS public.pro_payment_details (
  id           BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  upi_id       TEXT CHECK (char_length(upi_id) <= 120),
  payee_name   TEXT CHECK (char_length(payee_name) <= 80),
  bank_details TEXT CHECK (char_length(bank_details) <= 600),
  updated_by   UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pro_payment_details_updated_by_idx ON public.pro_payment_details (updated_by);
ALTER TABLE public.pro_payment_details ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pro_payment_details FROM anon, authenticated;
GRANT ALL ON public.pro_payment_details TO service_role;

-- Receipts show names and account numbers: private, no policies, so only the
-- server's short-lived links open them.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('pro-receipts', 'pro-receipts', FALSE, 10485760,
        ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
ON CONFLICT (id) DO UPDATE
  SET public = FALSE, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

-- ── The team: "the money is here" ──────────────────────────────────────────
-- One transaction: the payment goes in the books, Pro starts, the request
-- closes. Before this the payment was never written down, so revenue read 0.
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

  -- Days already paid for are kept: the new months are added after them.
  v_starts := coalesce(p_starts_at, CASE WHEN v_live THEN coalesce(v_sub.starts_at, now()) ELSE now() END);
  v_ends := coalesce(p_ends_at,
    CASE WHEN p_starts_at IS NULL AND v_live THEN v_sub.current_period_end ELSE v_starts END
      + make_interval(months => v_req.months));
  IF v_ends <= v_starts THEN RAISE EXCEPTION 'bad_dates'; END IF;

  IF p_amount_paise IS NOT NULL THEN
    INSERT INTO public.manual_payments
      (user_id, payer_name, purpose, amount_paise, method, reference, paid_on, pro_until, note, recorded_by)
    SELECT v_req.user_id, coalesce(nullif(btrim(left(p.name, 120)), ''), 'Creator'), 'pro', p_amount_paise, p_method,
           nullif(btrim(p_reference), ''),
           (coalesce(v_req.receipt_at, now()) AT TIME ZONE 'Asia/Kolkata')::DATE, v_ends, 'Pro request', p_actor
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
REVOKE ALL ON FUNCTION public.approve_subscription_request(UUID, UUID, BIGINT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_subscription_request(UUID, UUID, BIGINT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT)
  TO service_role;
