// Prove migration 235 WITHOUT applying it (one transaction that always aborts).
//   The brand can send approved work back while nothing is paid; the creator
//   cannot, nobody can once it is paid or a payment waits, and writing the stage
//   directly is still refused.
// Usage: node --env-file=apps/web/.env.local tests/e2e/prove-235-rollback.mjs
import { readFileSync } from 'node:fs';
import { sql, PROJECT_REF } from './lib/sql.mjs';

const migration = readFileSync(new URL('../../supabase/migrations/235_reopen_for_rework.sql', import.meta.url), 'utf8');
const body = `
SET LOCAL lock_timeout = '3s';
${migration}
DO $p$
DECLARE brand uuid; maker uuid; pid bigint; r jsonb := '{}'::jsonb; t record; why text; signed jsonb; row record;
BEGIN
  SELECT id, owner_user_id, counterparty_user_id INTO pid, brand, maker FROM public.campaign_projects
   WHERE owner_user_id IS NOT NULL AND counterparty_user_id IS NOT NULL AND flow_key = 'short_pay_after' AND status = 'active' LIMIT 1;
  IF pid IS NULL THEN RAISE EXCEPTION 'PROOF:{"error":"no quick project to try on"}'; END IF;

  FOR t IN SELECT * FROM (VALUES
    ('quick_brand',    'quick_payment', 'brand', 'none',  'rpc'),
    ('quick_creator',  'quick_payment', 'maker', 'none',  'rpc'),
    ('quick_paid',     'quick_payment', 'brand', 'paid',  'rpc'),
    ('quick_ticked',   'quick_payment', 'brand', 'tick',  'rpc'),
    ('quick_claimed',  'quick_payment', 'brand', 'claim', 'rpc'),
    ('quick_too_soon', 'quick_delivery','brand', 'none',  'rpc'),
    ('direct_write',   'quick_payment', 'brand', 'none',  'direct'),
    ('after_rpc_direct','quick_payment','brand', 'none',  'both')
  ) v(name, stage, who, money, how) LOOP
    BEGIN
      PERFORM set_config('request.jwt.claims', '', true);
      PERFORM set_config('request.jwt.claim.sub', '', true);
      DELETE FROM public.project_payments WHERE project_id = pid;
      DELETE FROM public.project_payment_claims WHERE project_id = pid;
      DELETE FROM public.project_stage_items WHERE project_id = pid;
      INSERT INTO public.project_stage_items (project_id, stage_key, label, owner_role, is_required, is_gate, position, done_at) VALUES
        (pid, 'quick_delivery', 'Work delivered', 'creator', true, false, 0, now()),
        (pid, 'quick_delivery', 'Delivery confirmed by brand', 'business', true, false, 1, now()),
        (pid, 'quick_payment', 'Payment received', 'business', true, true, 0, CASE WHEN t.money = 'tick' THEN now() END);
      signed := jsonb_build_object('quick_delivery', jsonb_build_object('status', 'completed',
        'owner_signoff_at', now(), 'owner_signoff_by', brand, 'creator_signoff_at', now(), 'creator_signoff_by', maker));
      UPDATE public.campaign_projects SET current_stage = t.stage, stage_progress = signed, cancel_requested_by = NULL,
             owner_confirmed_complete = true, counterparty_confirmed_complete = false WHERE id = pid;
      IF t.money = 'paid' THEN
        INSERT INTO public.project_payments (project_id, stage_key, amount, status, payer_id, paid_at) VALUES (pid, 'quick_payment', 100, 'paid', brand, now());
      ELSIF t.money = 'claim' THEN
        INSERT INTO public.project_payment_claims (project_id, stage_key, amount, method, claimed_by) VALUES (pid, 'quick_payment', 100, 'upi', brand);
      END IF;
      PERFORM set_config('request.jwt.claims', json_build_object('sub', CASE t.who WHEN 'brand' THEN brand ELSE maker END, 'role', 'authenticated')::text, true);
      why := 'ok';
      BEGIN
        IF t.how <> 'direct' THEN PERFORM public.reopen_for_rework(pid, 'New reel please, not an old one'); END IF;
        IF t.how = 'direct' THEN UPDATE public.campaign_projects SET current_stage = 'quick_delivery' WHERE id = pid; END IF;
        IF t.how = 'both' THEN UPDATE public.campaign_projects SET current_stage = 'quick_payment' WHERE id = pid; END IF;
      EXCEPTION WHEN OTHERS THEN why := split_part(SQLERRM, ':', 1);
      END;
      r := r || jsonb_build_object(t.name, why);
      IF t.name = 'quick_brand' THEN
        SELECT p.current_stage AS stage, p.owner_confirmed_complete AS conf,
               p.stage_progress -> 'quick_delivery' ->> 'creator_signoff_at' AS sig,
               (SELECT count(*) FROM public.project_stage_items i WHERE i.project_id = pid AND i.done_at IS NOT NULL) AS ticks,
               (SELECT count(*) FROM public.project_stage_entries e WHERE e.project_id = pid AND e.kind = 'change' AND e.stage_key = 'quick_delivery' AND e.body LIKE 'New reel%') AS notes
          INTO row FROM public.campaign_projects p WHERE p.id = pid;
        r := r || jsonb_build_object('stage', row.stage, 'signature_gone', row.sig IS NULL, 'ticks', row.ticks, 'note_saved', row.notes = 1, 'confirmed', row.conf);
      END IF;
    END;
  END LOOP;

  -- The full flow, from both places the approval can be taken back.
  SELECT id, owner_user_id INTO pid, brand FROM public.campaign_projects
   WHERE owner_user_id IS NOT NULL AND counterparty_user_id IS NOT NULL AND coalesce(flow_key, 'full') = 'full' AND status = 'active' LIMIT 1;
  FOR t IN SELECT unnest(ARRAY['final_approval', 'final_payment', 'advance_payment']) AS stage LOOP
    PERFORM set_config('request.jwt.claims', '', true);
    DELETE FROM public.project_payments WHERE project_id = pid AND stage_key = 'final_payment';
    DELETE FROM public.project_payment_claims WHERE project_id = pid;
    UPDATE public.project_stage_items SET done_at = NULL WHERE project_id = pid AND stage_key = 'final_payment';
    UPDATE public.campaign_projects SET current_stage = t.stage, cancel_requested_by = NULL, counterparty_confirmed_complete = false WHERE id = pid;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', brand, 'role', 'authenticated')::text, true);
    BEGIN PERFORM public.reopen_for_rework(pid, 'x'); SELECT current_stage INTO why FROM public.campaign_projects WHERE id = pid;
    EXCEPTION WHEN OTHERS THEN why := split_part(SQLERRM, ':', 1); END;
    r := r || jsonb_build_object('full_' || t.stage, why);
  END LOOP;
  PERFORM set_config('request.jwt.claims', '', true);
  RAISE EXCEPTION 'PROOF:%', r::text;
END
$p$;`;

