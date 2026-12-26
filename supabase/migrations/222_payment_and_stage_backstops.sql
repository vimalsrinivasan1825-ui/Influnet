-- 222: the database refuses what the brutal flow test got past the app
-- (docs/operations/BRUTAL_FLOW_TEST_2026-12-25.md, bugs 1, 2 and 4).

-- ── 1. One paid payment per project stage ───────────────────────────────────
-- Two orders for the same stage could both be captured and both count as paid.
-- The first stays paid; a later one is real money received twice, so it keeps
-- its Razorpay ids under its own status, out of every total, for a refund.
ALTER TABLE public.project_payments DROP CONSTRAINT IF EXISTS project_payments_status_check;
ALTER TABLE public.project_payments ADD CONSTRAINT project_payments_status_check
  CHECK (status IN ('created', 'paid', 'failed', 'refunded', 'duplicate'));

UPDATE public.project_payments p SET status = 'duplicate'
  FROM (SELECT id, row_number() OVER (PARTITION BY project_id, stage_key
                                      ORDER BY paid_at NULLS LAST, created_at, id) AS n
          FROM public.project_payments WHERE status = 'paid') d
 WHERE d.id = p.id AND d.n > 1;

CREATE UNIQUE INDEX IF NOT EXISTS project_payments_one_paid_per_stage
  ON public.project_payments (project_id, stage_key) WHERE status = 'paid';

-- ── 2. A stage moves only the way the pipeline allows ───────────────────────
-- Mirror of STAGE_FLOWS in packages/core/src/project-lifecycle.ts, which stays
-- the source of truth: tests/unit/stage-edges-sql.test.ts compares the two.
--   both     = both sides signed this stage off (or agreed to skip it)
--   business = the brand decides alone; creator = the creator alone
--   complete = both confirmed the project is finished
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
    ('full', 'shooting_in_progress', 'editing_in_progress', 'both', TRUE),
    ('full', 'editing_in_progress', 'sent_for_review', 'both', TRUE),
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
  v_ok := CASE v_edge.leaves_by
       WHEN 'business' THEN v_actor IS NOT DISTINCT FROM OLD.owner_user_id
       WHEN 'creator'  THEN v_actor IS NOT DISTINCT FROM OLD.counterparty_user_id
       WHEN 'complete' THEN coalesce(NEW.owner_confirmed_complete, FALSE)
                        AND coalesce(NEW.counterparty_confirmed_complete, FALSE)
                        AND NEW.status = 'completed'
       ELSE ((v_entry ->> 'owner_signoff_at') IS NOT NULL AND (v_entry ->> 'creator_signoff_at') IS NOT NULL)
         OR (v_edge.skippable AND coalesce(v_entry ->> 'status', '') = 'skipped')
     END;
  IF v_ok THEN RETURN NEW; END IF;

  RAISE EXCEPTION 'stage_violation: % needs % to move on', OLD.current_stage,
    CASE v_edge.leaves_by WHEN 'business' THEN 'the brand' WHEN 'creator' THEN 'the creator' ELSE 'both sides' END;
END;
$$;
REVOKE ALL ON FUNCTION public.enforce_stage_edges() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS enforce_stage_edges_trg ON public.campaign_projects;
CREATE TRIGGER enforce_stage_edges_trg
  BEFORE UPDATE OF current_stage, stage_progress ON public.campaign_projects
  FOR EACH ROW EXECUTE FUNCTION public.enforce_stage_edges();

-- ── 3. "Confirm completion" under a row lock ────────────────────────────────
-- The API read both flags and wrote both back, so two people confirming at once
-- each wrote the other's stale answer and one of them got a 500. Same cure as
-- record_stage_signoff (114): lock, then write only the caller's own.
CREATE OR REPLACE FUNCTION public.record_completion_confirmation(p_project_id BIGINT, p_stage TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER          -- RLS and both triggers must still apply
SET search_path = public
AS $$
DECLARE
  v_actor    UUID := auth.uid();
  v_row      public.campaign_projects%ROWTYPE;
  v_owner    BOOLEAN;
  v_creator  BOOLEAN;
  v_new      BOOLEAN;
  v_progress JSONB;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;

  SELECT * INTO v_row FROM public.campaign_projects WHERE id = p_project_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'project_not_found'; END IF;
  IF v_actor IS DISTINCT FROM v_row.owner_user_id AND v_actor IS DISTINCT FROM v_row.counterparty_user_id THEN
    RAISE EXCEPTION 'not_a_participant';
  END IF;
  -- Already finished: a double tap, or the other side's confirmation got there
  -- with ours already in. Nothing left to do.
  IF v_row.status = 'completed' THEN
    RETURN jsonb_build_object('ok', TRUE, 'both', TRUE, 'changed', FALSE);
  END IF;
  IF v_row.status = 'cancelled' OR v_row.current_stage IS DISTINCT FROM p_stage THEN
    RETURN jsonb_build_object('ok', FALSE, 'current_stage', v_row.current_stage);
  END IF;

  v_owner   := coalesce(v_row.owner_confirmed_complete, FALSE) OR v_actor = v_row.owner_user_id;
  v_creator := coalesce(v_row.counterparty_confirmed_complete, FALSE) OR v_actor = v_row.counterparty_user_id;
  v_new     := v_owner   IS DISTINCT FROM coalesce(v_row.owner_confirmed_complete, FALSE)
            OR v_creator IS DISTINCT FROM coalesce(v_row.counterparty_confirmed_complete, FALSE);

  IF v_owner AND v_creator THEN
    v_progress := coalesce(v_row.stage_progress, '{}'::jsonb);
    v_progress := v_progress
      || jsonb_build_object(p_stage, coalesce(v_progress -> p_stage, '{}'::jsonb)
           || jsonb_build_object('status', 'completed', 'completed_at', now()))
      || jsonb_build_object('project_completed', coalesce(v_progress -> 'project_completed', '{}'::jsonb)
           || jsonb_build_object('status', 'current', 'started_at', now()));
    UPDATE public.campaign_projects
       SET owner_confirmed_complete = TRUE, counterparty_confirmed_complete = TRUE,
           current_stage = 'project_completed', status = 'completed',
           stage_progress = v_progress, updated_at = now()
     WHERE id = p_project_id;
  ELSE
    UPDATE public.campaign_projects
       SET owner_confirmed_complete = v_owner, counterparty_confirmed_complete = v_creator,
           updated_at = now()
     WHERE id = p_project_id;
  END IF;

  RETURN jsonb_build_object('ok', TRUE, 'both', v_owner AND v_creator, 'changed', v_new);
END;
$$;
REVOKE ALL ON FUNCTION public.record_completion_confirmation(BIGINT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_completion_confirmation(BIGINT, TEXT) TO authenticated;
