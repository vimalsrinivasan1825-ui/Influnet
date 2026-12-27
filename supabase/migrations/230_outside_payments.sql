-- 230: a payment made outside Razorpay (UPI, bank transfer, card, cash).
--
-- Until now a payment step opened only when Razorpay confirmed the money, so a
-- brand that paid the creator directly was stuck. The brand can now say so,
-- with how it was paid and a screenshot, and the step opens when the CREATOR
-- says the money arrived. The brand's word alone never opens it.
--
-- Everything goes through the two functions below. The table takes no direct
-- writes, so nobody can confirm their own claim by calling the API around the app.

-- How a paid row was paid. Every row so far is Razorpay.
ALTER TABLE public.project_payments ADD COLUMN IF NOT EXISTS method TEXT NOT NULL DEFAULT 'razorpay';

CREATE TABLE IF NOT EXISTS public.project_payment_claims (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id    BIGINT NOT NULL REFERENCES public.campaign_projects (id) ON DELETE CASCADE,
  stage_key     TEXT NOT NULL CHECK (stage_key IN ('advance_payment', 'final_payment', 'quick_payment')),
  amount        INTEGER NOT NULL CHECK (amount > 0),   -- paise, from the agreed terms
  method        TEXT NOT NULL CHECK (method IN ('upi', 'bank_transfer', 'card', 'cash', 'other')),
  reference     TEXT CHECK (char_length(reference) <= 100),
  proof_path    TEXT,                                  -- in the private project-assets bucket
  status        TEXT NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'confirmed', 'rejected', 'withdrawn', 'superseded')),
  reject_reason TEXT CHECK (char_length(reject_reason) <= 300),
  claimed_by    UUID REFERENCES public.profiles (id) ON DELETE SET NULL,
  answered_by   UUID REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  answered_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS project_payment_claims_project_idx ON public.project_payment_claims (project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS project_payment_claims_claimed_by_idx ON public.project_payment_claims (claimed_by);
CREATE INDEX IF NOT EXISTS project_payment_claims_answered_by_idx ON public.project_payment_claims (answered_by);
-- One open question per stage.
CREATE UNIQUE INDEX IF NOT EXISTS project_payment_claims_one_pending
  ON public.project_payment_claims (project_id, stage_key) WHERE status = 'pending';

ALTER TABLE public.project_payment_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.project_payment_claims FROM anon, authenticated;
GRANT SELECT ON public.project_payment_claims TO authenticated;
GRANT ALL ON public.project_payment_claims TO service_role;
DROP POLICY IF EXISTS project_payment_claims_select ON public.project_payment_claims;
CREATE POLICY project_payment_claims_select ON public.project_payment_claims
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.campaign_projects p
     WHERE p.id = project_id
       AND (p.owner_user_id = (SELECT auth.uid()) OR p.counterparty_user_id = (SELECT auth.uid()))
  ));

