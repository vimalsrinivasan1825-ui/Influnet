-- 309: A few creators who fit what a business can pay.
--
-- On 2027-01-02, 41 real businesses had joined and almost none had found a creator to ask,
-- while 546 creators had a proven Instagram, a price and a photo. A business says what it can pay one
-- creator and gets at most six who fit, for a week. The same creator is never shown to
-- everybody: each one may be in only a few businesses' lists at a time, and the more lists they
-- are in, the further down they go.

CREATE TABLE IF NOT EXISTS public.brand_budgets (
  user_id    UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  pay_min    INTEGER CHECK (pay_min >= 0),
  pay_max    INTEGER CHECK (pay_max >= 100),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (pay_min IS NOT NULL OR pay_max IS NOT NULL),
  CHECK (pay_min IS NULL OR pay_max IS NULL OR pay_min <= pay_max)
);

CREATE TABLE IF NOT EXISTS public.creator_suggestions (
  brand_id   UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  creator_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  shown_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  until      TIMESTAMPTZ NOT NULL,
  /** They tapped X: never again for this business. */
  hidden_at  TIMESTAMPTZ,
  PRIMARY KEY (brand_id, creator_id)
);
CREATE INDEX IF NOT EXISTS creator_suggestions_creator ON public.creator_suggestions (creator_id, until);

-- What a business can pay, and whom it was shown, is private. Only our server reads this.
ALTER TABLE public.brand_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_suggestions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.brand_budgets, public.creator_suggestions FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.brand_budgets, public.creator_suggestions TO service_role;
SELECT public.attach_suspension_guard();

-- Creators this business may be shown at its price, with what it takes to rank them.
-- p_only: look at these alone.
CREATE OR REPLACE FUNCTION public.creators_in_budget(p_brand UUID, p_main TEXT[], p_near TEXT[], p_only UUID[] DEFAULT NULL)
RETURNS TABLE (creator_id UUID, price NUMERIC, tier INTEGER, topic TEXT, same_place BOOLEAN, base NUMERIC)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH b AS (
    SELECT bb.pay_min, bb.pay_max, nullif(lower(trim(bp.state)), '') AS state
    FROM brand_budgets bb LEFT JOIN business_profiles bp ON bp.user_id = bb.user_id WHERE bb.user_id = p_brand
  ), c AS (
    SELECT ip.user_id, ip.state, ip.instagram_followers, ip.engagement_rate, ip.price_negotiable, ip.bio, p.last_active_at,
           coalesce(ip.niche, '[]'::jsonb) AS niche,
           coalesce(nullif(ip.pricing_min, 0), CASE lower(ip.price_range) WHEN 'entry' THEN 1000 WHEN 'standard' THEN 5000 WHEN 'premium' THEN 10000 WHEN 'pro' THEN 25000 END) AS price
    FROM influencer_profiles ip JOIN profiles p ON p.id = ip.user_id
    WHERE p.role = 'influencer' AND ip.username IS NOT NULL AND ip.avatar_url IS NOT NULL AND coalesce(ip.instagram_followers, 0) > 0
      AND coalesce(ip.availability_status, '') NOT IN ('paused', 'unavailable')
      AND (p_only IS NULL OR ip.user_id = ANY (p_only))
  ), priced AS (
    SELECT c.*, b.pay_max, b.state AS brand_state,
      CASE
        WHEN c.price >= coalesce(b.pay_min, 0) AND (b.pay_max IS NULL OR c.price <= b.pay_max) THEN 0
        -- A little cheaper, or a little dearer when they say the price is open.
        WHEN c.price < b.pay_min AND c.price >= b.pay_min * 0.5 THEN 1
        WHEN c.price > b.pay_max AND c.price <= b.pay_max * 1.25 AND c.price_negotiable THEN 2
      END AS tier,
      (SELECT n FROM jsonb_array_elements_text(c.niche) n WHERE n = ANY (p_main) ORDER BY array_position(p_main, n) LIMIT 1) AS main,
      (SELECT n FROM jsonb_array_elements_text(c.niche) n WHERE n = ANY (p_near) ORDER BY array_position(p_near, n) LIMIT 1) AS near
    -- A price under 100 was never meant.
    FROM c CROSS JOIN b WHERE c.price >= 100
  )
  SELECT user_id, price, tier, coalesce(main, near),
    coalesce(lower(trim(state)) = brand_state, FALSE),
    -- Their subject. Someone who ticked every topic is about none of them.
    CASE WHEN main IS NOT NULL THEN 30 + 15.0 / greatest(jsonb_array_length(niche), 1)
         WHEN near IS NOT NULL THEN 12 + 8.0 / greatest(jsonb_array_length(niche), 1) ELSE 0 END
    + CASE WHEN lower(trim(state)) = brand_state THEN 10 ELSE 0 END
    + CASE WHEN last_active_at > now() - interval '7 days' THEN 10 WHEN last_active_at > now() - interval '30 days' THEN 5 ELSE 0 END
    + least(15, 3 * ln(greatest(instagram_followers, 1)) / ln(10))
    + least(5, coalesce(engagement_rate, 0))
    + CASE WHEN nullif(trim(bio), '') IS NOT NULL THEN 3 ELSE 0 END
    + CASE WHEN pay_max IS NULL THEN 8 ELSE 8 * least(1, price / pay_max) END
  FROM priced
  WHERE tier IS NOT NULL
    -- No subject asked for (an industry we cannot read): everybody may come.
    AND (coalesce(cardinality(p_main), 0) = 0 OR main IS NOT NULL OR near IS NOT NULL)
    AND has_verified_instagram_ownership(user_id) AND NOT instagram_locked(user_id)
    AND NOT account_suspended(user_id) AND NOT crosses_test_boundary(p_brand, user_id)
    AND NOT EXISTS (SELECT 1 FROM user_blocks x WHERE (x.blocker_id = p_brand AND x.blocked_id = user_id) OR (x.blocker_id = user_id AND x.blocked_id = p_brand))
    AND NOT EXISTS (SELECT 1 FROM collab_requests r WHERE (r.from_user_id = p_brand AND r.to_user_id = user_id) OR (r.from_user_id = user_id AND r.to_user_id = p_brand));
