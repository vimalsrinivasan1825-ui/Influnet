/**
 * What a business sends to be checked (migration 301), from both sides, and what
 * nobody else may do with it.
 *
 *   WEB=https://dev.influnet.io node --env-file=apps/web/.env.local tests/e2e/verify-301-business-check.mjs
 *
 * Dev or a local database only. Makes its own logins, all marked as test accounts and
 * on the do-not-mail list, and removes them. The team members it makes do get the
 * in-app notice, like the real team on that server.
 * KEEP=1 leaves everything, to look at it in a browser; CLEAN=1 removes what was left.
 */
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const API = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const WEB = process.env.WEB ?? 'http://localhost:3000';
if (!API?.includes('jaajosocopoicmqcffuu') && !/127\.0\.0\.1|localhost/.test(API ?? '')) throw new Error('Dev only.');
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const svc = createClient(API, process.env.SUPABASE_SERVICE_ROLE_KEY, options);
const must = (r) => { if (r.error) throw new Error(JSON.stringify(r.error)); return r.data; };
const TAG = 'verify301';
const BUCKET = 'business-proofs';
let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed++; console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail).slice(0, 400)}`}`); };

async function cleanUp() {
  const mine = must(await svc.from('profiles').select('id, email').like('email', `${TAG}-%@influnet-audit.test`));
  for (const p of mine) {
    const files = must(await svc.storage.from(BUCKET).list(p.id));
    if (files.length) must(await svc.storage.from(BUCKET).remove(files.map((f) => `${p.id}/${f.name}`)));
    must(await svc.auth.admin.deleteUser(p.id));
  }
  must(await svc.from('email_suppressions').delete().like('email', `${TAG}-%@influnet-audit.test`));
  console.log(`removed ${mine.length} test logins`);
}
if (process.env.CLEAN) { await cleanUp(); process.exit(0); }