-- ── The brand: "I paid this another way" ────────────────────────────────────
CREATE OR REPLACE FUNCTION public.claim_outside_payment(
  p_project_id BIGINT, p_stage_key TEXT, p_method TEXT,
  p_reference TEXT DEFAULT NULL, p_proof_path TEXT DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_actor  UUID := auth.uid();
  v_row    public.campaign_projects%ROWTYPE;
  v_rupees NUMERIC;
  v_id     UUID;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;
  SELECT * INTO v_row FROM public.campaign_projects WHERE id = p_project_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'project_not_found'; END IF;
  IF v_actor IS DISTINCT FROM v_row.owner_user_id THEN RAISE EXCEPTION 'only_the_brand'; END IF;
  IF v_row.counterparty_user_id IS NULL THEN RAISE EXCEPTION 'no_creator'; END IF;
  IF v_row.status <> 'active' THEN RAISE EXCEPTION 'project_not_active'; END IF;
  IF p_stage_key NOT IN ('advance_payment', 'final_payment', 'quick_payment')
     OR v_row.current_stage IS DISTINCT FROM p_stage_key THEN
    RAISE EXCEPTION 'not_at_this_stage';
  END IF;
  IF EXISTS (SELECT 1 FROM public.project_payments
              WHERE project_id = p_project_id AND stage_key = p_stage_key AND status = 'paid') THEN
    RAISE EXCEPTION 'already_paid';
  END IF;
  -- The proof has to sit in this project's own folder.
  IF p_proof_path IS NOT NULL
     AND (p_proof_path NOT LIKE p_project_id::TEXT || '/payments/%' OR p_proof_path LIKE '%..%') THEN
    RAISE EXCEPTION 'bad_proof';
  END IF;

  -- The agreed sum, never one the brand types. Same rule as the Razorpay order.
  v_rupees := CASE p_stage_key
    WHEN 'quick_payment'   THEN v_row.budget
    WHEN 'advance_payment' THEN coalesce(v_row.advance_amount, v_row.budget)
    ELSE v_row.budget - coalesce(v_row.advance_amount, v_row.budget)
  END;
  IF v_rupees IS NULL OR v_rupees <= 0 THEN RAISE EXCEPTION 'no_amount'; END IF;

  INSERT INTO public.project_payment_claims (project_id, stage_key, amount, method, reference, proof_path, claimed_by)
  VALUES (p_project_id, p_stage_key, round(v_rupees * 100)::INTEGER, p_method, nullif(btrim(p_reference), ''), p_proof_path, v_actor)
  RETURNING id INTO v_id;
  RETURN v_id;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'already_waiting';
END;
$$;

-- ── The answer: the creator confirms or refuses, the brand can take it back ─
CREATE OR REPLACE FUNCTION public.answer_outside_payment(p_claim_id UUID, p_action TEXT, p_reason TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_claim public.project_payment_claims%ROWTYPE;
  v_row   public.campaign_projects%ROWTYPE;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;
  SELECT * INTO v_claim FROM public.project_payment_claims WHERE id = p_claim_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'claim_not_found'; END IF;
  -- Project first, then claim: the same order as claiming, so two calls cannot deadlock.
  SELECT * INTO v_row FROM public.campaign_projects WHERE id = v_claim.project_id FOR UPDATE;
  SELECT * INTO v_claim FROM public.project_payment_claims WHERE id = p_claim_id FOR UPDATE;

  IF p_action = 'withdraw' THEN
    IF v_actor IS DISTINCT FROM v_row.owner_user_id THEN RAISE EXCEPTION 'only_the_brand'; END IF;
  ELSIF p_action IN ('confirm', 'reject') THEN
    IF v_actor IS DISTINCT FROM v_row.counterparty_user_id THEN RAISE EXCEPTION 'only_the_creator'; END IF;
  ELSE
    RAISE EXCEPTION 'unknown_action';
  END IF;
  IF v_claim.status <> 'pending' THEN RAISE EXCEPTION 'already_answered'; END IF;
  IF v_row.status <> 'active' THEN RAISE EXCEPTION 'project_not_active'; END IF;

  UPDATE public.project_payment_claims
     SET status = CASE p_action WHEN 'confirm' THEN 'confirmed' WHEN 'reject' THEN 'rejected' ELSE 'withdrawn' END,
         reject_reason = CASE WHEN p_action = 'reject' THEN nullif(btrim(p_reason), '') END,
         answered_by = v_actor, answered_at = now()
   WHERE id = p_claim_id;

  IF p_action = 'confirm' THEN
    -- The ledger row every total, invoice and completion check already reads.
    INSERT INTO public.project_payments (project_id, stage_key, amount, status, payer_id, paid_at, method, notes)
    VALUES (v_claim.project_id, v_claim.stage_key, v_claim.amount, 'paid', v_claim.claimed_by, now(), v_claim.method,
            jsonb_build_object('claim_id', v_claim.id, 'reference', v_claim.reference));
    UPDATE public.project_stage_items
       SET done_at = now(), done_by = v_actor
     WHERE project_id = v_claim.project_id AND stage_key = v_claim.stage_key AND is_gate AND done_at IS NULL;
    IF NOT EXISTS (SELECT 1 FROM public.project_stage_items
                    WHERE project_id = v_claim.project_id AND stage_key = v_claim.stage_key AND is_gate) THEN
      RAISE EXCEPTION 'checklist_missing';
    END IF;
  END IF;

  RETURN jsonb_build_object('project_id', v_claim.project_id, 'stage_key', v_claim.stage_key,
                            'amount', v_claim.amount, 'method', v_claim.method);
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'already_paid';
END;
$$;

REVOKE ALL ON FUNCTION public.claim_outside_payment(BIGINT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.answer_outside_payment(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_outside_payment(BIGINT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.answer_outside_payment(UUID, TEXT, TEXT) TO authenticated;

-- ── Razorpay confirmed the same stage meanwhile: nothing left to ask ────────
CREATE OR REPLACE FUNCTION public.close_claims_when_paid()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  UPDATE public.project_payment_claims SET status = 'superseded', answered_at = now()
   WHERE project_id = NEW.project_id AND stage_key = NEW.stage_key AND status = 'pending';
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.close_claims_when_paid() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS close_claims_when_paid_trg ON public.project_payments;
CREATE TRIGGER close_claims_when_paid_trg
  AFTER INSERT OR UPDATE OF status ON public.project_payments
  FOR EACH ROW WHEN (NEW.status = 'paid') EXECUTE FUNCTION public.close_claims_when_paid();

-- ── Live updates ────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') AND NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
     WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'project_payment_claims'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.project_payment_claims;
  END IF;
END $$;

-- ── A screenshot sent as proof stays put ────────────────────────────────────
-- Participants may delete files they put under their project (057), but not the
-- proof of a payment.
DROP POLICY IF EXISTS project_assets_storage_delete ON storage.objects;
CREATE POLICY project_assets_storage_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'project-assets'
    AND (storage.foldername(name))[2] IS DISTINCT FROM 'payments'
    AND EXISTS (
      SELECT 1 FROM public.campaign_projects p
      WHERE p.id::text = (storage.foldername(name))[1]
        AND (p.owner_user_id = auth.uid() OR p.counterparty_user_id = auth.uid())
    )
  );
