-- 202: read-only TCC (Tecstellar Command Center) Data API.
--
-- Spec: docs/integrations/tcc/TCC_API_BUILD.md. Additive only: two new tables,
-- two timestamp columns, three updated_at triggers, two indexes, three functions.
--
-- Nothing here is reachable by anon or authenticated. The API routes verify an
-- API key and then call these with the service role.

-- ── API keys ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.api_keys (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name         TEXT NOT NULL,
  -- "influnet_live_" plus the first 8 random characters. Enough to tell keys
  -- apart in logs; not enough to use.
  key_prefix   TEXT NOT NULL,
  key_hash     TEXT NOT NULL UNIQUE,          -- SHA-256 hex of the full key
  scopes       TEXT[] NOT NULL DEFAULT '{tcc:read}',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  revoked_at   TIMESTAMPTZ
);
ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.api_keys FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.api_keys TO service_role;

-- ── Accounts the calling team must never ring ───────────────────────────────
-- For accounts no email rule can catch (store-review logins, demo accounts).
CREATE TABLE IF NOT EXISTS public.tcc_excluded_accounts (
  user_id    UUID PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  reason     TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.tcc_excluded_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tcc_excluded_accounts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.tcc_excluded_accounts TO service_role;

-- ── Honest timestamps ───────────────────────────────────────────────────────
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
UPDATE public.support_tickets
   SET updated_at = GREATEST(created_at, last_message_at, resolved_at)
 WHERE updated_at IS NULL;
ALTER TABLE public.support_tickets ALTER COLUMN updated_at SET DEFAULT now();
ALTER TABLE public.support_tickets ALTER COLUMN updated_at SET NOT NULL;

DROP TRIGGER IF EXISTS support_tickets_updated_at ON public.support_tickets;
CREATE TRIGGER support_tickets_updated_at
  BEFORE UPDATE ON public.support_tickets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.campaign_applications ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
UPDATE public.campaign_applications
   SET updated_at = GREATEST(created_at, resolved_at)
 WHERE updated_at IS NULL;
ALTER TABLE public.campaign_applications ALTER COLUMN updated_at SET DEFAULT now();
ALTER TABLE public.campaign_applications ALTER COLUMN updated_at SET NOT NULL;

DROP TRIGGER IF EXISTS campaign_applications_updated_at ON public.campaign_applications;
CREATE TRIGGER campaign_applications_updated_at
  BEFORE UPDATE ON public.campaign_applications
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- campaigns has had the column since 125 but nothing moved it.
DROP TRIGGER IF EXISTS campaigns_updated_at ON public.campaigns;
CREATE TRIGGER campaigns_updated_at
  BEFORE UPDATE ON public.campaigns
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ── Phone lookup indexes (phone_key() is from 107) ──────────────────────────
CREATE INDEX IF NOT EXISTS profiles_phone_key_idx
  ON public.profiles (public.phone_key(phone));
CREATE INDEX IF NOT EXISTS business_profiles_contact_phone_key_idx
  ON public.business_profiles (public.phone_key(contact_phone));

-- ── A usable number, or NULL ────────────────────────────────────────────────
-- SQL twin of toE164India() + isValidIndianPhone() in packages/core/src/phone.ts.
-- It lives here so that paging, the /meta total and lookup all agree on who
-- counts as a customer.
CREATE OR REPLACE FUNCTION public.tcc_phone(p_phone TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE WHEN l.local ~ '^[6-9][0-9]{9}$' THEN '+91' || l.local END
  FROM (
    SELECT CASE
      WHEN length(d) = 10 THEN d
      WHEN length(d) = 12 AND d LIKE '91%' THEN substr(d, 3)
      WHEN length(d) = 11 AND d LIKE '0%' THEN substr(d, 2)
    END AS local
    FROM (SELECT regexp_replace(COALESCE(p_phone, ''), '[^0-9]', '', 'g') AS d) x
  ) l;
$$;

-- ── Who is a customer ───────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.tcc_eligible()
RETURNS TABLE (id UUID, phone TEXT, alt_phone TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.id,
         COALESCE(public.tcc_phone(p.phone), public.tcc_phone(bp.contact_phone)),
         NULLIF(public.tcc_phone(bp.contact_phone),
                COALESCE(public.tcc_phone(p.phone), public.tcc_phone(bp.contact_phone)))
  FROM public.profiles p
  LEFT JOIN public.business_profiles bp
    ON bp.user_id = p.id AND p.role = 'business_owner'
  LEFT JOIN public.influencer_profiles ip
    ON ip.user_id = p.id AND p.role = 'influencer'
  WHERE p.role IN ('influencer', 'business_owner')
    AND COALESCE(public.tcc_phone(p.phone), public.tcc_phone(bp.contact_phone)) IS NOT NULL
    -- Test fixtures (scripts/seed-test-accounts.mjs and tests/e2e).
    AND lower(p.email) NOT LIKE '%@influnet-audit.test'
    AND lower(p.email) NOT LIKE '%@test.influnet.com'
    AND lower(p.email) NOT IN ('qa.creator@influnet.io', 'qa.business@influnet.io')
    AND COALESCE(lower(ip.username), lower(bp.username), '') NOT IN ('qacreator', 'qabusiness')
    AND NOT EXISTS (SELECT 1 FROM public.tcc_excluded_accounts x WHERE x.user_id = p.id);
$$;

CREATE OR REPLACE FUNCTION public.tcc_customer_count()
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT count(*)::INTEGER FROM public.tcc_eligible();
$$;

-- ── The customer facts, keyset paged on (updated_at, id) ────────────────────
-- Returns facts, not the wire shape: apps/web/src/lib/tcc/serialize.ts builds
-- the record from an explicit field list.
--
-- updated_at is truncated to milliseconds so that what the API prints is
-- exactly what it sorts and filters on.
CREATE OR REPLACE FUNCTION public.tcc_customer_facts(
  p_id               UUID        DEFAULT NULL,
  p_phone_key        TEXT        DEFAULT NULL,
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
  WITH matched AS (
    -- Narrow before the per-customer work when looking one person up.
    SELECT p.id FROM public.profiles p
     WHERE p_phone_key IS NOT NULL AND public.phone_key(p.phone) = p_phone_key
    UNION
    SELECT bp.user_id FROM public.business_profiles bp
     WHERE p_phone_key IS NOT NULL AND public.phone_key(bp.contact_phone) = p_phone_key
  ),
  base AS (
    SELECT e.id, e.phone, e.alt_phone
    FROM public.tcc_eligible() e
    WHERE (p_id IS NULL OR e.id = p_id)
      AND (p_phone_key IS NULL
           OR (e.id IN (SELECT m.id FROM matched m)
               AND p_phone_key IN (right(e.phone, 10), right(COALESCE(e.alt_phone, ''), 10))))
  ),
  stamped AS (
    SELECT b.id, b.phone, b.alt_phone,
      date_trunc('milliseconds', GREATEST(
        p.created_at, p.updated_at, p.last_active_at,
        bp.updated_at, ip.updated_at,
        s.updated_at,
        -- A payment falling due is a change even though no row is written.
        CASE WHEN s.current_period_end <= now() THEN s.current_period_end END,
        CASE WHEN s.grace_until <= now() THEN s.grace_until END,
        (SELECT max(t.updated_at) FROM public.support_tickets t WHERE t.user_id = b.id),
        (SELECT max(a.updated_at) FROM public.campaign_applications a WHERE a.creator_user_id = b.id),
        (SELECT max(c.updated_at) FROM public.campaigns c WHERE c.business_user_id = b.id),
        (SELECT max(GREATEST(cp.updated_at, cp.completed_at, cp.deleted_at, cp.manually_deleted_at))
           FROM public.campaign_projects cp
          WHERE cp.owner_user_id = b.id OR cp.counterparty_user_id = b.id),
        (SELECT max(GREATEST(pp.created_at, pp.paid_at)) FROM public.project_payments pp WHERE pp.payer_id = b.id),
        (SELECT max(sc.updated_at) FROM public.social_account_claims sc WHERE sc.user_id = b.id),
        (SELECT max(u.last_seen_at) FROM public.user_daily_activity u WHERE u.user_id = b.id)
      )) AS updated_at
    FROM base b
    JOIN public.profiles p ON p.id = b.id
    LEFT JOIN public.business_profiles bp ON bp.user_id = b.id AND p.role = 'business_owner'
    LEFT JOIN public.influencer_profiles ip ON ip.user_id = b.id AND p.role = 'influencer'
    LEFT JOIN public.subscriptions s ON s.user_id = b.id AND p.role = 'influencer'
  ),
  page AS (
    SELECT * FROM stamped st
    WHERE (p_updated_since IS NULL OR st.updated_at >= p_updated_since)
      AND (p_after_updated_at IS NULL OR (st.updated_at, st.id) > (p_after_updated_at, p_after_id))
    ORDER BY st.updated_at, st.id
    LIMIT LEAST(GREATEST(p_limit, 1), 501)
  )
  SELECT jsonb_build_object(
    'id', pg.id,
    'role', p.role,
    'updated_at', pg.updated_at,
    'registered_at', p.created_at,
    'phone', pg.phone,
    'alt_phone', pg.alt_phone,
    'email', p.email,
    'profile_name', p.name,
    'contact_name', bp.contact_name,
    'company_name', bp.company_name,
    'username', COALESCE(ip.username, bp.username),
    'city', COALESCE(ip.city, bp.city),
    'state', COALESCE(ip.state, bp.state),
    'languages', ip.languages,
    'last_active_at', p.last_active_at,
    'app_version', device.app_version,
    'platform', device.platform,
    'profile_completed', CASE WHEN p.role = 'influencer'
        THEN COALESCE(ip.is_profile_complete, false)
        ELSE COALESCE(NULLIF(btrim(bp.company_name), ''), '') <> ''
             AND COALESCE(NULLIF(btrim(bp.city), ''), NULLIF(btrim(bp.state), '')) IS NOT NULL
      END,
    'social_linked',
      EXISTS (SELECT 1 FROM public.social_account_claims sc
               WHERE sc.user_id = pg.id AND sc.status = 'verified')
      OR COALESCE(NULLIF(btrim(COALESCE(ip.instagram_handle, bp.instagram_handle)), ''),
                  NULLIF(btrim(ip.youtube_handle), ''),
                  NULLIF(btrim(COALESCE(ip.facebook_handle, bp.facebook_handle)), ''),
                  NULLIF(btrim(COALESCE(ip.linkedin_handle, bp.linkedin_handle)), ''),
                  NULLIF(btrim(ip.twitter_handle), ''),
                  NULLIF(btrim(ip.tiktok_handle), '')) IS NOT NULL,
    'onboarding_completed', CASE WHEN p.role = 'influencer'
        THEN COALESCE(ip.onboarding_completed, false) OR COALESCE(ip.is_profile_complete, false)
        ELSE COALESCE(bp.approval_status = 'approved', false)
      END,
    'primary_count', CASE WHEN p.role = 'influencer'
        THEN (SELECT count(*) FROM public.campaign_applications a
               WHERE a.creator_user_id = pg.id AND a.status <> 'withdrawn')
        ELSE (SELECT count(*) FROM public.campaigns c
               WHERE c.business_user_id = pg.id AND c.status NOT IN ('draft', 'removed'))
      END,
    'last_action_at', CASE WHEN p.role = 'influencer'
        THEN (SELECT max(a.created_at) FROM public.campaign_applications a
               WHERE a.creator_user_id = pg.id AND a.status <> 'withdrawn')
        ELSE (SELECT max(c.created_at) FROM public.campaigns c
               WHERE c.business_user_id = pg.id AND c.status NOT IN ('draft', 'removed'))
      END,
    'secondary_count', (SELECT count(*) FROM public.campaign_projects cp
        WHERE (cp.owner_user_id = pg.id OR cp.counterparty_user_id = pg.id)
          AND cp.status = 'completed'
          AND cp.deleted_at IS NULL AND cp.manually_deleted_at IS NULL),
    'is_pro', p.role = 'influencer' AND public.current_tier(pg.id) = 'pro',
    'subscription', CASE WHEN s.user_id IS NULL THEN NULL ELSE jsonb_build_object(
        'tier', s.tier,
        'status', s.status,
        'current_period_end', s.current_period_end,
        'grace_until', s.grace_until,
        'cancel_at_period_end', s.cancel_at_period_end) END,
    'price_paise', bs.pro_price_paise,
    'price_currency', bs.pro_currency,
    'open_tickets', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
                 'id', t.id, 'subject', t.subject, 'status', t.status, 'created_at', t.created_at)
               ORDER BY t.created_at DESC)
        FROM (SELECT st.id, st.subject, st.status, st.created_at
                FROM public.support_tickets st
               WHERE st.user_id = pg.id AND st.status IN ('open', 'pending')
               ORDER BY st.created_at DESC LIMIT 5) t), '[]'::jsonb),
    -- A failed project payment that was never made good afterwards.
    'payment_failed_at', (SELECT max(f.created_at) FROM public.project_payments f
        WHERE f.payer_id = pg.id AND f.status = 'failed'
          AND NOT EXISTS (SELECT 1 FROM public.project_payments ok
                           WHERE ok.project_id = f.project_id AND ok.stage_key = f.stage_key
                             AND ok.status = 'paid'))
  )
  FROM page pg
  JOIN public.profiles p ON p.id = pg.id
  LEFT JOIN public.business_profiles bp ON bp.user_id = pg.id AND p.role = 'business_owner'
  LEFT JOIN public.influencer_profiles ip ON ip.user_id = pg.id AND p.role = 'influencer'
  LEFT JOIN public.subscriptions s ON s.user_id = pg.id AND p.role = 'influencer'
  LEFT JOIN public.billing_settings bs ON true
  LEFT JOIN LATERAL (
    SELECT d.platform, d.app_version
    FROM (
      SELECT u.platform, u.app_version, u.last_seen_at, 0 AS rank
        FROM public.user_daily_activity u
       WHERE u.user_id = pg.id AND u.platform <> 'unknown'
      UNION ALL
      SELECT pd.platform, pd.app_version, pd.last_seen_at, 1
        FROM public.push_devices pd
       WHERE pd.user_id = pg.id AND pd.platform <> 'unknown'
    ) d
    ORDER BY d.rank, d.last_seen_at DESC
    LIMIT 1
  ) device ON true
  ORDER BY pg.updated_at, pg.id;
$$;

REVOKE ALL ON FUNCTION public.tcc_eligible() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tcc_customer_count() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tcc_customer_facts(UUID, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, UUID, INTEGER)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tcc_customer_count() TO service_role;
GRANT EXECUTE ON FUNCTION public.tcc_customer_facts(UUID, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, UUID, INTEGER)
  TO service_role;

NOTIFY pgrst, 'reload schema';
