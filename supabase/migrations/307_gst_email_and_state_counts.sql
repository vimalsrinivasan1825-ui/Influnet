-- 307: GST on Pro, a creator's public email, and two counts for the dashboard.
-- Asked for by the client team on 2 January 2027.
--
-- 1. The Pro price is before GST. `pro_terms_for()` stays the only place that says
--    what somebody pays, and its `paise` is now price + GST: ₹999 + 18% = ₹1,178.82.
--    An order or a request opened at the old amount keeps it.
-- 2. `influencer_profiles.public_email`: shown to anybody who opens the page. NULL, the
--    default for everyone, shows nothing. Only the creator sets it.
-- 3. Creators by state, and how many still have their Influnet link on Instagram.

-- ── 1. GST ─────────────────────────────────────────────────────────────────
-- Not gst_rate_percent: that one is for invoices between a creator and a brand.
ALTER TABLE public.billing_settings
  ADD COLUMN IF NOT EXISTS pro_gst_percent NUMERIC(5,2) NOT NULL DEFAULT 18 CHECK (pro_gst_percent BETWEEN 0 AND 50);
ALTER TABLE public.pro_orders
  ADD COLUMN IF NOT EXISTS gst_paise INT NOT NULL DEFAULT 0 CHECK (gst_paise >= 0);
ALTER TABLE public.subscription_requests
  ADD COLUMN IF NOT EXISTS offer_gst_paise INT NOT NULL DEFAULT 0 CHECK (offer_gst_paise >= 0);

CREATE OR REPLACE FUNCTION public.pro_gst_on(p_paise INT)
RETURNS INT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT round(p_paise * s.pro_gst_percent / 100)::INT FROM public.billing_settings s WHERE s.id;
$$;

-- `paise` is what is paid. `gst_paise` is the part of it that is GST, and
-- `normal_paise` what the normal plan costs, GST included.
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
  v_gst    INT;
  v_days   INT;
  v_normal JSONB;
BEGIN
  SELECT * INTO s FROM public.billing_settings WHERE id;
  v_normal := jsonb_build_object('normal_paise', s.pro_price_paise + public.pro_gst_on(s.pro_price_paise),
                                 'normal_gst_paise', public.pro_gst_on(s.pro_price_paise));
  -- An offer order they have open.
  SELECT * INTO v_open FROM public.pro_orders
   WHERE user_id = p_user AND offer AND status <> 'paid' AND created_at > now() - INTERVAL '30 minutes'
   ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN
    RETURN v_normal || jsonb_build_object('paise', v_open.amount_paise, 'gst_paise', v_open.gst_paise, 'currency', v_open.currency,
      'days', v_open.period_days, 'offer', TRUE, 'order_id', v_open.razorpay_order_id);
  END IF;

  -- The team already promised it to them.
  SELECT offer_paise, offer_gst_paise, offer_days INTO v_paise, v_gst, v_days FROM public.subscription_requests
   WHERE user_id = p_user AND offer_paise IS NOT NULL AND status IN ('pending', 'contacted') LIMIT 1;
  IF FOUND THEN
    RETURN v_normal || jsonb_build_object('paise', v_paise, 'gst_paise', v_gst, 'currency', s.pro_currency, 'days', v_days, 'offer', TRUE, 'order_id', NULL);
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
  v_gst   := public.pro_gst_on(v_paise);
  v_paise := v_paise + v_gst;

  SELECT * INTO v_open FROM public.pro_orders
   WHERE user_id = p_user AND NOT v_offer AND NOT offer AND status <> 'paid'
     AND amount_paise = v_paise AND period_days = v_days AND currency = s.pro_currency
     AND created_at > now() - INTERVAL '30 minutes'
   ORDER BY created_at DESC LIMIT 1;
  RETURN v_normal || jsonb_build_object('paise', v_paise, 'gst_paise', v_gst, 'currency', s.pro_currency, 'days', v_days,
    'offer', v_offer, 'order_id', v_open.razorpay_order_id);
END;
$$;

-- As in 280, and it writes down how much of the order is GST.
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
    PERFORM 1 FROM public.pro_offer WHERE id FOR UPDATE;
  END IF;
  v := public.pro_terms_for(p_user_id);
  IF p_offer AND (NOT (v->>'offer')::BOOLEAN OR (v->>'paise')::INT <> p_amount OR (v->>'days')::INT <> p_period_days) THEN
    RAISE EXCEPTION 'offer_over';
  END IF;
  INSERT INTO public.pro_orders (razorpay_order_id, user_id, amount_paise, gst_paise, currency, period_days, offer, is_renewal)
  VALUES (p_order_id, p_user_id, p_amount, CASE WHEN (v->>'paise')::INT = p_amount THEN (v->>'gst_paise')::INT ELSE 0 END,
          COALESCE(p_currency, 'INR'), p_period_days, p_offer,
          EXISTS (SELECT 1 FROM public.pro_orders WHERE user_id = p_user_id AND status = 'paid'))
  ON CONFLICT (razorpay_order_id) DO NOTHING;
