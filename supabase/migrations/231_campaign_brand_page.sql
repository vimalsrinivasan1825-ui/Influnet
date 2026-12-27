-- 231: a creator can open the page of a brand whose campaign they can see.
--
-- Until now the page needed a request or project between the two, so a creator
-- reading a live campaign had no way to learn who was behind it before applying.
-- `inContact` tells the page whether the two already have a request or project;
-- without one it offers no message button and no contact details.
--
-- Only the inner function changes. get_business_eligibility() (188) still pins
-- the viewer to the caller.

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
    SELECT
      EXISTS (
        SELECT 1 FROM public.collab_requests cr
        WHERE cr.status IN ('pending', 'accepted')
          AND (
            (cr.from_user_id = v_business_user_id AND cr.to_user_id = p_viewer_user_id) OR
            (cr.from_user_id = p_viewer_user_id AND cr.to_user_id = v_business_user_id)
          )
      )
      OR EXISTS (
        SELECT 1 FROM public.campaign_projects cp
        WHERE
          (cp.owner_user_id = v_business_user_id AND cp.counterparty_user_id = p_viewer_user_id) OR
          (cp.owner_user_id = p_viewer_user_id AND cp.counterparty_user_id = v_business_user_id)
      )
    INTO v_in_contact;

    -- A creator may also read about a brand whose campaign they can see, or
    -- have applied to. That opens the page only: contact details keep their
    -- own gate in reveal_business_contact() (187), which this does not touch.
    v_has_access := v_in_contact OR (
      EXISTS (SELECT 1 FROM public.profiles v WHERE v.id = p_viewer_user_id AND v.role = 'influencer')
      AND NOT public.is_blocked_pair(p_viewer_user_id, v_business_user_id)
      AND NOT public.crosses_test_boundary(p_viewer_user_id, v_business_user_id)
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
    'website', bp.website,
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
