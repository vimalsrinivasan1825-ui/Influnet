// Prove migration 232 WITHOUT applying it (one transaction that always aborts).
//   After it: the creator alone finishes shooting and editing, the brand cannot,
//   nobody passes a payment step or the plan alone, and entries carry a kind.
// Usage: node --env-file=apps/web/.env.local tests/e2e/prove-232-rollback.mjs

import { readFileSync } from 'node:fs';
import { sql, PROJECT_REF } from './lib/sql.mjs';

const migration = readFileSync(new URL('../../supabase/migrations/232_creator_finishes_shoot_and_edit.sql', import.meta.url), 'utf8');

const body = `
SET LOCAL lock_timeout = '3s';
${migration}
DO $p$
DECLARE brand uuid; maker uuid; pid bigint; r jsonb := '{}'::jsonb; t record; ok boolean;
BEGIN
  SELECT id INTO brand FROM public.profiles WHERE role = 'business_owner' ORDER BY created_at LIMIT 1;
  SELECT id INTO maker FROM public.profiles WHERE role = 'influencer' ORDER BY created_at LIMIT 1;
  SELECT id INTO pid FROM public.campaign_projects
   WHERE owner_user_id IS NOT NULL AND counterparty_user_id IS NOT NULL AND coalesce(flow_key,'full') = 'full' AND status = 'active' LIMIT 1;
  IF pid IS NULL THEN RAISE EXCEPTION 'PROOF:{"error":"no project to try on"}'; END IF;
  SELECT owner_user_id, counterparty_user_id INTO brand, maker FROM public.campaign_projects WHERE id = pid;

  FOR t IN SELECT * FROM (VALUES
    ('creator_shoot', 'shooting_in_progress', 'editing_in_progress', 'maker'),
    ('creator_edit',  'editing_in_progress',  'sent_for_review',     'maker'),
    ('brand_shoot',   'shooting_in_progress', 'editing_in_progress', 'brand'),
    ('brand_edit',    'editing_in_progress',  'sent_for_review',     'brand'),
    ('creator_plan',  'content_confirmation', 'shooting_in_progress','maker'),
    ('brand_advance', 'advance_payment',      'content_planning',    'brand'),
    ('creator_review','sent_for_review',      'final_approval',      'maker')
  ) v(name, a, b, who) LOOP
    PERFORM set_config('request.jwt.claims', '', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    UPDATE public.campaign_projects SET current_stage = t.a, stage_progress = '{}'::jsonb WHERE id = pid;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', CASE t.who WHEN 'brand' THEN brand ELSE maker END, 'role', 'authenticated')::text, true);
    BEGIN
      UPDATE public.campaign_projects SET current_stage = t.b WHERE id = pid;
      ok := true;
    EXCEPTION WHEN OTHERS THEN ok := false; r := r || jsonb_build_object(t.name || '_why', SQLERRM);
    END;
    r := r || jsonb_build_object(t.name, ok);
  END LOOP;
  PERFORM set_config('request.jwt.claims', '', true);
  r := r || jsonb_build_object('kind', EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'project_stage_entries' AND column_name = 'kind'));
  RAISE EXCEPTION 'PROOF:%', r::text;
END
$p$;`;

let out;
try { await sql(`BEGIN;\n${body}\nROLLBACK;`); out = { error: 'did not abort' }; }
catch (e) {
  const m = String(e.message).match(/PROOF:(\{.*?\})(?:\\n|\n|\s)*CONTEXT/s);
  out = m ? JSON.parse(m[1].replace(/\\"/g, '"')) : { error: String(e.message).slice(0, 900) };
}
console.log(`project ${PROJECT_REF}\n${JSON.stringify(out, null, 1)}\n`);
if (out.error) process.exit(2);
const want = { creator_shoot: true, creator_edit: true, brand_shoot: false, brand_edit: false, creator_plan: false, brand_advance: false, creator_review: false, kind: true };
let failed = 0;
for (const [k, v] of Object.entries(want)) { const ok = out[k] === v; console.log(`${ok ? '✓' : '✗'} ${k} = ${out[k]}`); if (!ok) failed++; }
console.log(failed ? `\n${failed} FAILED` : '\nAll proofs passed, nothing was persisted.');
process.exit(failed ? 1 : 0);
