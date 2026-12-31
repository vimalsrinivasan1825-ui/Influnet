/**
 * The owner's login opens on one Mac only (migration 275), in a real browser with
 * Chrome's own pretend fingerprint reader.
 *
 *   WEB=http://localhost:3000 OUT=<dir> node --env-file=apps/web/.env.local tests/e2e/verify-275-one-mac.mjs
 *
 * Dev only. For about a minute a login made for this run is the console owner; the real
 * one is put back at the end, whatever happens. Refuses to start while the real owner has
 * Claude connected, because changing the owner ends that connection.
 * CHANNEL=chrome uses the installed Chrome.
 */
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
import { totp } from './lib/totp.mjs';

const API = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const { WEB = 'http://localhost:3000', OUT } = process.env;
if (!API?.includes('jaajosocopoicmqcffuu') && !/127\.0\.0\.1|localhost/.test(API ?? '')) throw new Error('Dev only.');
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const svc = createClient(API, process.env.SUPABASE_SERVICE_ROLE_KEY, options);
const must = (r) => { if (r.error) throw new Error(JSON.stringify(r.error)); return r.data; };
let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed++; console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok ? '' : `  ${JSON.stringify(detail)?.slice(0, 400)}`}`); };

const real = must(await svc.rpc('console_owner_identity'))[0];
const live = must(await svc.from('mcp_connections').select('id').is('ended_at', null));
if (live.length) throw new Error('Claude is connected on this database. Disconnect it first.');

const email = `verify275-${Date.now()}@influnet-audit.test`;
const password = `Scratch-${randomUUID()}`;
const { user } = must(await svc.auth.admin.createUser({ email, password, email_confirm: true }));
let browser;
try {
  must(await svc.rpc('provision_admin', { p_user_id: user.id, p_email: email, p_name: 'Check Owner', p_is_super_admin: true }));
  must(await svc.rpc('set_console_owner', { p_user: user.id }));
  await new Promise((r) => setTimeout(r, 16_000)); // the server remembers the last owner for 15 seconds

  let secret;
  const signIn = async (code) => {
    const sb = createClient(API, ANON, options);
    must(await sb.auth.signInWithPassword({ email, password }));
    if (code) {
      let factorId = must(await sb.auth.mfa.listFactors()).totp[0]?.id;
      if (!factorId) { const f = must(await sb.auth.mfa.enroll({ factorType: 'totp' })); factorId = f.id; secret = f.totp.secret; }
      must(await sb.auth.mfa.challengeAndVerify({ factorId, code: totp(secret) }));
    }
    return { sb, session: must(await sb.auth.getSession()).session };
  };
  const api = async (s, path, body) => {
    const r = await fetch(`${WEB}/api/admin/${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${s.session.access_token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const inDatabase = async (s) => must(await s.sb.rpc('is_admin'));

  browser = await chromium.launch({ channel: process.env.CHANNEL });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const reader = async (synced) => (await cdp.send('WebAuthn.addVirtualAuthenticator', { options: {
    protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true,
    automaticPresenceSimulation: true, defaultBackupEligibility: synced, defaultBackupState: synced,
  } })).authenticatorId;
  const show = async (s, path = '') => {
    const parts = `base64-${Buffer.from(JSON.stringify(s.session)).toString('base64url')}`.match(/.{1,3180}/g);
    await ctx.clearCookies();
    await ctx.addCookies(parts.map((v, i) => ({ name: `sb-${new URL(API).hostname.split('.')[0]}-auth-token${parts.length > 1 ? `.${i}` : ''}`, value: v, url: WEB })));
    await page.goto(`${WEB}/dashboard/admin${path}`, { waitUntil: 'domcontentloaded' });
  };
  const sees = (text) => page.getByText(text).first().waitFor({ timeout: 45_000 }).then(() => true, () => false);
  const shot = (name) => OUT && page.screenshot({ path: `${OUT}/${name}.png` });

  const plain = await signIn(false);
  check('password only: refused', (await api(plain, 'tier')).status === 403 && !(await inDatabase(plain)));
  const early = await api(plain, 'mac', { step: 'start' });
  check('password only: cannot register a Mac', early.status === 403, early);

  const first = await signIn(true);
  check('password and code: only the registering screen', (await api(first, 'users')).body?.code === 'fingerprint_setup_required');
  let id = await reader(true);
  await show(first);
  check('the screen asks to register this Mac', await sees('Register this Mac'));
  await shot('1-register');
  await page.getByRole('button', { name: 'Register this Mac' }).click();
  check('a key that syncs to other devices is refused', await sees(/copied to your other devices/));
  await cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId: id });
  id = await reader(false);
  await page.getByRole('button', { name: 'Register this Mac' }).click();
  check('this Mac is registered and the console opens', await sees('Developer console'));
  await page.waitForTimeout(3000);
  await shot('2-console');
  check('the server and the database agree', (await api(first, 'control')).status === 200 && (await inDatabase(first)));

  const other = await signIn(true);
  const refused = await api(other, 'users');
  check('another computer, with password AND code: refused', refused.status === 403 && refused.body?.code === 'fingerprint_required', refused);
  check('  and refused by the database', !(await inDatabase(other)));
  const second = await api(other, 'mac', { step: 'start', replace: true });
  check('  and cannot swap the Mac for its own', second.body?.kind !== 'register', second);

  const again = await signIn(false);
  await show(again);
  check('same Mac, new sign-in: asks for the fingerprint, no code', await sees('Use your fingerprint'));
  await shot('3-fingerprint');
  await page.getByRole('button', { name: 'Open with fingerprint' }).click();
  check('the fingerprint opens it', await sees('Developer console'));
  check('the server and the database agree', (await api(again, 'control')).status === 200 && (await inDatabase(again)));
  await show(again, '/team');
  check('Team & roles shows Developer above super admin', await sees('1. Developer') && await sees('2. Super admin'));
  await page.waitForTimeout(1000);
  await shot('4-team');
  const team = await api(again, 'team');
  check('and can create admins and staff', JSON.stringify(team.body?.me?.creatable_tiers) === '["admin","staff"]', team.body?.me);

  must(await svc.from('owner_unlocks').update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq('user_id', user.id));
  check('after 12 hours it is shut again', (await api(again, 'users')).status === 403 && !(await inDatabase(again)));
  await cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId: id });
  await reader(false);
  await show(again);
  await page.getByRole('button', { name: 'Open with fingerprint' }).click({ timeout: 45_000 });
  check('a different Mac with its own fingerprint: refused', await sees(/not the registered Mac|not the Mac this login/));
} finally {
  await browser?.close();
  if (real) must(await svc.rpc('set_console_owner', { p_user: real.id }));
  must(await svc.auth.admin.deleteUser(user.id));
  const now = must(await svc.rpc('console_owner_identity'))[0];
  check('the real owner is back and the test login is gone', now?.id === real?.id, now);
}
console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
process.exit(failed ? 1 : 0);
