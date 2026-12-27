-- 233: seeing a brand's campaign, applying to it, or being shortlisted does not
-- let a creator message the brand or read its phone, email or website.
--
-- One rule for all three, creator_brand_connected(): a request between them was
-- accepted, a pitch was accepted, or they have a project. Before this a request
-- nobody had answered was enough, and opening a chat had no check at all, so
-- any creator could start one with any brand through the API.
--
-- Chats that already exist keep working.

CREATE OR REPLACE FUNCTION public.creator_brand_connected(p_creator UUID, p_brand UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
      SELECT 1 FROM public.collab_requests cr
      WHERE cr.status = 'accepted'
        AND ((cr.from_user_id = p_brand AND cr.to_user_id = p_creator)
          OR (cr.from_user_id = p_creator AND cr.to_user_id = p_brand))
    )
    OR EXISTS (
      SELECT 1 FROM public.campaign_applications a
      JOIN public.campaigns c ON c.id = a.campaign_id
      WHERE a.creator_user_id = p_creator AND a.status = 'accepted' AND c.business_user_id = p_brand
    )
    OR EXISTS (
      SELECT 1 FROM public.campaign_projects cp
      WHERE (cp.owner_user_id = p_brand AND cp.counterparty_user_id = p_creator)
         OR (cp.owner_user_id = p_creator AND cp.counterparty_user_id = p_brand)
    );
