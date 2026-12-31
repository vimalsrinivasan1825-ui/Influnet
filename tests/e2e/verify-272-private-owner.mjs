/**
 * Nobody but the console owner may find the owner's login or the technical pages
 * (migration 272). Signs in as a super admin, an admin and a staff member made for
 * this run, asks for everything, and looks for the owner's id, email and name.
 *
 *   WEB=https://dev.influnet.io node --env-file=apps/web/.env.local tests/e2e/verify-272-private-owner.mjs
 *
 * Dev only. It reads, and removes the three logins it made. Nothing is sent.
 * KEEP=<file> leaves the logins and writes them to that file, to look in a browser;
 * run again with CLEAN=1 to remove what was left.
 */
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const API = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const WEB = process.env.WEB ?? 'http://localhost:3000';
if (!API?.includes('jaajosocopoicmqcffuu') && !/127\.0\.0\.1|localhost/.test(API ?? '')) throw new Error('Dev only.');
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const svc = createClient(API, process.env.SUPABASE_SERVICE_ROLE_KEY, options);
const must = (r) => { if (r.error) throw new Error(JSON.stringify(r.error)); return r.data; };
const TAG = 'verify272';
let failed = 0;
const check = (name, ok, detail) => {
  if (!ok) failed++;
  if (!ok || !name.startsWith('  ')) console.log(`${ok ? 'pass' : 'FAIL'}  ${name.trim()}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail).slice(0, 500)}`}`);
};

async function cleanUp() {
  const mine = must(await svc.from('profiles').select('id').like('email', `${TAG}-%@influnet-audit.test`));
  for (const p of mine) must(await svc.auth.admin.deleteUser(p.id));
  console.log(`removed ${mine.length} test logins`);
}
if (process.env.CLEAN) { await cleanUp(); process.exit(0); }

const owner = must(await svc.rpc('console_owner_identity'))[0];
if (!owner) throw new Error('No console owner is set, so there is nothing to hide. Run scripts/create-admin.mjs --owner first.');
const { name: ownerName } = must(await svc.from('profiles').select('name').eq('id', owner.id).single());
const marks = [owner.id, owner.email, ownerName, 'console_owner', 'moreNav'].filter((m) => m && m.length > 3).map((m) => m.toLowerCase());
const traces = (text) => marks.filter((m) => (text ?? '').toLowerCase().includes(m));

// ── Three members ────────────────────────────────────────────────────────────
const sections = [...readFileSync(new URL('../../apps/web/src/lib/admin-access.ts', import.meta.url), 'utf8').matchAll(/\{ key: '([a-z_]+)', label: '[^']+', group:/g)].map((m) => m[1]);
const PASSWORD = `Scratch-${randomUUID()}`;
async function person(tier) {
  const email = `${TAG}-${tier}-${Date.now()}@influnet-audit.test`;
  const { user } = must(await svc.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true }));
  return { tier, id: user.id, email };
}
async function signIn(p) {
  const sb = createClient(API, ANON, options);
  const { session } = must(await sb.auth.signInWithPassword({ email: p.email, password: PASSWORD }));
  return Object.assign(p, { sb, token: session.access_token, session });
}
const boss = await person('super');
must(await svc.rpc('provision_admin', { p_user_id: boss.id, p_email: boss.email, p_name: 'Check Super', p_is_super_admin: true }));
const save = async (p, permissions) => must(await svc.rpc('admin_team_save', { p_actor: boss.id, p_user: p.id, p_email: p.email, p_name: `Check ${p.tier}`, p_tier: p.tier, p_permissions: permissions, p_hidden: [] }));
const admin = await person('admin');
await save(admin, Object.fromEntries(sections.map((k) => [k, 'manage'])));
const staff = await person('staff');
await save(staff, Object.fromEntries(sections.filter((k) => k !== 'team').map((k) => [k, 'view'])));
const people = [boss, admin, staff];
for (const p of people) await signIn(p);

// ── The API ──────────────────────────────────────────────────────────────────
const call = async (p, method, path) => {
  const r = await fetch(WEB + path, { method, headers: { authorization: `Bearer ${p.token}`, 'content-type': 'application/json' }, body: ['GET', 'HEAD', 'OPTIONS'].includes(method) ? undefined : '{}' });
  const text = await r.text();
  // What tells one answer from another, without what changes every time.
  return { status: r.status, text, look: JSON.stringify([r.status, text, r.headers.get('allow'), r.headers.get('content-type'), r.headers.get('cache-control')]) };
};
const API_DIR = new URL('../../apps/web/src/app/api/admin/', import.meta.url).pathname;
const routes = readdirSync(API_DIR, { recursive: true }).filter((f) => f.endsWith('route.ts') && !f.startsWith('[')).map((f) => f.replace(/\/?route\.ts$/, ''));
const owned = routes.filter((r) => readFileSync(`${API_DIR}/${r}/route.ts`, 'utf8').includes('adminNoRoute as'));
const insights = [...readFileSync(new URL('../../apps/web/src/lib/admin-insights.ts', import.meta.url), 'utf8').matchAll(/^ {2}'?([a-z][a-z_-]+)'?: \{$/gm)].map((m) => m[1]);
check(`found the routes (${routes.length}, ${owned.length} of them the owner's) and ${insights.length} reports`, owned.length === 15 && insights.length > 20 && sections.length > 20, { owned, insights: insights.length, sections: sections.length });

for (const p of [...people, { tier: 'signed out', token: 'none' }]) {
  let same = 0;
  for (const m of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    const none = await call(p, m, '/api/admin/zzz');
    for (const r of [...owned.map((x) => x.replace('[id]', randomUUID())), ...(p.id ? [`users/${owner.id}`, `users/${owner.id.toUpperCase()}/account`, `users/${owner.id}/journey`, `audit?actorId=${owner.id}`] : [])]) {
      // A path that does exist keeps its own answers to a method it has not got.
      if (r.includes(owner.id) || r.includes(owner.id.toUpperCase())) { if (m !== 'GET') continue; }
      const got = await call(p, m, `/api/admin/${r}`);
      if (got.look === none.look) same++;
      else check(`  ${p.tier}: ${m} ${r} differs from an address that does not exist`, false, { none: none.look, got: got.look });
    }
  }
  check(`${p.tier}: the owner's addresses answer like one that does not exist (${same} tries)`, same > 60);
}

for (const p of people) {
  const asked = [
    ...routes.filter((r) => !owned.includes(r) && !r.includes('[')),
    ...insights.map((i) => `insights/${i}`), 'insights/customers?format=csv',
    `broadcasts/people?q=${encodeURIComponent(ownerName ?? owner.email)}`, `broadcasts/people?q=${encodeURIComponent(owner.email)}`,
    'audit?limit=500', 'audit?action=mcp', 'audit?action=console_owner', `users/${boss.id}`,
  ];
  let ok = 0;
  const broken = [];
  for (const r of asked) {
    const got = await call(p, 'GET', `/api/admin/${r}`);
    if (got.status === 200) ok++;
    else if (got.status >= 500) broken.push([r, got.status, got.text.slice(0, 120)]);
    const hit = traces(got.text);
    // A search box may repeat the question.
    check(`  ${p.tier}: ${r}`, !hit.length, hit);
  }
  check(`${p.tier}: no trace of the owner in ${asked.length} answers (${ok} were allowed)`, ok > 25, ok);
  check(`${p.tier}: no answer broke`, !broken.length, broken);

  // Straight to the database with the same sign-in.
  const reads = {
    profiles: 'id, name, email, role', admin_audit_log: '*', admin_members: '*', support_tickets: 'id, user_id, subject',
    first_collab_contacts: '*', admin_calls: '*', admin_issues: '*', broadcasts: '*',
  };
  for (const [table, cols] of Object.entries(reads)) {
    const { data } = await p.sb.from(table).select(cols).limit(1000);
    check(`  ${p.tier}: table ${table}`, !traces(JSON.stringify(data)).length, traces(JSON.stringify(data)));
  }
  for (const [fn, args] of [
    ['console_owner_identity', {}], ['is_console_owner', { p_user: owner.id }], ['admin_console_sessions', {}], ['admin_control_room', {}],
  ]) {
    const { data, error } = await p.sb.rpc(fn, args);
    check(`  ${p.tier}: ${fn}() says nothing`, !!error || !data || !traces(JSON.stringify(data)).length, data);
  }
  // The owner's id must answer like nobody's.
  const nobody = randomUUID();
  for (const fn of ['admin_get_user_signins', 'admin_get_user_journey', 'admin_get_user_activity', 'admin_user_stats']) {
    const [a, b] = await Promise.all([owner.id, nobody].map(async (id) => JSON.stringify(await p.sb.rpc(fn, { p_user_id: id })).replaceAll(id, 'ID')));
    check(`  ${p.tier}: ${fn}(owner) answers like nobody's id`, a === b, a);
  }
  check(`${p.tier}: nothing in the database either`, true);
}

// ── The pages ────────────────────────────────────────────────────────────────
const cookieFor = (session) => {
  const value = `base64-${Buffer.from(JSON.stringify(session)).toString('base64url')}`;
  const key = `sb-${new URL(API).hostname.split('.')[0]}-auth-token`;
  const parts = value.match(/.{1,3180}/g);
  return parts.length === 1 ? `${key}=${value}` : parts.map((v, i) => `${key}.${i}=${v}`).join('; ');
};
const PAGES = ['health', 'vendors', 'observability', 'rate-limits', 'emails', 'issues', 'errors', 'claude', 'claude/connect', 'control'];
for (const p of people) {
  const page = async (path) => {
    const r = await fetch(`${WEB}/dashboard/admin/${path}`, { headers: { cookie: cookieFor(p.session) }, redirect: 'manual' });
    const html = await r.text();
    return { status: r.status, html, headers: JSON.stringify([...r.headers].filter(([k]) => !/date|request-id|cookie|etag|content-length|policy/.test(k)).map(([k, v]) => [k, v.replaceAll(path, 'PATH')])), look: html.replaceAll(path, 'PATH').replace(/nonce="[^"]*"|"nonce":"[^"]*"|\b[A-Za-z0-9+/_-]{16,}={0,2}\b|\d+/g, '') };
  };
  const none = await page('zzz');
  check(`${p.tier}: a page that does not exist is a 404`, none.status === 404, none.status);
  for (const path of PAGES) {
    const got = await page(path);
    check(`  ${p.tier}: page ${path} is a 404`, got.status === 404, got.status);
    check(`  ${p.tier}: page ${path} has the same headers`, got.headers === none.headers, { none: none.headers, got: got.headers });
    const close = Math.abs(got.look.length - none.look.length);
    check(`  ${p.tier}: page ${path} looks the same`, close < 40 && !traces(got.html).length, { close, traces: traces(got.html) });
  }
  check(`${p.tier}: the owner's ${PAGES.length} pages were asked for`, true);
}

if (process.env.KEEP) writeFileSync(process.env.KEEP, JSON.stringify({ password: PASSWORD, people: people.map(({ tier, id, email }) => ({ tier, id, email })) }), { mode: 0o600 });
else await cleanUp();
console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
process.exit(failed ? 1 : 0);
