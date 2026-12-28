-- 235: a brand that approved the work by mistake can send it back.
--
-- An approval was final: the project went to the payment step and nothing led
-- back, so a brand that tapped Approve on the wrong reel had to pay for it or
-- cancel (reported from testing with real customers, 2026-12-28). Now the brand
-- can send it back, saying what to change, for as long as nothing is paid. The
-- creator does not have to agree: it is the same request the brand could have
-- made one tap earlier.
--
-- Paid, or waiting for the creator to confirm a payment: refused. Safe to run twice.

-- Copied from 232 unchanged but for the one marked line.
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

  -- The one way back, and only from inside reopen_for_rework() below. A caller
  -- cannot switch this on: set_config is not reachable through PostgREST (082).
  IF coalesce(current_setting('influnet.rework', true), 'off') = 'on' THEN RETURN NEW; END IF;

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


CREATE OR REPLACE FUNCTION public.reopen_for_rework(p_project_id BIGINT, p_note TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_actor  UUID := auth.uid();
  v_row    public.campaign_projects%ROWTYPE;
  v_note   TEXT := btrim(coalesce(p_note, ''));
  v_to     TEXT;
  v_clear  TEXT[];
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;
  SELECT * INTO v_row FROM public.campaign_projects WHERE id = p_project_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'project_not_found'; END IF;
  IF v_actor IS DISTINCT FROM v_row.owner_user_id THEN RAISE EXCEPTION 'only_the_brand'; END IF;
  IF v_row.counterparty_user_id IS NULL THEN RAISE EXCEPTION 'no_creator'; END IF;
  IF v_row.status <> 'active' OR v_row.cancel_requested_by IS NOT NULL THEN RAISE EXCEPTION 'project_not_active'; END IF;
  IF v_note = '' OR char_length(v_note) > 2000 THEN RAISE EXCEPTION 'note_needed'; END IF;

  -- Mirrors reworkStage() in packages/core/src/project-lifecycle.ts.
  IF coalesce(v_row.flow_key, 'full') = 'full' AND v_row.current_stage IN ('final_approval', 'final_payment') THEN
    v_to := 'revisions';
    v_clear := ARRAY['revisions', 'sent_for_review', 'final_approval', 'final_payment'];
  ELSIF v_row.flow_key = 'short_pay_after' AND v_row.current_stage = 'quick_payment' THEN
    v_to := 'quick_delivery';
    v_clear := ARRAY['quick_delivery', 'quick_payment'];
  ELSE
    RAISE EXCEPTION 'nothing_to_reopen';
  END IF;

  IF coalesce(v_row.counterparty_confirmed_complete, FALSE)
     OR EXISTS (SELECT 1 FROM public.project_payments
                 WHERE project_id = p_project_id AND stage_key = v_row.current_stage AND status = 'paid')
     OR EXISTS (SELECT 1 FROM public.project_stage_items
                 WHERE project_id = p_project_id AND stage_key = v_row.current_stage
                   AND stage_key IN ('final_payment', 'quick_payment') AND is_gate AND done_at IS NOT NULL) THEN
    RAISE EXCEPTION 'already_paid';
  END IF;
  IF EXISTS (SELECT 1 FROM public.project_payment_claims
              WHERE project_id = p_project_id AND stage_key = v_row.current_stage AND status = 'pending') THEN
    RAISE EXCEPTION 'payment_waiting';
  END IF;

  -- Both approvals are taken back, so the new version needs both again. Two
  -- updates on purpose: the consent trigger lets nobody blank the other side's
  -- signature inside a step, so the old steps go first and a fresh one follows.
  PERFORM set_config('influnet.rework', 'on', true);
  UPDATE public.campaign_projects
     SET current_stage = v_to, stage_progress = coalesce(stage_progress, '{}'::jsonb) - v_clear,
         owner_confirmed_complete = FALSE, updated_at = now()
   WHERE id = p_project_id;
  PERFORM set_config('influnet.rework', 'off', true);
  UPDATE public.campaign_projects
     SET stage_progress = stage_progress || jsonb_build_object(v_to,
           jsonb_build_object('status', 'current', 'started_at', now(), 'reopened_from', v_row.current_stage))
   WHERE id = p_project_id;

  UPDATE public.project_stage_items SET done_at = NULL, done_by = NULL
   WHERE project_id = p_project_id AND stage_key = ANY (v_clear) AND done_at IS NOT NULL;

  -- The creator reads this on the job card, and it makes it their turn.
  INSERT INTO public.project_stage_entries (project_id, stage_key, author_user_id, body, kind)
  VALUES (p_project_id, v_to, v_actor, v_note, 'change');

  RETURN jsonb_build_object('from', v_row.current_stage, 'to', v_to);
END;
$$;
REVOKE ALL ON FUNCTION public.reopen_for_rework(BIGINT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reopen_for_rework(BIGINT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