// For a local Postgres instead of the Management API: --print | psql
if (process.argv.includes('--print')) { console.log(`BEGIN;\n${body}\nROLLBACK;`); process.exit(0); }

let out;
try { await sql(`BEGIN;\n${body}\nROLLBACK;`); out = { error: 'did not abort' }; }
catch (e) {
  const m = String(e.message).match(/PROOF:(\{.*?\})(?:\\n|\n|\s)*CONTEXT/s);
  out = m ? JSON.parse(m[1].replace(/\\"/g, '"')) : { error: String(e.message).slice(0, 900) };
}
console.log(`project ${PROJECT_REF}\n`);
if (out.error) { console.log(out.error); process.exit(2); }
const want = {
  quick_brand: 'ok', stage: 'quick_delivery', signature_gone: true, ticks: 0, note_saved: true, confirmed: false,
  quick_creator: 'only_the_brand', quick_paid: 'already_paid', quick_ticked: 'already_paid', quick_claimed: 'payment_waiting',
  quick_too_soon: 'nothing_to_reopen', direct_write: 'stage_violation', after_rpc_direct: 'stage_violation',
  full_final_approval: 'revisions', full_final_payment: 'revisions', full_advance_payment: 'nothing_to_reopen',
};
let failed = 0;
for (const [k, v] of Object.entries(want)) { const ok = out[k] === v; console.log(`${ok ? '✓' : '✗'} ${k} = ${out[k]}${ok ? '' : ` (wanted ${v})`}`); if (!ok) failed++; }
console.log(failed ? `\n${failed} FAILED` : '\nAll proofs passed, nothing was persisted.');
process.exit(failed ? 1 : 0);
