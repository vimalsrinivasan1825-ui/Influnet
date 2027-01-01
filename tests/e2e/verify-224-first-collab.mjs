/**
 * The first collab and the daily reminders (migrations 224 and 300), walked end to end
 * as real accounts. Local only: it switches both features on and makes accounts.
 *
 *   supabase status -o env > /tmp/local.env    (a throwaway local project)
 *   npm run dev on :3210 against it, with CLOUDINARY_CLOUD_NAME=local-test, APIFY_TOKEN empty,
 *     NOTIFY_EMAILS_ENABLED=false, FAKE_INSTAGRAM=/tmp/reels.json and
 *     NODE_OPTIONS=--import=<repo>/tests/e2e/lib/fake-instagram.mjs
 *   node tests/e2e/verify-224-first-collab.mjs /tmp/local.env <db container name> /tmp/reels.json
 * Restart the web server before a second run: the limit of reel checks per hour is in its memory.
 */
import { createClient } from '@supabase/supabase-js';
import { readFileSync, writeFileSync } from 'node:fs';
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
for (const t of ['first_collab_events', 'first_collab_contacts', 'first_collab_followups', 'pro_orders', 'first_collab_help', 'nudge_log', 'first_collabs', 'first_collab_rewarded', 'subscriptions', 'support_tickets', 'notifications', 'profiles']) sql(`delete from ${t}`);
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
is('timer address saved', sql('select base_url from nudge_settings'), BASE);
const run = async () => (await fetch(BASE + '/api/cron/engage', { method: 'POST', headers: { Authorization: `Bearer ${sql('select token from nudge_settings')}` } })).json();
// The stand-in for Instagram: a post's number holds its time, as the real one does.
const postId = (ms) => `${(BigInt(ms - 1314220021721) << 23n) + 7n}_1`;
const reel = (owner, title, ms = Date.now()) => ({ author_name: owner, title, media_id: postId(ms) });
let shop = { known: reel('egg', 'x') };
const put = (more) => { shop = { ...shop, ...more }; writeFileSync(process.argv[4], JSON.stringify(shop)); };
put({});
const r1 = await run();
// Who gets a reminder today is the reminder system's own business (reminder-pick tests).
is('one offer', [r1.offers, r1.failed], [1, 0]);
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
is('old apps are sent to Support', (await maya.step('help', { way: 'call', phone: '98765 43210' })).status, 409);
sql(`insert into first_collab_help (user_id, way, note) values ('${maya.id}', 'call', 'asked before the change')`);
is('the timer answers the old request', (await run()).answered, 1);
is('in Support, as an automatic message', sql(`select t.subject||'|'||t.auto_state||'|'||t.status||'|'||t.awaiting_admin||'|'||(m.body like 'Hi maya, you asked our team%not by phone%') from support_tickets t join ticket_messages m on m.ticket_id=t.id where t.user_id='${maya.id}'`), 'Your collab with Influnet|answered|resolved|false|true');
is('once', [(await run()).answered, sql(`select count(*) from ticket_messages`)], [0, '1']);
s = (await maya.call('GET', '/api/first-collab')).body; is('the request is closed', [s.help, s.terms.help_open], [null, false]);
is('plan before yes refused', (await maya.step('plan', { idea: 'day', post_on: '2027-01-02' })).status, 409);
const both = await Promise.all([maya.step('accept'), maya.step('accept')]); is('double tap accepts once', both.map((x) => x.status).sort(), [200, 409]);
is('past day refused', (await maya.step('plan', { idea: 'day', post_on: '2026-12-01' })).status, 400);
const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
is('plan', (await maya.step('plan', { idea: 'day', post_on: today })).body.collab.status, 'planned');
is('bad link', (await maya.step('link', { url: 'https://youtube.com/x' })).status, 400);
const settle = () => new Promise((r) => setTimeout(r, 2500));
const state = async (who) => (await who.call('GET', '/api/first-collab')).body.collab;
const due = (who) => sql(`update first_collabs set reel_check_at=now() where user_id='${who.id}'`);
const look = async (who) => { due(who); const r = await run(); return [r.reels_up, r.reels_gone, r.reels_unsure]; };
const heard = (who) => sql(`select title from nudge_log where user_id='${who.id}' order by id desc limit 1`);
const pro = (who) => { const d = sql(`select round(extract(epoch from current_period_end-now())/86400) from subscriptions where user_id='${who.id}'`); return d === '' ? null : Number(d); };

