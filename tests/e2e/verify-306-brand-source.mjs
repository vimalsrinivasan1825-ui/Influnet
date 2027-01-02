/**
 * Live proof that a business keeps the creator it came for (migration 306): "Work with
 * me" on a phone, the saved creator, the request, the chat and the project, all from a
 * business that is NOT verified. Also the short signup. Puts everything back.
 *
 *   E2E_BASE_URL=https://dev.influnet.io node --env-file=<dev env> tests/e2e/verify-306-brand-source.mjs
 */
import { Actor } from './lib/actor.mjs';
import { sb } from './lib/db.mjs';
import { CREATORS, personaByKey } from './lib/personas.mjs';

const BASE = process.env.E2E_BASE_URL;
const biz = new Actor(personaByKey('bewakoof'));
const creator = new Actor(CREATORS[2]);
for (const a of [biz, creator]) await a.signIn();
let bad = 0;
const check = (name, ok, got) => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  got ${JSON.stringify(got)?.slice(0, 400)}`}`); };
const one = async (q) => { const { data, error } = await q; if (error) throw error; return data; };
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 350.0';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140 Safari/537.36';
const open = (path, ua) => fetch(BASE + path, { redirect: 'manual', headers: { 'user-agent': ua } });

const was = await one(sb.from('business_profiles').select('approval_status').eq('user_id', biz.userId).single());
await one(sb.from('business_profiles').update({ approval_status: 'pending_review' }).eq('user_id', biz.userId).select('user_id'));
await sb.from('brand_sources').delete().eq('user_id', biz.userId);
const { username } = await one(sb.from('influencer_profiles').select('username').eq('user_id', creator.userId).single());
let request = null, project = null, fresh = null;
try {
  // ── The link ──
  const page = await (await fetch(`${BASE}/${username}`, { headers: { 'user-agent': IPHONE } })).text();
  const href = /href="(\/signup\?next=[^"]+)"/.exec(page)?.[1]?.replaceAll('&amp;', '&');
  check('the creator page offers the request', !!href);
  const phone = await open(href ?? '/', IPHONE);
  const to = phone.headers.get('location') ?? '';
  const landed = to ? to : await phone.text();
  check('a phone goes to the app page, on this creator', landed.includes(`/work-with/${username}`), [phone.status, to]);
  const app = await fetch(`${BASE}/work-with/${username}`, { headers: { 'user-agent': IPHONE } });
  const html = await app.text();
  check('that page opens, with the website still there', app.status === 200 && html.includes('/signup/business?next='), app.status);
  const computer = await open(href ?? '/', MAC);
  check('a computer gets the ordinary signup', computer.status === 200 && !computer.headers.get('location'), computer.status);
  check('nobody by that name is not found', (await open('/work-with/zz_nobody_zz_1', IPHONE)).status === 404);

  // ── What is remembered ──
  check('nothing known at first', (await biz.get('/api/brand-source')).body?.source === null);
  const saved = await biz.post('/api/brand-source', { source: 'creator', via: 'link', creator: username });
  check('the creator is kept', saved.body?.creator?.user_id === creator.userId && saved.body.sent === false, saved.body);
  const byLink = await biz.post('/api/brand-source', { source: 'creator', via: 'asked', creator: `https://influnet.io/${username}` });
  check('a pasted link works', byLink.body?.creator?.user_id === creator.userId, byLink.body);
  const wrong = await biz.post('/api/brand-source', { source: 'creator', creator: '@zz.nobody.zz1' });
  check('a wrong name offers an invite and changes nothing', wrong.body?.invite?.handle === 'zz.nobody.zz1' && (await biz.get('/api/brand-source')).body?.creator?.user_id === creator.userId, wrong.body);
  check('a creator cannot use it', (await creator.get('/api/brand-source')).status === 403);
  check('the table is closed to a signed-in client', !!(await biz.client.from('brand_sources').select('source').limit(1)).error);

  // ── The request, before verification ──
  await sb.from('collab_requests').delete().eq('from_user_id', biz.userId).eq('to_user_id', creator.userId).eq('status', 'pending');
  const title = `306 check ${Date.now().toString(36)}`;
  const sent = await biz.post('/api/collabs', { to_user_id: creator.userId, project_title: title, project_description: 'Two reels for our new range.', budget: 15000 });
  request = (await one(sb.from('collab_requests').select('id').eq('from_user_id', biz.userId).eq('to_user_id', creator.userId).eq('status', 'pending').order('created_at', { ascending: false }).limit(1)))[0]?.id;
  check('an unverified business sends a request', sent.ok && !!request, sent);
  check('Home stops asking once it is sent', (await biz.get('/api/brand-source')).body?.sent === true);
  const yes = await creator.patch("/api/collabs", { id: request, status: 'accepted' });
  check('the creator accepts', yes.ok, yes);
  // By hand: lib/lifecycle.mjs needs a Management API token.
  const conv = (await biz.post('/api/conversations', { other_user_id: creator.userId })).body?.conversation?.id;
  const said = await biz.post(`/api/conversations/${conv}/messages`, { content: 'Hello! Here is what we need.' });
  const answered = await creator.post(`/api/conversations/${conv}/messages`, { content: 'Sounds good.' });
  check('they chat', said.ok && answered.ok, [said, answered]);
  const offer = await biz.post(`/api/conversations/${conv}/deal`, {
    collab_request_id: request, title, budget: 15000, advance_amount: 5000, description: 'Check.',
    due_date: new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10),
  });
  const agreed = await creator.patch(`/api/conversations/${conv}/deal`, { proposal_id: offer.body?.proposal_id, action: 'accept' });
  project = (await one(sb.from('campaign_projects').select('id').eq('owner_user_id', biz.userId).eq('title', title)))[0]?.id ?? null;
  check('the project starts', offer.ok && agreed.ok && !!project, [offer, agreed]);
  const camp = await biz.post('/api/campaigns', { title: '306 campaign', description: 'Should wait for verification.' });
  check('a campaign still waits for verification', camp.status === 403, camp);

  // ── The short signup ──
  const email = `audit.biz.short.${Date.now()}@influnet-audit.test`;
  const made = await sb.auth.admin.createUser({ email, password: biz.persona.password, email_confirm: true });
  if (made.error) throw made.error;
  fresh = made.data.user.id;
  const short = new Actor({ key: 'short', role: 'business_owner', email, password: biz.persona.password });
  await short.signIn();
  const reg = await short.client.rpc('register_profile', { payload: { role: 'business_owner', name: 'Short Test', companyName: 'Short Test', username: `short${Date.now().toString(36)}`, phone: '+919812000999', industry: 'Food & Beverage' } });
  check('name, company, phone and industry are enough', !reg.error, reg.error);
  const home = await short.get('/api/home');
  check('and its Home loads', home.status === 200, home.status);
} finally {
  if (project) await sb.from('campaign_projects').delete().eq('id', project);
  if (request) await sb.from('collab_requests').delete().eq('id', request);
  await sb.from('brand_sources').delete().eq('user_id', biz.userId);
  await sb.from('business_profiles').update({ approval_status: was.approval_status }).eq('user_id', biz.userId);
  if (fresh) await sb.auth.admin.deleteUser(fresh);
}
console.log(bad ? `\n${bad} FAILED` : '\nALL PASSED');
process.exit(bad ? 1 : 0);