$$;
-- Internal: answering for any pair would tell a stranger who works with whom.
REVOKE ALL ON FUNCTION public.creator_brand_connected(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.creator_brand_connected(UUID, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.get_business_eligibility_impl(
  p_slug TEXT,
  p_viewer_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_business_user_id UUID;
  v_has_access BOOLEAN := FALSE;
  v_in_contact BOOLEAN := FALSE;
  v_completed INT;
  v_partners INT;
  v_result JSONB;
BEGIN
  IF p_viewer_user_id IS NULL OR coalesce(trim(p_slug), '') = '' THEN
    RETURN NULL;
  END IF;

  -- Resolve the username slug → business user id (kept internal so no anonymous
  -- lookup ever exposes the business identity).
  SELECT bp.user_id INTO v_business_user_id
  FROM public.business_profiles bp
  INNER JOIN public.profiles p ON p.id = bp.user_id AND p.role = 'business_owner'
  WHERE bp.username IS NOT NULL
    AND bp.username <> ''
    AND lower(bp.username) = lower(trim(p_slug))
  LIMIT 1;

  IF v_business_user_id IS NULL THEN
    RETURN NULL;
  END IF;

  IF p_viewer_user_id = v_business_user_id THEN
    v_has_access := TRUE;
    v_in_contact := TRUE;
  ELSE
    v_in_contact := public.creator_brand_connected(p_viewer_user_id, v_business_user_id);

    -- A request still waiting opens the page, so either side can read about the
    -- other before answering. It does not open chat or contact details.
    v_has_access := v_in_contact OR EXISTS (
      SELECT 1 FROM public.collab_requests cr
      WHERE cr.status IN ('pending', 'accepted')
        AND ((cr.from_user_id = v_business_user_id AND cr.to_user_id = p_viewer_user_id)
          OR (cr.from_user_id = p_viewer_user_id AND cr.to_user_id = v_business_user_id))
    );

    -- A creator may also read about a brand whose campaign they can see, or
    -- have applied to. That opens the page only: contact details keep their
    -- own gate in reveal_business_contact(). The test-account rule is the one
    -- campaigns use (212): a real creator never sees a test brand, a test
    -- creator sees everyone. The two-way rule in 231 gave a test creator the
    -- campaign and then refused the brand behind it.
    v_has_access := v_has_access OR (
      EXISTS (SELECT 1 FROM public.profiles v WHERE v.id = p_viewer_user_id AND v.role = 'influencer')
      AND NOT public.is_blocked_pair(p_viewer_user_id, v_business_user_id)
      AND (NOT public.is_test_account(v_business_user_id) OR public.is_test_account(p_viewer_user_id))
      AND EXISTS (
        SELECT 1 FROM public.campaigns c
        WHERE c.business_user_id = v_business_user_id
          AND (
            (c.status = 'live' AND (c.expires_at IS NULL OR c.expires_at > now()))
            OR EXISTS (
              SELECT 1 FROM public.campaign_applications a
              WHERE a.campaign_id = c.id
                AND a.creator_user_id = p_viewer_user_id
                AND a.status IN ('applied', 'shortlisted', 'accepted')
            )
          )
      )
    );
  END IF;

  IF NOT v_has_access THEN
    RETURN NULL;
  END IF;

  -- On-platform collaboration track record for this business.
  SELECT
    count(*) FILTER (WHERE cp.status = 'completed'),
    count(DISTINCT cp.counterparty_user_id)
  INTO v_completed, v_partners
  FROM public.campaign_projects cp
  WHERE cp.owner_user_id = v_business_user_id;

  SELECT jsonb_build_object(
    'userId', p.id,
    'name', p.name,
    'location', p.location,
    'memberSince', p.created_at,
    'verificationStatus', p.verification_status,
    'companyName', bp.company_name,
    'industry', bp.industry,
    'businessType', bp.business_type,
    'teamSize', bp.team_size,
    'website', CASE WHEN v_in_contact THEN bp.website END,
    'city', bp.city,
    'state', bp.state,
    'mission', bp.mission,
    'brandStory', bp.brand_story,
    'products', bp.products,
    'services', bp.services,
    'trustedPartner', coalesce(bp.trusted_partner, false),
    'approvalStatus', bp.approval_status,
    'avatarUrl', bp.logo_url,
    'completedCollaborations', coalesce(v_completed, 0),
    'totalPartners', coalesce(v_partners, 0),
    'inContact', v_in_contact
  )
  INTO v_result
  FROM public.profiles p
  JOIN public.business_profiles bp ON bp.user_id = p.id
  WHERE p.id = v_business_user_id AND p.role = 'business_owner';

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_business_eligibility_impl(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_business_eligibility_impl(TEXT, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.reveal_business_contact(p_business_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_creator  UUID := auth.uid();
  v_enabled  BOOLEAN;
  v_limit    INTEGER;
  v_count    INTEGER;
  v_already  BOOLEAN;
  v_tier     public.plan_tier;
  v_name     TEXT;
  v_phone    TEXT;
  v_email    TEXT;
  v_website  TEXT;
  v_company  TEXT;
BEGIN
  IF v_creator IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  IF p_business_id = v_creator THEN RAISE EXCEPTION 'cannot_reveal_self'; END IF;

  -- Same gate the API route applies, enforced here so a direct RPC call cannot
  -- skip it: only creators, and only for businesses that said yes to them.
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_creator AND role = 'influencer') THEN
    RAISE EXCEPTION 'creators_only' USING ERRCODE = '42501';
  END IF;
  IF NOT public.creator_brand_connected(v_creator, p_business_id) THEN
    RAISE EXCEPTION 'no_relationship' USING ERRCODE = '42501';
  END IF;

  SELECT db_enforcement_enabled, free_contact_reveals
    INTO v_enabled, v_limit
  FROM public.billing_settings WHERE id;

  v_tier := public.current_tier(v_creator);

  PERFORM pg_advisory_xact_lock(hashtext('contact_reveal:' || v_creator::TEXT));

  SELECT TRUE INTO v_already
  FROM public.business_contact_reveals
  WHERE creator_id = v_creator AND business_id = p_business_id;

  -- Not yet revealed, and enforcement says a Free creator is out of reveals.
  IF v_already IS NULL
     AND COALESCE(v_enabled, FALSE)
     AND v_limit IS NOT NULL
     AND v_tier = 'free'
  THEN
    SELECT count(*) INTO v_count
    FROM public.business_contact_reveals
    WHERE creator_id = v_creator;

    IF v_count >= v_limit THEN
      RETURN jsonb_build_object('allowed', FALSE, 'used', v_count, 'limit', v_limit);
    END IF;
  END IF;

  IF v_already IS NULL THEN
    INSERT INTO public.business_contact_reveals (creator_id, business_id)
    VALUES (v_creator, p_business_id)
    ON CONFLICT (creator_id, business_id) DO NOTHING;
  END IF;

  SELECT bp.contact_name, bp.contact_phone, bp.contact_email, bp.website, bp.company_name
    INTO v_name, v_phone, v_email, v_website, v_company
  FROM public.business_profiles bp
  WHERE bp.user_id = p_business_id;

  RETURN jsonb_build_object(
    'allowed', TRUE,
    'contact', jsonb_build_object(
      'companyName', v_company,
      'name',        v_name,
      'phone',       v_phone,
      'email',       v_email,
      'website',     v_website
    )
  );
END;
$$;

-- Where every new chat passes, whichever function or direct write makes it.
-- Only a creator reaching for a brand is stopped: a brand accepting a pitch, and
-- a creator accepting a request (the request is marked first), still open one.
CREATE OR REPLACE FUNCTION public.conversation_participants_guard_unconnected()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
BEGIN
  IF v_actor IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_actor AND role = 'influencer') THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM (
      SELECT NEW.user_id AS user_id
      UNION
      SELECT cp.user_id FROM public.conversation_participants cp WHERE cp.conversation_id = NEW.conversation_id
    ) m
    JOIN public.profiles p ON p.id = m.user_id AND p.role = 'business_owner'
    WHERE NOT public.creator_brand_connected(v_actor, m.user_id)
  ) THEN
    RAISE EXCEPTION 'not_connected' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS conversation_participants_guard_unconnected ON public.conversation_participants;
CREATE TRIGGER conversation_participants_guard_unconnected
  BEFORE INSERT ON public.conversation_participants
  FOR EACH ROW EXECUTE FUNCTION public.conversation_participants_guard_unconnected();
