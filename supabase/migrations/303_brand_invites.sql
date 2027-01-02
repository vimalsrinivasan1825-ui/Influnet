-- 303: a business starts without waiting, and brings a creator who is not here yet.
--
-- The owner, 2027-01-02. On live, 18 of 23 unverified businesses never searched for a
-- creator, and every search by the other five found nobody, because a lookup finds only
-- a creator who is already here. So a search that finds nobody now offers an invite, and
-- a business is told it may send requests before it is verified.
--
-- An invite is for one Instagram name. It counts when that name is PROVEN by a creator,
-- however they arrived, so a link lost on the way through an app store loses nothing and
-- a made-up account earns nothing. The creator gets 10 stars once. The business's stars
-- are 10 for each invite with a joined_at: counted, never stored.

CREATE TABLE IF NOT EXISTS public.brand_invites (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code       TEXT NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9]{10}$'),
  brand_id   UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  -- As social_account_claims stores it: lower case, no @.
  handle     TEXT NOT NULL CHECK (handle ~ '^[a-z0-9._]{1,30}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  creator_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  joined_at  TIMESTAMPTZ,
  -- When both sides were told.
  told_at    TIMESTAMPTZ,
  UNIQUE (brand_id, handle)
);
CREATE INDEX IF NOT EXISTS brand_invites_open ON public.brand_invites (handle) WHERE joined_at IS NULL;
CREATE INDEX IF NOT EXISTS brand_invites_creator ON public.brand_invites (creator_id);

-- Who a business wants to work with is private. Only our server reads this.
ALTER TABLE public.brand_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.brand_invites FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.brand_invites TO service_role;
SELECT public.attach_suspension_guard();

-- ── The invited creator proved their Instagram ───────────────────────────────
CREATE OR REPLACE FUNCTION public.brand_invite_joined()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_brand TEXT;
BEGIN
  WITH joined AS (
    UPDATE public.brand_invites i SET creator_id = NEW.user_id, joined_at = now()
      FROM public.profiles b, public.profiles c
     WHERE i.handle = NEW.handle AND i.joined_at IS NULL AND b.id = i.brand_id
       AND c.id = NEW.user_id AND c.role = 'influencer'
       AND coalesce(b.is_test_user, FALSE) = coalesce(c.is_test_user, FALSE)
    RETURNING i.brand_id, i.created_at
  )
  SELECT coalesce(nullif(btrim(bp.company_name), ''), p.name, 'a brand') INTO v_brand
    FROM joined j JOIN public.profiles p ON p.id = j.brand_id
    LEFT JOIN public.business_profiles bp ON bp.user_id = j.brand_id
   ORDER BY j.created_at LIMIT 1;
  -- 'setup', not a new action: an app from before this has no picture for a new one.
  IF v_brand IS NOT NULL AND public.level_up_enabled() THEN
    INSERT INTO public.creator_stars (user_id, action, points, dedupe_key, detail)
    VALUES (NEW.user_id, 'setup', 10, 'setup:brand_invite', jsonb_build_object('item', 'brand_invite', 'brand', v_brand))
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- Proving an account must never fail because of an invite.
  RAISE WARNING 'brand_invite_joined: %', SQLERRM;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.brand_invite_joined() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS brand_invite_joined_new ON public.social_account_claims;
CREATE TRIGGER brand_invite_joined_new AFTER INSERT ON public.social_account_claims
  FOR EACH ROW WHEN (NEW.platform = 'instagram' AND NEW.status = 'verified')
  EXECUTE FUNCTION public.brand_invite_joined();
DROP TRIGGER IF EXISTS brand_invite_joined_change ON public.social_account_claims;
CREATE TRIGGER brand_invite_joined_change AFTER UPDATE OF status ON public.social_account_claims
  FOR EACH ROW WHEN (NEW.platform = 'instagram' AND NEW.status = 'verified' AND OLD.status IS DISTINCT FROM 'verified')
  EXECUTE FUNCTION public.brand_invite_joined();

-- ── "You can start now": the card on opening and the reminder ────────────────
-- Open until their first request or invite. A business we turned down cannot send one.
CREATE OR REPLACE FUNCTION public.brand_not_started(p_user UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.business_profiles b WHERE b.user_id = p_user AND b.approval_status IS DISTINCT FROM 'rejected')
     AND NOT EXISTS (SELECT 1 FROM public.collab_requests r WHERE r.from_user_id = p_user)
     AND NOT EXISTS (SELECT 1 FROM public.brand_invites i WHERE i.brand_id = p_user);
$$;
REVOKE ALL ON FUNCTION public.brand_not_started(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.brand_not_started(UUID) TO service_role;

DROP FUNCTION IF EXISTS pg_temp.change(TEXT, TEXT, TEXT);
CREATE FUNCTION pg_temp.change(p_fn TEXT, p_find TEXT, p_with TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE def TEXT := pg_get_functiondef(('public.' || p_fn)::regproc);
BEGIN
  IF (length(def) - length(replace(def, p_find, ''))) <> length(p_find) THEN
    RAISE EXCEPTION '%: expected exactly one "%"', p_fn, p_find;
  END IF;
  EXECUTE replace(def, p_find, p_with);
END;
$$;

SELECT pg_temp.change('app_need_open', $f$WHEN 'business_proof' THEN$f$,
$w$WHEN 'first_request' THEN public.brand_not_started(p_user)
    WHEN 'business_proof' THEN$w$);

SELECT pg_temp.change('notify_people', $f$SELECT p.id, 'first_campaign', NULL, '{}'::JSONB$f$,
$w$SELECT p.id, 'first_request', NULL, '{}'::JSONB
    FROM people p WHERE NOT p.creator AND public.brand_not_started(p.id)
    UNION ALL
    SELECT p.id, 'first_campaign', NULL, '{}'::JSONB$w$);

SELECT pg_temp.change('nudge_goal_met', $f$WHEN p_reason IN ('saved_creators', 'looked_creators')$f$,
$w$WHEN p_reason = 'first_request' THEN EXISTS (SELECT 1 FROM public.collab_requests r WHERE r.from_user_id = p_user AND r.created_at > p_since)
      OR EXISTS (SELECT 1 FROM public.brand_invites i WHERE i.brand_id = p_user AND i.created_at > p_since)
    WHEN p_reason IN ('saved_creators', 'looked_creators')$w$);

-- On for whoever the reminders reach today: the main switch and the share still decide.
INSERT INTO public.nudge_kinds (key, mode) VALUES ('first_request', 'everyone') ON CONFLICT DO NOTHING;

ALTER TABLE public.app_cards DROP CONSTRAINT IF EXISTS app_cards_need_check;
ALTER TABLE public.app_cards ADD CONSTRAINT app_cards_need_check CHECK (need IN (
  'verify', 'price', 'work', 'place', 'about', 'languages', 'photo', 'portfolio', 'campaigns', 'first_campaign',
  'new_designs', 'new_links', 'new_outside', 'new_search', 'niche_design', 'business_proof', 'first_request'));

INSERT INTO public.app_cards (title, body, button, link, art, audience, need, priority, every_hours, max_shows)
SELECT 'You can start today', 'No need to wait for verification. Find a creator you know and send a request. Not on Influnet yet? Invite them.', 'Find a creator',
       '/dashboard/find-creator', 'search', 'brands', 'first_request', 95, 48, 5
WHERE NOT EXISTS (SELECT 1 FROM public.app_cards WHERE need = 'first_request');

-- Who reads the new table from the admin's Claude tools: everything but the code.
SELECT public.mcp_reader_sync();