$$;

-- This week's list. Fills the free places, then returns it, best first.
CREATE OR REPLACE FUNCTION public.suggest_creators(p_brand UUID, p_main TEXT[], p_near TEXT[])
RETURNS TABLE (creator_id UUID, price NUMERIC, tier INTEGER, topic TEXT, same_place BOOLEAN)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE
  c_size CONSTANT INTEGER := 6;
  c_week CONSTANT INTERVAL := interval '7 days';
  -- New faces a business may see in a week, so X and the budget are no way to read the whole list.
  c_new  CONSTANT INTEGER := 18;
  v_have UUID[]; v_new INTEGER; v_cap INTEGER;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM brand_budgets WHERE user_id = p_brand) THEN RETURN; END IF;

  SELECT coalesce(array_agg(s.creator_id), '{}') INTO v_have
  FROM creator_suggestions s WHERE s.brand_id = p_brand AND s.hidden_at IS NULL AND s.until > now();
  SELECT coalesce(array_agg(f.creator_id), '{}') INTO v_have FROM creators_in_budget(p_brand, p_main, p_near, v_have) f;

  IF cardinality(v_have) < c_size THEN
    -- One at a time: two businesses must not both take a creator's last free place.
    PERFORM pg_advisory_xact_lock(hashtext('suggest_creators'));
    -- Again, now that nobody else is writing: two phones of one business may ask together.
    SELECT coalesce(array_agg(s.creator_id), '{}') INTO v_have
    FROM creator_suggestions s WHERE s.brand_id = p_brand AND s.hidden_at IS NULL AND s.until > now();
    SELECT coalesce(array_agg(f.creator_id), '{}') INTO v_have FROM creators_in_budget(p_brand, p_main, p_near, v_have) f;
    -- Asked already, or outside a changed budget: their place is free for another business.
    UPDATE creator_suggestions s SET until = now()
    WHERE s.brand_id = p_brand AND s.until > now() AND NOT s.creator_id = ANY (v_have);

    SELECT c_new - count(*) INTO v_new FROM creator_suggestions s WHERE s.brand_id = p_brand AND s.shown_at > now() - c_week;
    WITH pool AS MATERIALIZED (SELECT * FROM creators_in_budget(p_brand, p_main, p_near)),
    cap AS (
      -- Three lists each. With more businesses than that can serve: twice an even share.
      SELECT greatest(3, ceil(2.0 * c_size * (SELECT count(*) + 1 FROM brand_budgets) / greatest((SELECT count(*) FROM pool), 1)))::int AS n
    ), ranked AS (
      SELECT p.creator_id, mine.shown_at > now() - c_week AS known, p.tier,
        p.base - 12 * l.now_in - 3 * l.before
        - CASE WHEN mine.creator_id IS NOT NULL AND mine.shown_at <= now() - c_week THEN 30 ELSE 0 END
        -- A little luck, different for each business and each week, so equals take turns.
        + (abs(hashtextextended(p_brand::text || p.creator_id::text || to_char(now(), 'IYYYIW'), 0)) % 1000) / 1000.0 * 12 AS score
      FROM pool p CROSS JOIN cap
      LEFT JOIN creator_suggestions mine ON mine.brand_id = p_brand AND mine.creator_id = p.creator_id
      CROSS JOIN LATERAL (
        SELECT count(*) FILTER (WHERE s.until > now() AND s.hidden_at IS NULL) AS now_in,
               count(*) FILTER (WHERE s.until <= now() AND s.shown_at > now() - interval '30 days') AS before
        FROM creator_suggestions s WHERE s.creator_id = p.creator_id AND s.brand_id <> p_brand
      ) l
      WHERE mine.hidden_at IS NULL AND NOT p.creator_id = ANY (v_have) AND l.now_in < cap.n
    ), numbered AS (
      SELECT *, count(*) FILTER (WHERE known IS NOT TRUE) OVER (ORDER BY tier, score DESC, creator_id) AS fresh FROM ranked
    )
    INSERT INTO creator_suggestions AS s (brand_id, creator_id, shown_at, until)
    SELECT p_brand, n.creator_id, now(), now() + c_week FROM numbered n
    WHERE n.known OR n.fresh <= v_new
    ORDER BY n.tier, n.score DESC, n.creator_id LIMIT c_size - cardinality(v_have)
    ON CONFLICT (brand_id, creator_id) DO UPDATE
      SET until = EXCLUDED.until, shown_at = CASE WHEN s.shown_at > now() - c_week THEN s.shown_at ELSE EXCLUDED.shown_at END;
  END IF;

  RETURN QUERY
  SELECT f.creator_id, f.price, f.tier, f.topic, f.same_place
  FROM creators_in_budget(p_brand, p_main, p_near,
    ARRAY(SELECT s.creator_id FROM creator_suggestions s WHERE s.brand_id = p_brand AND s.hidden_at IS NULL AND s.until > now())) f
  ORDER BY f.tier, f.base DESC, f.creator_id;
END;
$$;

REVOKE ALL ON FUNCTION public.creators_in_budget(UUID, TEXT[], TEXT[], UUID[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.suggest_creators(UUID, TEXT[], TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.creators_in_budget(UUID, TEXT[], TEXT[], UUID[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.suggest_creators(UUID, TEXT[], TEXT[]) TO service_role;
