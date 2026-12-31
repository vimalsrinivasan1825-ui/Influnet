// Prove migrations 270 and 271 WITHOUT applying it (one transaction that always aborts).
//   Assigning, calls, call backs, notes, the filters, and who may read them.
// Usage: node --env-file=apps/web/.env.local tests/e2e/prove-270-rollback.mjs
import { readFileSync } from 'node:fs';
import { sql, PROJECT_REF } from './lib/sql.mjs';

const migration = ['270_first_collab_followup', '271_first_collab_report_city']
  .map((f) => readFileSync(new URL(`../../supabase/migrations/${f}.sql`, import.meta.url), 'utf8')).join('\n');
const body = `
SET LOCAL lock_timeout = '3s';
${migration}
DO $p$
DECLARE boss uuid; maker uuid; r jsonb := '{}'::jsonb; rep jsonb; why text; today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  SELECT id INTO boss FROM public.profiles WHERE role = 'admin' AND is_super_admin LIMIT 1;
  SELECT user_id INTO maker FROM public.influencer_profiles ip JOIN public.profiles p ON p.id = ip.user_id
   WHERE NOT EXISTS (SELECT 1 FROM public.push_devices d WHERE d.user_id = ip.user_id) LIMIT 1;
  DELETE FROM public.first_collab_help; DELETE FROM public.first_collabs;
  INSERT INTO public.first_collabs (user_id, followers, goal_views) VALUES (maker, 12000, 5000);
  UPDATE public.influencer_profiles SET languages = '["Tamil","English"]', city = 'Madurai' WHERE user_id = maker;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', boss, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  PERFORM set_config('request.jwt.claim.sub', boss::text, true);

  r := r || jsonb_build_object('help_off_at_first', (SELECT NOT help_open FROM public.first_collab_settings));
  rep := public.admin_first_collab_report(p_filter => 'needs');
  r := r || jsonb_build_object('unreachable_needs_us', rep -> 'total', 'languages', rep -> 'languages', 'city', rep -> 'rows' -> 0 -> 'location', 'boss_on_team', rep -> 'team' @> jsonb_build_array(jsonb_build_object('id', boss)));
  r := r || jsonb_build_object('tamil', public.admin_first_collab_report(p_language => 'Tamil') -> 'total', 'hindi', public.admin_first_collab_report(p_language => 'Hindi') -> 'total');

  r := r || jsonb_build_object('assigned', public.first_collab_assign(ARRAY[maker], boss, boss));
  r := r || jsonb_build_object('mine', public.admin_first_collab_report(p_filter => 'mine') -> 'total',
    'by_person', public.admin_first_collab_report(p_filter => boss::text) -> 'total');
  BEGIN PERFORM public.first_collab_assign(ARRAY[maker], maker, boss); why := 'allowed'; EXCEPTION WHEN OTHERS THEN why := SQLERRM; END;
  r := r || jsonb_build_object('assign_to_a_creator', why);

  INSERT INTO public.first_collab_help (user_id, way, phone) VALUES (maker, 'call', '+919876543210');
  PERFORM public.first_collab_contacted(maker, boss, 'call', 'no_answer', NULL, today);
  r := r || jsonb_build_object('no_answer_keeps_request', (SELECT count(*) FROM public.first_collab_help WHERE status = 'open'),
    'call_back_due', public.admin_first_collab_report(p_filter => 'call_back') -> 'total', 'used_their_number', (SELECT contact_phone FROM public.admin_calls WHERE user_id = maker AND purpose = 'first_collab'));
  PERFORM public.first_collab_contacted(maker, boss, 'note', NULL, 'Speaks Tamil at home');
  PERFORM public.first_collab_contacted(maker, boss, 'call', 'connected', 'Will post on Sunday');
  rep := public.admin_first_collab_report(p_search => maker::text) -> 'rows' -> 0;
  r := r || jsonb_build_object('after_answer', jsonb_build_object('needs', rep -> 'needs_us', 'last', rep -> 'contact_result', 'done', rep ->> 'done_at' IS NOT NULL, 'help', rep -> 'help_id', 'back', rep -> 'call_back_on'));
  r := r || jsonb_build_object('history', (SELECT jsonb_agg(h ->> 'kind' ORDER BY h ->> 'kind') FROM jsonb_array_elements(public.admin_first_collab_history(maker) -> 'rows') h WHERE h ->> 'kind' LIKE 'team_%'));

  PERFORM set_config('request.jwt.claims', json_build_object('sub', maker, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', maker::text, true);
  BEGIN PERFORM public.admin_first_collab_report(); why := 'allowed'; EXCEPTION WHEN OTHERS THEN why := SQLSTATE; END;
  r := r || jsonb_build_object('creator_reads_report', why,
    'direct_rpc', has_function_privilege('authenticated', 'public.first_collab_contacted(uuid,uuid,text,text,text,date)', 'EXECUTE') OR has_function_privilege('authenticated', 'public.first_collab_assign(uuid[],uuid,uuid)', 'EXECUTE'),
    'direct_table', has_table_privilege('authenticated', 'public.first_collab_contacts', 'SELECT') OR has_table_privilege('anon', 'public.first_collab_followups', 'SELECT'));
  RAISE EXCEPTION 'PROOF:%', r;
END $p$;`;

const want = {
  help_off_at_first: true, unreachable_needs_us: 1, languages: ['English', 'Tamil'], boss_on_team: true, tamil: 1, hindi: 0,
  assigned: 1, mine: 1, by_person: 1, assign_to_a_creator: 'not_on_team',
  no_answer_keeps_request: 1, call_back_due: 1, used_their_number: '+919876543210',
  after_answer: { needs: false, last: 'connected', done: true, help: null, back: null },
  history: ['team_call', 'team_call', 'team_note'], creator_reads_report: '42501', direct_rpc: false, direct_table: false,
  city: 'Madurai',
};
const sorted = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x));
let got;
try {
  await sql(body);
  throw new Error('the transaction did not abort');
} catch (e) {
  const m = /PROOF:(\{.*?\})(?:\\n|\n)/s.exec(e.message);
  if (!m) throw e;
  got = JSON.parse(m[1].replaceAll('\\"', '"'));
}
let bad = 0;
for (const [k, v] of Object.entries(want)) {
  const ok = sorted(got[k]) === sorted(v);
  if (!ok) bad++;
  console.log(ok ? '  ok ' : ' BAD ', k, ok ? '' : `got ${JSON.stringify(got[k])} want ${JSON.stringify(v)}`);
}
console.log(PROJECT_REF, bad ? `${bad} wrong` : 'all right, nothing saved');
process.exit(bad ? 1 : 0);
