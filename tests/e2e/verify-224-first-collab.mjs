/**
 * The first collab and the daily reminders (migration 224), walked end to end as
 * real accounts. Local only: it switches both features on and makes accounts.
 *
 *   supabase status -o env > /tmp/local.env    (a throwaway local project)
 *   npm run dev on :3210 against it, CLOUDINARY_CLOUD_NAME=local-test, APIFY_TOKEN empty
 *   node tests/e2e/verify-224-first-collab.mjs /tmp/local.env <db container name>
 */
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const env = Object.fromEntries(readFileSync(process.argv[2], 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]));
if (!env.API_URL.includes('127.0.0.1')) throw new Error('local only');
const BASE = 'http://localhost:3210';
const svc = createClient(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const sql = (q) => execFileSync('docker', ['exec', '-i', process.argv[3], 'psql', '-U', 'postgres', '-qAtc', q], { encoding: 'utf8' }).trim();
let pass = 0, bad = 0;
const is = (name, got, want) => { const sorted = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x)); const ok = sorted(got) === sorted(want); ok ? pass++ : bad++; console.log(ok ? '  ok ' : ' BAD ', name, ok ? '' : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); };
async function person(tag, role, extra = '') {
  const email = `${tag}@local.test`;
  const { data, error } = await svc.auth.admin.createUser({ email, password: 'local-Pass-1234', email_confirm: true });
  let id = data?.user?.id;
  if (error) id = sql(`select id from auth.users where email='${email}'`);
  sql(`set session_replication_role=replica; insert into profiles(id,role,email,name,created_at) values('${id}','${role}','${email}','${tag} Rao',now()-interval '3 days') on conflict(id) do update set role=excluded.role, name=excluded.name, created_at=excluded.created_at; ${extra.replaceAll('$ID', id)}`);
  const c = createClient(env.API_URL, env.ANON_KEY, { auth: { persistSession: false } });
  const s = await c.auth.signInWithPassword({ email, password: 'local-Pass-1234' });
  if (s.error) throw s.error;
  const token = s.data.session.access_token;
  const call = async (method, path, body) => { const r = await fetch(BASE + path, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; };
  return { id, call, step: (action, more = {}) => call('POST', '/api/first-collab', { action, ...more }), session: s.data.session };
}
for (const t of ['first_collab_events', 'first_collab_help', 'nudge_log', 'first_collabs', 'first_collab_rewarded', 'subscriptions', 'support_tickets', 'notifications', 'profiles']) sql(`delete from ${t}`);
sql(`update first_collab_settings set mode='off'; update nudge_settings set mode='off', base_url=null, from_hour=0, until_hour=24, usual_hour=0`);
const ig = (h, n) => `insert into influencer_profiles(user_id,username,instagram_handle,instagram_followers) values('$ID','${h}','@${h}',${n}) on conflict(user_id) do update set username=excluded.username, instagram_handle=excluded.instagram_handle; delete from social_account_claims where user_id='$ID'; insert into social_account_claims(user_id,platform,handle,code,status,expires_at,verified_at) values('$ID','instagram','${h}','c-${h}','verified',now(),now()-interval '1 day'); delete from social_snapshots where user_id='$ID'; insert into social_snapshots(user_id,platform,handle,follower_count,fetched_at) values('$ID','instagram','${h}',${n},now());`;
const maya = await person('maya', 'influencer', ig('maya', 14200));
const small = await person('small', 'influencer', ig('small', 900));
const brand = await person('brand', 'business_owner');
const boss = await person('boss', 'admin', `update profiles set is_super_admin=true where id='$ID';`);
const staff = await person('staff', 'admin', `delete from admin_members where user_id='$ID';`);

is('off: nothing for the creator', (await maya.call('GET', '/api/first-collab')).body.enabled, false);
is('a brand gets nothing', (await brand.call('GET', '/api/first-collab')).body.enabled, false);
is('a brand cannot act', (await brand.step('accept')).status, 403);
is('signed out is refused', (await fetch(BASE + '/api/first-collab')).status, 401);
is('timer without its token', (await fetch(BASE + '/api/cron/engage', { method: 'POST' })).status, 404);
is('timer with a wrong token', (await fetch(BASE + '/api/cron/engage', { method: 'POST', headers: { Authorization: `Bearer ${'x'.repeat(64)}` } })).status, 404);
is('creator cannot use the admin route', (await maya.call('PATCH', '/api/admin/first-collab', { collab_mode: 'everyone' })).status, 403);
is('an admin without the section is refused', (await staff.call('POST', '/api/admin/first-collab', { action: 'start', user_id: maya.id })).status, 403);
is('super admin turns it on', (await boss.call('PATCH', '/api/admin/first-collab', { collab_mode: 'everyone', nudge_mode: 'everyone' })).status, 200);
is('asking for the team is off at first', sql('select help_open from first_collab_settings'), 'f');
is('super admin opens it', (await boss.call('PATCH', '/api/admin/first-collab', { help_open: true })).status, 200);
is('timer address saved', sql('select base_url from nudge_settings'), BASE);
const run = async () => (await fetch(BASE + '/api/cron/engage', { method: 'POST', headers: { Authorization: `Bearer ${sql('select token from nudge_settings')}` } })).json();
const r1 = await run();
is('one offer, one reminder (small)', [r1.offers, r1.nudges, r1.failed], [1, 1 , 0]);
const r2 = await run();
is('a second run sends nothing', [r2.offers, r2.nudges], [0, 0]);
is('the offer is in their notifications', sql(`select title||'|'||link from notifications where user_id='${maya.id}' and type='nudge'`), 'Influnet wants to collab with you|/dashboard/first-collab');
let s = (await maya.call('GET', '/api/first-collab')).body;
is('offered with goal 5000', [s.enabled, s.collab.status, s.collab.goal_views, s.locked], [true, 'offered', 5000, null]);
is('small one is told why', (await small.call('GET', '/api/first-collab')).body.locked, { reason: 'followers', followers: 900 });
is('small one cannot accept', (await small.step('accept')).status, 409);
is('unknown question', (await maya.step('ask', { key: 'nope' })).status, 400);
await maya.step('open', { where: 'offered' });
s = (await maya.step('ask', { key: 'what' })).body; is('question saved', s.trail, [{ kind: 'question', detail: 'what' }]);
is('later', (await maya.step('later', { reason: 'busy' })).status, 200);
is('bad phone', (await maya.step('help', { way: 'call', phone: '12' })).status, 400);
s = (await maya.step('help', { way: 'call', phone: '98765 43210', best_time: 'evening', reason: 'busy' })).body; is('call asked', s.help?.way, 'call');
s = (await maya.step('help', { way: 'app', note: 'Is it free?' })).body; is('changed to in-app', s.help?.way, 'app');
is('ticket made', sql(`select t.subject||'|'||m.body from support_tickets t join ticket_messages m on m.ticket_id=t.id where t.user_id='${maya.id}'`), 'My collab with Influnet|Is it free?');
is('plan before yes refused', (await maya.step('plan', { idea: 'day', post_on: '2027-01-02' })).status, 409);
const both = await Promise.all([maya.step('accept'), maya.step('accept')]); is('double tap accepts once', both.map((x) => x.status).sort(), [200, 409]);
is('past day refused', (await maya.step('plan', { idea: 'day', post_on: '2026-12-01' })).status, 400);
const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
is('plan', (await maya.step('plan', { idea: 'day', post_on: today })).body.collab.status, 'planned');
is('bad link', (await maya.step('link', { url: 'https://youtube.com/x' })).status, 400);
s = (await maya.step('link', { url: 'https://www.instagram.com/reel/DAbc123xyz/?igsh=1' })).body; is('counting', [s.collab.status, s.collab.reel_url], ['counting', 'https://www.instagram.com/reel/DAbc123xyz/']);
await new Promise((r) => setTimeout(r, 1500));
is('unread reel leaves checks to the team', (await maya.call('GET', '/api/first-collab')).body.collab.reel_checks?.map((k) => k.ok), [null, null, null, null]);
is('someone else\'s picture refused', (await maya.step('views', { url: 'https://evil.example/x.png', views: 10 })).status, 400);
const pic = 'https://res.cloudinary.com/local-test/image/upload/a.png';
is('views sent', (await maya.step('views', { url: pic, views: 4000 })).body.collab.proof_status, 'pending');
is('reject needs a reason', (await boss.call('POST', '/api/admin/first-collab', { action: 'review', user_id: maya.id, ok: false })).status, 400);
is('reject', (await boss.call('POST', '/api/admin/first-collab', { action: 'review', user_id: maya.id, ok: false, note: 'The number is cut off' })).body.outcome, 'rejected');
await maya.step('views', { url: pic, views: 4000 });
is('under goal keeps counting', (await boss.call('POST', '/api/admin/first-collab', { action: 'review', user_id: maya.id, ok: true })).body.outcome, 'counting');
is('nothing left to review', (await boss.call('POST', '/api/admin/first-collab', { action: 'review', user_id: maya.id, ok: true })).status, 409);
await maya.step('views', { url: pic, views: 6100 });
is('goal reached', (await boss.call('POST', '/api/admin/first-collab', { action: 'review', user_id: maya.id, ok: true, views: 6100 })).body.outcome, 'won');
s = (await maya.call('GET', '/api/first-collab')).body; is('won for a year', [s.collab.status, s.collab.reward_until.slice(0, 4)], ['won', '2027']);
const ent = await maya.call('GET', '/api/billing/entitlements'); console.log('       plan now:', ent.status, JSON.stringify(ent.body)?.slice(0, 110));
is('subscription row', sql(`select tier||status||manual||provider||auto_renewing from subscriptions where user_id='${maya.id}'`), 'proactivetruemanualfalse');
is('started by hand for the small one', (await boss.call('POST', '/api/admin/first-collab', { action: 'start', user_id: small.id })).status, 200);
is('reset refused for a real account', (await boss.call('POST', '/api/admin/first-collab', { action: 'reset', user_id: small.id })).status, 403);
is('same reel cannot be reused', (await (async () => { await small.step('accept'); return small.step('link', { url: 'https://instagram.com/reel/DAbc123xyz' }); })()).status, 409);
const n = await boss.call('POST', '/api/admin/first-collab', { action: 'nudge', user_id: small.id }); is('reminder by hand', [n.status, typeof n.body.outcome], [200, 'string']);
const nid = Number(sql(`select max(id) from nudge_log where user_id='${small.id}'`));
await maya.call('POST', '/api/notifications/opened', { nudgeId: nid }); is('someone else cannot mark it tapped', sql(`select opened_at is null from nudge_log where id=${nid}`), 't');
await small.call('POST', '/api/notifications/opened', { nudgeId: nid }); is('its owner can', sql(`select opened_at is not null from nudge_log where id=${nid}`), 't');
const rep = await boss.call('GET', '/api/admin/insights/first_collab'); is('report funnel', rep.body.data.funnel, { won: 1, opened: 2, posted: 1, offered: 2, planned: 1, accepted: 2 });
is('report asks', [rep.body.data.questions, rep.body.data.reasons, rep.body.data.waiting.help], [[{ key: 'what', n: 1 }], [{ key: 'busy', n: 1 }], 1]);
is('people search', (await boss.call('GET', '/api/admin/insights/first_collab_people?search=@maya')).body.data.rows.map((x) => [x.username, x.has_collab]), [['maya', true]]);
is('history', (await boss.call('GET', `/api/admin/first-collab?user_id=${maya.id}`)).body.rows.length > 12, true);
is('help done', (await boss.call('POST', '/api/admin/first-collab', { action: 'help_done', user_id: maya.id })).status, 200);
is('report is refused to a creator', (await maya.call('GET', '/api/admin/insights/first_collab')).status, 403);
const direct = createClient(env.API_URL, env.ANON_KEY, { global: { headers: { Authorization: `Bearer ${maya.session.access_token}` } } });
is('tables closed to direct reads', (await direct.from('first_collabs').select('*')).error?.code, '42501');
is('grant closed to direct calls', (await direct.rpc('first_collab_grant', { p_user: maya.id, p_months: 12 })).error?.code, '42501');
is('report closed to direct calls', (await direct.rpc('admin_first_collab_report')).error?.code, '42501');
console.log(`\n${pass} ok, ${bad} bad`);
process.exit(bad ? 1 : 0);