END;
$$;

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
       SET offer_paise = (v->>'paise')::INT, offer_gst_paise = (v->>'gst_paise')::INT, offer_days = (v->>'days')::INT,
           months = least(24, greatest(1, round((v->>'days')::INT / 30.4375)))
     WHERE id = p_request RETURNING * INTO r;
  END IF;
  RETURN jsonb_build_object('paise', r.offer_paise, 'days', r.offer_days, 'months', r.months);
END;
$$;

REVOKE ALL ON FUNCTION public.pro_gst_on(INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pro_gst_on(INT) TO service_role;

-- ── 2. The email a creator chose to show ───────────────────────────────────
ALTER TABLE public.influencer_profiles
  ADD COLUMN IF NOT EXISTS public_email TEXT
    CHECK (char_length(public_email) <= 254 AND public_email ~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$');
-- 083 took UPDATE away column by column; a new one has to be given back.
GRANT UPDATE (public_email) ON public.influencer_profiles TO authenticated;

CREATE OR REPLACE FUNCTION public.get_public_email(p_user_id UUID)
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public_email FROM public.influencer_profiles WHERE user_id = p_user_id;
$$;
REVOKE ALL ON FUNCTION public.get_public_email(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_email(UUID) TO anon, authenticated, service_role;

-- ── 3. Two counts for the dashboard ────────────────────────────────────────
-- The state is read as on the Users page (304), so a tap there finds the same people.
CREATE OR REPLACE FUNCTION public.admin_creators_by_state()
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.admin_has_permission('analytics', 'view') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  RETURN (
    WITH c AS (
      SELECT nullif(btrim(regexp_replace(p.location, '^.*,', '')), '') AS place, p.verification_status, p.created_at
      FROM public.profiles p WHERE p.role::TEXT = 'influencer' AND NOT coalesce(p.is_test_user, FALSE)
    ), g AS (
      SELECT place, count(*) AS creators, count(*) FILTER (WHERE verification_status = 'verified') AS verified,
             count(*) FILTER (WHERE created_at > now() - INTERVAL '30 days') AS joined_30_days
      FROM c GROUP BY place
    )
    SELECT jsonb_build_object('total', (SELECT count(*) FROM c),
      'rows', coalesce(jsonb_agg(jsonb_build_object('state', place, 'creators', creators, 'verified', verified,
        'joined_30_days', joined_30_days) ORDER BY creators DESC, place), '[]'::jsonb)) FROM g);
END;
$$;

-- "Of everybody who proved their Instagram, how many have the link there now?"
-- `checked` is how many we have looked at: the two are only worth reading together.
CREATE OR REPLACE FUNCTION public.admin_instagram_link_counts()
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.admin_has_permission('analytics', 'view') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  RETURN (
    WITH proven AS (
      SELECT DISTINCT a.user_id FROM public.social_account_claims a
      JOIN public.profiles p ON p.id = a.user_id AND p.role::TEXT = 'influencer' AND NOT coalesce(p.is_test_user, FALSE)
      WHERE a.status = 'verified' AND a.platform = 'instagram'
    )
    SELECT jsonb_build_object(
      'proven', count(*),
      'checked', count(s.last_checked_at),
      'has_link', count(*) FILTER (WHERE s.last_checked_at IS NOT NULL AND s.state = 'ok'),
      'old_link', count(*) FILTER (WHERE s.last_checked_at IS NOT NULL AND s.state = 'old_link'),
      'last_checked_at', max(s.last_checked_at),
      'bio_read', count(*) FILTER (WHERE b.has IS NOT NULL),
      'bio_line', count(*) FILTER (WHERE b.has))
    FROM proven
    LEFT JOIN public.instagram_link_status s ON s.user_id = proven.user_id
    LEFT JOIN LATERAL (
      SELECT bio_has_line AS has FROM public.social_snapshots n
      WHERE n.user_id = proven.user_id AND n.platform = 'instagram' ORDER BY n.fetched_at DESC LIMIT 1) b ON TRUE);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_creators_by_state(), public.admin_instagram_link_counts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_creators_by_state(), public.admin_instagram_link_counts() TO authenticated, service_role;

-- Claude may read both like the other reports (265): the list is inside the function.
DO $$
DECLARE src TEXT := pg_get_functiondef('public.mcp_report'::regproc);
BEGIN
  IF src NOT LIKE '%admin_creators_by_state%' THEN
    EXECUTE replace(src, '''admin_push_device_stats'',', '''admin_creators_by_state'', ''admin_instagram_link_counts'', ''admin_push_device_stats'',');
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
