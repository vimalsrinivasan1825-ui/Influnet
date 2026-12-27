-- 232: shooting and editing need only the creator's tap (owner, 2026-12-27).
--
-- Both sides had to confirm every one of these steps, so a creator who had
-- finished shooting waited for a brand that had nothing to look at. The brand
-- still decides everything it decides today: the plan, the draft, the final
-- version and every payment. Only 'shooting_in_progress' and
-- 'editing_in_progress' change, from 'both' to 'creator'.
--
-- Replaces project_stage_edges() and enforce_stage_edges() from 222. Every other
-- row and rule is copied from there unchanged. Safe to run twice.

CREATE OR REPLACE FUNCTION public.project_stage_edges()
RETURNS TABLE (flow_key TEXT, from_stage TEXT, to_stage TEXT, leaves_by TEXT, skippable BOOLEAN)
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  VALUES
    ('full', 'collaboration_started', 'project_discussion', 'both', TRUE),
    ('full', 'project_discussion', 'advance_payment', 'both', TRUE),
    ('full', 'advance_payment', 'content_planning', 'both', FALSE),
    ('full', 'content_planning', 'content_confirmation', 'both', TRUE),
    ('full', 'content_confirmation', 'shooting_in_progress', 'both', TRUE),
    ('full', 'shooting_in_progress', 'editing_in_progress', 'creator', TRUE),
    ('full', 'editing_in_progress', 'sent_for_review', 'creator', TRUE),
    ('full', 'sent_for_review', 'revisions', 'business', FALSE),
    ('full', 'sent_for_review', 'final_approval', 'business', FALSE),
    ('full', 'revisions', 'sent_for_review', 'creator', FALSE),
    ('full', 'final_approval', 'final_payment', 'both', FALSE),
    ('full', 'final_payment', 'project_completed', 'complete', FALSE),
    ('short_pay_after', 'quick_agreement', 'quick_delivery', 'both', FALSE),
    ('short_pay_after', 'quick_delivery', 'quick_payment', 'both', FALSE),
    ('short_pay_after', 'quick_payment', 'project_completed', 'complete', FALSE),
    ('short_pay_before', 'quick_agreement', 'quick_payment', 'both', FALSE),
    ('short_pay_before', 'quick_payment', 'quick_delivery', 'both', FALSE),
    ('short_pay_before', 'quick_delivery', 'project_completed', 'complete', FALSE)
$$;

-- Runs after enforce_project_consent (triggers fire in name order), which
-- already stops one side writing the other's signature or confirmation. This
-- one says which stage may follow which, and who had to agree.
CREATE OR REPLACE FUNCTION public.enforce_stage_edges()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_edge  RECORD;
  v_entry JSONB;
  v_key   TEXT;
  v_ok    BOOLEAN;
  v_both  BOOLEAN;
BEGIN
  -- The service path (webhooks, admin tools) and admins, as in 081.
  IF v_actor IS NULL
     OR EXISTS (SELECT 1 FROM public.profiles WHERE id = v_actor AND role = 'admin') THEN
    RETURN NEW;
  END IF;

  -- A skip can only be proposed as yourself. Otherwise one side could write the
  -- other's proposal, then "accept" it.
  IF NEW.stage_progress IS DISTINCT FROM OLD.stage_progress THEN
    FOR v_key IN SELECT jsonb_object_keys(coalesce(NEW.stage_progress, '{}'::jsonb)) LOOP
      IF coalesce(NEW.stage_progress -> v_key ->> 'skip_proposed_by', '') NOT IN
           ('', v_actor::TEXT, coalesce(OLD.stage_progress -> v_key ->> 'skip_proposed_by', '')) THEN
        RAISE EXCEPTION 'consent_violation: a skip can only be proposed as yourself on stage %', v_key;
      END IF;
    END LOOP;
  END IF;

  IF NEW.current_stage IS NOT DISTINCT FROM OLD.current_stage OR OLD.current_stage IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_edge FROM public.project_stage_edges() e
   WHERE e.flow_key = coalesce(OLD.flow_key, 'full')
     AND e.from_stage = OLD.current_stage AND e.to_stage = NEW.current_stage;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'stage_violation: % does not lead to %', OLD.current_stage, NEW.current_stage;
  END IF;

  v_entry := coalesce(NEW.stage_progress, '{}'::jsonb) -> OLD.current_stage;
  -- Two ways out that any step allows where they apply: both sides signed it off
  -- (how a creator's step was left before 232, so projects in flight and older
  -- servers still work), or both agreed to skip it.
  v_both := ((v_entry ->> 'owner_signoff_at') IS NOT NULL AND (v_entry ->> 'creator_signoff_at') IS NOT NULL)
         OR (v_edge.skippable AND coalesce(v_entry ->> 'status', '') = 'skipped');
  v_ok := CASE v_edge.leaves_by
       WHEN 'business' THEN v_actor IS NOT DISTINCT FROM OLD.owner_user_id
       WHEN 'creator'  THEN v_actor IS NOT DISTINCT FROM OLD.counterparty_user_id
                         OR (v_edge.skippable AND v_both)
       WHEN 'complete' THEN coalesce(NEW.owner_confirmed_complete, FALSE)
                        AND coalesce(NEW.counterparty_confirmed_complete, FALSE)
                        AND NEW.status = 'completed'
       ELSE v_both
     END;
  IF v_ok THEN RETURN NEW; END IF;

  RAISE EXCEPTION 'stage_violation: % needs % to move on', OLD.current_stage,
    CASE v_edge.leaves_by WHEN 'business' THEN 'the brand' WHEN 'creator' THEN 'the creator' ELSE 'both sides' END;
END;
$$;
REVOKE ALL ON FUNCTION public.enforce_stage_edges() FROM PUBLIC, anon, authenticated;

-- What an update on a step is. Until now every one was a plain update, so nothing
-- could tell "here is the plan" or "please change this" from a chat remark, and
-- the project could not say whose turn it was after a change was asked for.
--   submission = the creator hands in the plan, the draft or the work
--   change     = the brand asks for something to be different
ALTER TABLE public.project_stage_entries
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'update'
  CHECK (kind IN ('update', 'submission', 'change'));

NOTIFY pgrst, 'reload schema';