// Instagram does not answer: nothing is decided.
s = (await maya.step('link', { url: 'https://www.instagram.com/reel/DAbc123xyz/?igsh=1' })).body; is('link in', [s.collab.status, s.collab.reel_url], ['counting', 'https://www.instagram.com/reel/DAbc123xyz/']);
await settle();
is('no answer from Instagram decides nothing', [(await state(maya)).reel_checks, (await state(maya)).status, pro(maya)], [null, 'counting', null]);
// Read, with a tag missing.
put({ DAbc123xyz: reel('Maya', 'my page on @influnet') });
is('the timer reads it', await look(maya), [1, 0, 0]);
is('and says what to fix', [heard(maya), (await state(maya)).reel_checks.map((k) => k.ok)], ['One more thing to fix', [true, true, true, false]]);
await look(maya); is('only once', sql(`select count(*) from nudge_log where user_id='${maya.id}' and reason='reel_fix'`), '1');
put({ DAbc123xyz: reel('someone', '#ad @influnet') }); await maya.step('check'); is('another account gets nothing', [(await state(maya)).status, pro(maya)], ['counting', null]);
put({ DAbc123xyz: reel('maya', '#ad @influnet', Date.now() - 9 * 86400e3) }); await maya.step('check'); is('an old reel gets nothing', [(await state(maya)).status, pro(maya)], ['counting', null]);
put({ DAbc123xyz: reel('maya', '#ad my page on @influnet') });
s = (await maya.step('check')).body; is('fixed: Pro at once, nobody needed', [s.collab.status, s.collab.reel_state, pro(maya)], ['won', 'up', 365]);
is('they hear it', heard(maya), 'Pro is yours');
const ent = await maya.call('GET', '/api/billing/entitlements'); console.log('       plan now:', ent.status, JSON.stringify(ent.body)?.slice(0, 110));
is('subscription row', sql(`select tier||status||manual||provider||auto_renewing from subscriptions where user_id='${maya.id}'`), 'proactivetruemanualfalse');

// The view goal: a challenge, saved without anyone looking.
is('someone else\'s picture refused', (await maya.step('views', { url: 'https://evil.example/x.png', views: 10 })).status, 400);
const pic = 'https://res.cloudinary.com/local-test/image/upload/a.png';
s = (await maya.step('views', { url: pic, views: 4000 })).body; is('views saved as sent', [s.collab.views, s.collab.proof_status, s.collab.goal_reached_at], [4000, 'approved', null]);
s = (await maya.step('views', { url: pic, views: 6100 })).body; is('goal reached changes nothing about Pro', [s.collab.views, !!s.collab.goal_reached_at, pro(maya)], [6100, true, 365]);