const PASSWORD = process.env.PASSWORD ?? `Scratch-${randomUUID()}`;
async function person(name, role) {
  const email = `${TAG}-${name}-${Date.now()}@influnet-audit.test`;
  must(await svc.from('email_suppressions').upsert({ email, reason: 'manual' }, { onConflict: 'email' }));
  const { user } = must(await svc.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true }));
  if (role) {
    must(await svc.from('profiles').upsert({ id: user.id, email, name: `Check ${name}`, role, is_test_user: true }));
    if (role === 'business_owner') must(await svc.from('business_profiles').upsert({ user_id: user.id, company_name: `Check ${name} Foods`, approval_status: 'pending_review' }, { onConflict: 'user_id' }));
    else must(await svc.from('influencer_profiles').upsert({ user_id: user.id }, { onConflict: 'user_id' }));
  }
  return { name, id: user.id, email };
}
async function signIn(p) {
  const sb = createClient(API, ANON, options);
  const { session } = must(await sb.auth.signInWithPassword({ email: p.email, password: PASSWORD }));
  return Object.assign(p, { sb, token: session.access_token });
}
const call = async (p, method, path, body) => {
  const r = await fetch(WEB + path, { method, headers: { ...(p ? { authorization: `Bearer ${p.token}` } : {}), 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = { text: text.slice(0, 200) }; }
  return { status: r.status, ...json };
};
const act = (p, body) => call(p, 'POST', '/api/business-check', body);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n%test\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
async function upload(p, type, bytes) {
  const at = await call(p, 'POST', '/api/business-check/upload', { content_type: type });
  if (at.status !== 200) return at;
  const form = new FormData();
  form.append('cacheControl', '3600');
  form.append('', new Blob([bytes], { type }), 'file');
  const put = await fetch(at.upload_url, { method: 'PUT', body: form });
  return { ...at, put: put.status };
}

const boss = await person('super');
must(await svc.rpc('provision_admin', { p_user_id: boss.id, p_email: boss.email, p_name: 'Check Super', p_is_super_admin: true }));
const member = async (name, level, hidden = []) => {
  const p = await person(name);
  must(await svc.rpc('admin_team_save', { p_actor: boss.id, p_user: p.id, p_email: p.email, p_name: `Check ${name}`, p_tier: 'staff', p_permissions: level ? { approvals: level } : { feedback: 'manage' }, p_hidden: hidden }));
  return p;
};
const manager = await member('manager', 'manage'), viewer = await member('viewer', 'view'), blind = await member('blind', 'manage', ['location']), other = await member('other', null);
const a = await person('asha', 'business_owner'), b = await person('bala', 'business_owner'), creator = await person('creator', 'influencer');
for (const p of [boss, manager, viewer, blind, other, a, b, creator]) await signIn(p);

// ── Sending ──────────────────────────────────────────────────────────────────
let r = await call(a, 'GET', '/api/business-check');
check('a new business starts with nothing', r.status === 200 && r.check.step === 'open' && !r.check.enough && r.check.more === 2, r);
check('a creator and a stranger are refused', (await call(creator, 'GET', '/api/business-check')).status === 403 && (await call(null, 'GET', '/api/business-check')).status === 401);
r = await act(a, { action: 'send' });
check('sending nothing is refused with words', r.status === 409 && /paper/.test(r.error), r);
r = await act(a, { action: 'details', gst_number: '27abcfp1234k1z5' });
check('a GST number is one of two', r.status === 200 && r.check.done.gst && r.check.more === 1, r);
check('a wrong GST number is refused', (await act(a, { action: 'details', gst_number: '123' })).status === 400);
check('an email as website is refused', (await act(a, { action: 'details', website: 'me@shop.in' })).status === 400);
r = await act(a, { action: 'details', instagram_handle: 'https://www.instagram.com/poppyfig/?hl=en' });
check('an Instagram link is read', r.check?.details.instagram_handle === 'poppyfig' && r.check.enough, r);
await act(a, { action: 'details', gst_number: '' });
check('a location outside the world is refused', (await act(a, { action: 'place', latitude: 200, longitude: 1 })).status === 400);
check('a link that is not a map is refused', (await act(a, { action: 'place', map_location: 'https://evil.example/maps' })).status === 400);

// The page the app opens in the phone's browser.
const pin = await call(a, 'POST', '/api/business-check/pin');
const token = pin.path?.split('/').pop();
r = await call(null, 'POST', `/api/business-check/pin/${token}`, { latitude: 13.0827, longitude: 80.2707, accuracy: 12.4 });
check('the pin page saves one place', r.status === 200, r);
check('and only once', (await call(null, 'POST', `/api/business-check/pin/${token}`, { latitude: 1, longitude: 1 })).status === 404);
check('a made-up pin page is nothing', (await call(null, 'POST', `/api/business-check/pin/${'x'.repeat(32)}`, { latitude: 1, longitude: 1 })).status === 404);
r = await call(a, 'GET', '/api/business-check');
check('the place arrived', r.check.place?.latitude === 13.0827, r);

// ── Files ────────────────────────────────────────────────────────────────────
const paper = await upload(a, 'application/pdf', PDF);
check('a paper goes up', paper.put === 200, paper);
check('a paper needs its kind', (await act(a, { action: 'file', kind: 'paper', path: paper.path })).status === 400);
check('another business cannot claim it', (await act(b, { action: 'file', kind: 'paper', paper_type: 'udyam', path: paper.path })).status === 400);
r = await act(a, { action: 'file', kind: 'paper', paper_type: 'udyam', path: paper.path });
check('a paper alone is enough', r.status === 200 && r.check.paper?.type === 'udyam' && r.check.enough, r);
check('the answer holds no path and no link', !JSON.stringify(r).includes(paper.path) && !/token=/.test(JSON.stringify(r)));
const fake = await upload(a, 'image/png', Buffer.from('<script>alert(1)</script>'));
check('a file that is not a picture is refused and removed', (await act(a, { action: 'file', kind: 'photo', path: fake.path })).status === 400
  && !must(await svc.storage.from(BUCKET).list(a.id)).some((f) => fake.path.endsWith(f.name)));
check('a PDF is not a photo', (await act(a, { action: 'file', kind: 'photo', path: (await upload(a, 'application/pdf', PDF)).path })).status === 400);
check('another type is refused', (await upload(a, 'text/html', PNG)).status === 400);
const second = await upload(a, 'image/png', PNG);
await act(a, { action: 'file', kind: 'paper', paper_type: 'gst', path: second.path });
check('a new paper replaces the old file', must(await svc.storage.from(BUCKET).list(a.id)).map((f) => f.name).join() === second.path.split('/')[1]);
const big = await upload(b, 'image/png', Buffer.concat([PNG, Buffer.alloc(11 * 1024 * 1024)]));
check('more than 10 MB is refused by the storage', big.put >= 400, big.put);

// ── Nobody else ──────────────────────────────────────────────────────────────
for (const [who, p] of [['another business', b], ['a creator', creator], ['the business itself, past our server', a], ['a team member, past our server', manager]]) {
  const rows = await Promise.all([p.sb.from('business_proofs').select('*'), p.sb.from('business_checks').select('*'), p.sb.from('business_checks').update({ status: 'sent' }).eq('user_id', a.id), p.sb.from('business_proofs').insert({ user_id: a.id, kind: 'place', map_location: 'x' })]);
  check(`${who} cannot read or write the tables`, rows.every((x) => x.error), rows.map((x) => x.error?.code ?? x.data));
  const [got, list, signed, put, gone] = await Promise.all([p.sb.storage.from(BUCKET).download(second.path), p.sb.storage.from(BUCKET).list(a.id), p.sb.storage.from(BUCKET).createSignedUrl(second.path, 60), p.sb.storage.from(BUCKET).upload(`${a.id}/${randomUUID()}.png`, PNG, { contentType: 'image/png' }), p.sb.storage.from(BUCKET).remove([second.path])]);
  check(`${who} cannot open, list, sign, add or remove the file`, got.error && !list.data?.length && signed.error && put.error && !gone.data?.length, { got: !!got.data, list: list.data, signed: signed.data, put: put.data, gone: gone.data });
}
check('there is no public address', (await fetch(`${API}/storage/v1/object/public/${BUCKET}/${second.path}`)).status >= 400);
const own = (await call(b, 'GET', '/api/business-check')).check;
check('a business sees only its own', own.paper === null && own.details.gst_number === null);
const hers = await a.sb.from('business_profiles').update({ approval_status: 'approved' }).eq('user_id', a.id).select('user_id');
check('a business cannot approve itself', (must(await svc.from('business_profiles').select('approval_status').eq('user_id', a.id).single())).approval_status === 'pending_review', hers);

// ── With the team ────────────────────────────────────────────────────────────
const both = await Promise.all([act(a, { action: 'send' }), act(a, { action: 'send' })]);
check('two taps send once', both.every((x) => x.status === 200 || x.status === 409) && both.some((x) => x.check?.step === 'sent' && x.check.due_at), both);
const notes = async (p) => must(await svc.from('notifications').select('title, body, link').eq('user_id', p.id).order('created_at'));
check('the team is told once', (await notes(manager)).filter((n) => n.title === 'A business sent its details').length === 1, await notes(manager));
check('nothing changes while we look', (await act(a, { action: 'remove', kind: 'paper' })).status === 409 && (await call(a, 'POST', '/api/business-check/upload', { content_type: 'image/png' })).status === 409);

const listFor = async (p) => (await call(p, 'GET', '/api/admin/businesses')).businesses?.find((x) => x.user_id === a.id);
const seen = await listFor(manager);
check('the team sees what was sent, without a link', seen?.check?.step === 'sent' && seen.check.paper?.type === 'gst' && seen.check.place && !('latitude' in seen.check.place) && !JSON.stringify(seen).includes(second.path), seen);
const open = (p, kind = 'paper') => call(p, 'POST', '/api/admin/businesses/proof', { user_id: a.id, kind });
check('view-only, another section, a hidden address, a customer: none can open it', (await Promise.all([viewer, other, blind, a, creator].map((p) => open(p)))).every((x) => x.status === 403 || x.status === 404 || x.status === 401), await Promise.all([viewer, other, blind, a].map((p) => open(p))));
const link = await open(manager);
check('a manager can, for a minute', link.status === 200 && (await fetch(link.url)).status === 200, link);
check('and the place opens in maps', /google\.com\/maps\?q=13\.0827,80\.2707/.test((await open(manager, 'place')).url));
check('it is in the audit log', must(await svc.from('admin_audit_log').select('id').eq('action', 'business_proof_opened').eq('actor_id', manager.id).eq('target_id', a.id)).length === 2);

const fix = (p, body) => call(p, 'POST', '/api/admin/businesses/fix', { user_id: a.id, ...body });
check('view-only cannot ask for a fix', (await fix(viewer, { note: 'Please send it again' })).status === 403);
check('a fix needs words', (await fix(manager, { note: '' })).status === 400);
r = await fix(manager, { note: 'The paper is too dark to read.', kinds: ['paper'] });
const now = (await call(a, 'GET', '/api/business-check')).check;
check('one thing to fix reaches them', r.status === 200 && now.step === 'fix' && now.fix_note.includes('too dark') && (await notes(a)).some((n) => n.title === 'One thing to fix' && n.link === '/dashboard/business-check'), now);
r = await act(a, { action: 'send' });
check('the same paper cannot be sent again', r.status === 409 && /Registration paper/.test(r.error), r);
await act(a, { action: 'file', kind: 'paper', paper_type: 'gst', path: (await upload(a, 'image/png', PNG)).path });
const again = await act(a, { action: 'send' });
check('a new one can', again.check?.step === 'sent', again);
const decide = (p, body) => call(p, 'PATCH', '/api/admin/businesses', { user_id: a.id, ...body });
const old = again.check.sent_at;
await act(a, { action: 'take_back' });
check('take back leaves the list', (await listFor(manager)).check.step === 'open');
await act(a, { action: 'send' });
check('a decision about an older version is refused', (await decide(manager, { approval_status: 'approved', sent_at: old })).status === 409);
check('view-only cannot decide', (await decide(viewer, { approval_status: 'approved' })).status === 403);
r = await decide(manager, { approval_status: 'rejected', reason: 'The name does not match.' });
check('rejected, and told why', r.status === 200 && (await call(a, 'GET', '/api/business-check')).check.step === 'rejected' && (await notes(a)).some((n) => n.body === 'The name does not match.'), r);
await act(a, { action: 'send' });
check('a rejected business may send again, and stays rejected until we decide', (await call(a, 'GET', '/api/business-check')).check.step === 'sent' && must(await svc.from('business_profiles').select('approval_status').eq('user_id', a.id).single()).approval_status === 'rejected');
r = await decide(manager, { approval_status: 'approved', sent_at: (await listFor(manager)).check.sent_at });
const badge = must(await svc.from('profiles').select('verified_badge, verification_status').eq('id', a.id).single());
check('approved: verified, with the tick, and told', r.status === 200 && (await call(a, 'GET', '/api/business-check')).check.step === 'verified' && badge.verified_badge && (await notes(a)).some((n) => n.title === 'Your business is verified'), badge);
check('nothing more to send', (await act(a, { action: 'send' })).status === 409);

// ── Asking ───────────────────────────────────────────────────────────────────
const ask = (p, body) => call(p, 'POST', '/api/admin/businesses/ask', body);
r = await ask(manager, { user_ids: [a.id, b.id], dry: true });
check('test accounts are left out', r.results?.every((x) => x.left_out === 'Test account'), r);
check('view-only cannot ask', (await ask(viewer, { user_ids: [b.id], test: true })).status === 403);
r = await ask(manager, { user_ids: [b.id], test: true });
const asked = (await notes(b)).at(-1);
check('a test account gets it', r.results?.[0]?.mailed && !r.results[0].left_out && asked?.link === '/dashboard/business-check' && /1 or 2 business days/.test(asked.body), { r, asked });
r = await ask(manager, { user_ids: [a.id], test: true });
check('not one who is approved', r.results?.[0]?.left_out === 'Already approved', r);

// ── Leaving ──────────────────────────────────────────────────────────────────
r = await call(a, 'DELETE', '/api/profile', { confirm: 'DELETE', reason_code: 'other' });
check('deleting the account removes its files and rows', r.status === 200 && !must(await svc.storage.from(BUCKET).list(a.id)).length && !must(await svc.from('business_proofs').select('id').eq('user_id', a.id)).length, r);

if (process.env.KEEP) console.log(JSON.stringify({ manager: manager.email, business: b.email, creator: creator.email }));
else await cleanUp();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
