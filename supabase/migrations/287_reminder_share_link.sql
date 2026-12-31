-- "Send your link to a brand", and the collab reward read from its setting.
--
-- The owner, 2026-12-31: Influnet does not hand out projects. A creator sends their
-- Influnet link to a brand that wants to work with them, and the brand sends the request.
-- This adds that reminder for verified creators nobody has sent a request yet. It has no
-- row in nudge_kinds, so it is off until someone turns it on in the console.
--
-- 285 is patched in place, not repeated. A piece that is not there exactly once stops the
-- migration instead of quietly missing one.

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

SELECT pg_temp.change('notify_people', $f$SELECT p.id, 'first_campaign', NULL, '{}'::JSONB$f$, $w$SELECT p.id, 'share_link', NULL, '{}'::JSONB
    FROM creators p WHERE NOT p.locked
      AND EXISTS (SELECT 1 FROM public.influencer_profiles u WHERE u.user_id = p.id AND u.username IS NOT NULL)
      AND coalesce((SELECT st.proven FROM public.first_collab_standing(p.id) st), FALSE)
      AND NOT EXISTS (SELECT 1 FROM public.collab_requests r WHERE r.to_user_id = p.id)
    UNION ALL
    SELECT p.id, 'first_campaign', NULL, '{}'::JSONB$w$);

SELECT pg_temp.change('notify_people', $f$jsonb_build_object('goal', c.goal_views,$f$,
  $w$jsonb_build_object('months', (SELECT f.reward_months FROM public.first_collab_settings f), 'goal', c.goal_views,$w$);

SELECT pg_temp.change('nudge_goal_met', $f$WHEN p_reason IN ('saved_creators', 'looked_creators')$f$,
  $w$WHEN p_reason = 'share_link' THEN EXISTS (SELECT 1 FROM public.collab_requests r WHERE r.to_user_id = p_user AND r.created_at > p_since)
    WHEN p_reason IN ('saved_creators', 'looked_creators')$w$);