// The reel is gone.
put({ known: 'gone', DAbc123xyz: 'gone' }); is('everything gone at Instagram is not believed', [await look(maya), (await state(maya)).reel_state], [[0, 0, 1], 'up']);
put({ known: reel('egg', 'x') });
is('gone once: nobody is told yet', [await look(maya), (await state(maya)).reel_state, heard(maya)], [[0, 1, 0], 'up', 'Pro is yours']);
await look(maya); s = await state(maya); is('gone twice: told, with two days', [s.reel_state, heard(maya), Math.round((Date.parse(s.reel_due_at) - Date.now()) / 86400e3), pro(maya)], ['missing', 'Your Influnet reel is missing', 2, 365]);
await look(maya); await look(maya); is('Pro stays within the two days', [(await state(maya)).status, pro(maya)], ['won', 365]);
delete shop.DAbc123xyz; put({}); sql(`update first_collabs set reel_due_at=now()-interval '1 minute' where user_id='${maya.id}'`);
is('no answer never ends it, however late', [await look(maya), (await state(maya)).status], [[0, 0, 1], 'won']);
put({ DAbc123xyz: reel('maya', '#ad my page on @influnet') }); s = (await maya.step('check')).body; is('back in time: all as before', [s.collab.status, s.collab.reel_state, s.collab.reel_due_at, heard(maya), pro(maya)], ['won', 'up', null, 'Your reel is back', 365]);
put({ DAbc123xyz: 'gone' }); await look(maya); await look(maya); sql(`update first_collabs set reel_due_at=now()-interval '1 minute' where user_id='${maya.id}'`); await look(maya);
s = await state(maya); is('not back: Pro is taken back', [s.status, s.reel_state, s.reward_until, heard(maya), pro(maya)], ['missed', 'ended', null, 'Your free Pro has ended', 0]);
is('they are Free again', sql(`select current_tier('${maya.id}')`), 'free');
put({ DAbc123xyz: reel('maya', '#ad my page on @influnet') }); await look(maya); is('the reel returns, and so does Pro', [(await state(maya)).status, heard(maya), pro(maya)], ['won', 'Your reel is back', 365]);
// Gone, and another reel in its place. Two new years are never given.
put({ DAbc123xyz: 'gone' }); await look(maya); await look(maya);
put({ DNew456abc: reel('maya', '#ad @influnet again') }); s = (await maya.step('link', { url: 'https://www.instagram.com/reel/DNew456abc/', replace: true })).body; await settle();
is('a new reel in time keeps Pro as it was', [(await state(maya)).status, pro(maya)], ['won', 365]);
sql(`update first_collabs set reward_from=now()-interval '100 days', reward_until=now()+interval '265 days' where user_id='${maya.id}'; update subscriptions set current_period_end=now()+interval '265 days' where user_id='${maya.id}'`);
put({ DNew456abc: 'gone' }); await look(maya); await look(maya); sql(`update first_collabs set reel_due_at=now()-interval '1 minute' where user_id='${maya.id}'`); await look(maya);
is('taken back after 100 days', [(await state(maya)).status, pro(maya)], ['missed', 0]);
await maya.step('retry'); await maya.step('plan', { idea: 'day', post_on: today }); put({ DThird789x: reel('maya', '#ad @influnet third') }); await maya.step('link', { url: 'https://www.instagram.com/reel/DThird789x/' }); await settle();
is('the second try gives what was left, not a new year', [(await state(maya)).status, pro(maya)], ['won', 265]);
// Days they paid for are never touched.
sql(`insert into pro_orders(razorpay_order_id,user_id,amount_paise,status,paid_at,period_days) values('o1','${maya.id}',99900,'paid',now(),30)`);
put({ DThird789x: 'gone' }); await look(maya); await look(maya); sql(`update first_collabs set reel_due_at=now()-interval '1 minute' where user_id='${maya.id}'`); await look(maya);
is('paid days stay', [(await state(maya)).status, pro(maya)], ['missed', 30]);
put({ DThird789x: reel('maya', '#ad @influnet third') }); await look(maya); is('and the free ones come back after them', pro(maya), 265);

is('started by hand for the small one', (await boss.call('POST', '/api/admin/first-collab', { action: 'start', user_id: small.id })).status, 200);
is('reset refused for a real account', (await boss.call('POST', '/api/admin/first-collab', { action: 'reset', user_id: small.id })).status, 403);
is('same reel cannot be reused', (await (async () => { await small.step('accept'); return small.step('link', { url: 'https://instagram.com/reel/DThird789x' }); })()).status, 409);
// Somebody whose own plan renews by itself: a person adds the time, and nothing is ever cut.
sql(`insert into subscriptions(user_id,tier,status,manual,provider,auto_renewing,starts_at,current_period_end) values('${small.id}','pro','active',false,'razorpay',true,now(),now()+interval '20 days') on conflict(user_id) do update set tier='pro', status='active', manual=false, provider='razorpay', auto_renewing=true, current_period_end=excluded.current_period_end`);
put({ DSmall1234: reel('small', '#ad @influnet') }); await small.step('link', { url: 'https://instagram.com/reel/DSmall1234' }); await settle();
is('a plan that renews is left to a person', [(await state(small)).status, (await state(small)).reward_manual, pro(small)], ['won', true, 20]);
put({ DSmall1234: 'gone' }); await look(small); await look(small); sql(`update first_collabs set reel_due_at=now()-interval '1 minute' where user_id='${small.id}'`); await look(small);
is('and never cut', [(await state(small)).status, pro(small)], ['missed', 20]);
// The team writes to them, in the app.
const msg = (body) => boss.call('POST', '/api/admin/first-collab', { action: 'message', ...body });
is('a creator cannot write as the team', (await maya.call('POST', '/api/admin/first-collab', { action: 'message', user_ids: [small.id] })).status, 403);
is('own words to several are refused', (await msg({ user_ids: [maya.id, small.id], body: 'Hello you' })).status, 400);
sql(`insert into first_collab_help (user_id, way) values ('${small.id}', 'call')`);
is('message in own words', (await msg({ user_ids: [small.id], body: 'Happy to help. What is not clear?' })).body, { ok: true, outcome: null, sent: 1, failed: [] });
const chatNow = (await small.call('GET', '/api/support/chat')).body;
is('it is in their Support chat', (chatNow.messages ?? []).map((m) => [m.from_admin, m.body]).at(-1), [true, 'Happy to help. What is not clear?']);
is('which closes their request', sql(`select status from first_collab_help where user_id='${small.id}'`), 'done');
is('and is in the contact log', sql(`select channel||result from first_collab_contacts where user_id='${small.id}'`), 'appsent');
is('the letter for their step, to several', (await msg({ user_ids: [maya.id, small.id] })).body, { ok: true, outcome: null, sent: 1, failed: [{ user_id: maya.id, why: 'there is nothing to ask of them right now' }] });
sql(`insert into support_tickets(user_id,subject,category) values('${maya.id}','x','other')`); sql(`insert into ticket_messages(ticket_id,author_id,from_admin,body) select id,user_id,false,'My own question' from support_tickets where subject='x'`);
sql(`insert into first_collab_help (user_id, way) values ('${maya.id}', 'call')`); await run();
is('an automatic message never hides a question', sql(`select awaiting_admin||'|'||(select count(*) from ticket_messages m where m.ticket_id=t.id) from support_tickets t where subject='x'`), 'true|1');
is('rules: months and days', [(await boss.call('PATCH', '/api/admin/first-collab', { reward_months: 6, grace_days: 3 })).status, sql('select reward_months||grace_days::text from first_collab_settings'), (await boss.call('PATCH', '/api/admin/first-collab', { grace_days: 0 })).status], [200, '63', 400]);
sql('update first_collab_settings set reward_months=12, grace_days=2');
const n = await boss.call('POST', '/api/admin/first-collab', { action: 'nudge', user_id: small.id }); is('reminder by hand', [n.status, typeof n.body.outcome], [200, 'string']);
const nid = Number(sql(`select max(id) from nudge_log where user_id='${small.id}'`));
await maya.call('POST', '/api/notifications/opened', { nudgeId: nid }); is('someone else cannot mark it tapped', sql(`select opened_at is null from nudge_log where id=${nid}`), 't');
await small.call('POST', '/api/notifications/opened', { nudgeId: nid }); is('its owner can', sql(`select opened_at is not null from nudge_log where id=${nid}`), 't');
const rep = await boss.call('GET', '/api/admin/insights/first_collab'); is('report funnel', rep.body.data.funnel, { won: 1, goal: 0, opened: 2, posted: 2, offered: 2, planned: 1, accepted: 2 });
is('report counts', [rep.body.data.waiting.reel_up, rep.body.data.waiting.reel_ended, rep.body.data.waiting.reel_missing, rep.body.data.waiting.reward, rep.body.data.waiting.needs], [1, 1, 0, 0, 0]);
is('report filters', await Promise.all(['needs', 'reel_ended', 'reward', 'won'].map(async (f) => (await boss.call('GET', `/api/admin/insights/first_collab?filter=${f}`)).body.data.rows.length)), [0, 1, 0, 1]);
is('people search', (await boss.call('GET', '/api/admin/insights/first_collab_people?search=@maya')).body.data.rows.map((x) => [x.username, x.has_collab]), [['maya', true]]);
is('history', (await boss.call('GET', `/api/admin/first-collab?user_id=${maya.id}`)).body.rows.length > 12, true);
sql(`insert into first_collab_help (user_id, way) values ('${maya.id}', 'app')`);
is('help done', (await boss.call('POST', '/api/admin/first-collab', { action: 'help_done', user_id: maya.id })).status, 200);
is('report is refused to a creator', (await maya.call('GET', '/api/admin/insights/first_collab')).status, 403);
const direct = createClient(env.API_URL, env.ANON_KEY, { global: { headers: { Authorization: `Bearer ${maya.session.access_token}` } } });
is('tables closed to direct reads', (await direct.from('first_collabs').select('*')).error?.code, '42501');
is('grant closed to direct calls', (await direct.rpc('first_collab_grant', { p_user: maya.id, p_months: 12 })).error?.code, '42501');
for (const [f, a] of [['first_collab_reel_seen', { p_user: maya.id, p_code: 'DThird789x', p_found: true }], ['first_collab_give', { p_id: 1, p_time: '1 year' }], ['first_collab_end', { p_id: 1 }], ['first_collab_claim_reels', {}], ['first_collab_claim_help', {}]]) is(`${f} closed to direct calls`, (await direct.rpc(f, a)).error?.code, '42501');
is('report closed to direct calls', (await direct.rpc('admin_first_collab_report')).error?.code, '42501');
console.log(`\n${pass} ok, ${bad} bad`);
process.exit(bad ? 1 : 0);
