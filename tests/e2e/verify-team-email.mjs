/**
 * One email, two logins: the audit creator is added to the console team with the
 * email they already use in the app, picks a team password, and each password
 * opens its own place. Drives the real screens and removes the login it made.
 *
 *   WEB=http://localhost:3107 node --env-file=apps/web/.env.local tests/e2e/verify-team-email.mjs
 *
 * SHOTS=<dir> also saves pictures; CHANNEL=chrome uses the installed Chrome. Dev only.
 */
import { randomBytes } from 'node:crypto';
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
import { CREATOR, TEST_ADMIN } from './lib/config.mjs';

const API = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!API?.includes('jaajosocopoicmqcffuu')) throw new Error('Dev only.');
const { WEB = 'http://localhost:3000', SHOTS } = process.env;
const TEAM_LOGIN = CREATOR.email.replace('@', '+influnet-team@');
const teamPassword = `Team-${randomBytes(12).toString('base64url')}`;
const db = createClient(API, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
};
const teamRow = async () => (await db.from('profiles').select('id, role').eq('email', TEAM_LOGIN).maybeSingle()).data;
const removeLogin = async () => {
  const row = await teamRow();
  if (row?.role === 'admin') await db.auth.admin.deleteUser(row.id);
};

const browser = await chromium.launch({ channel: process.env.CHANNEL });
const shot = (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` });

async function signIn(password, { email = CREATOR.email, path = '/login' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(WEB + path, { waitUntil: 'networkidle' });
  if (path !== '/login') await shot(page, 'login-team');
  await page.fill('#email', email);
  await page.fill('#password', password);
  await page.click('button[type=submit]');
  await page.waitForURL(/\/dashboard/, { timeout: 45_000 }).catch(() => {});
  return { ctx, page, path: new URL(page.url()).pathname };
}

try {
  await removeLogin();
  const before = (await db.from('profiles').select('id, role').eq('email', CREATOR.email).single()).data;

  const admin = await signIn(TEST_ADMIN.password, { email: TEST_ADMIN.email });
  check('an older team account with a plain address still signs in', admin.path.startsWith('/dashboard/admin'), admin.path);
  const { page } = admin;
  await page.goto(`${WEB}/dashboard/admin/team`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Add staff' }).click();
  await page.fill('#tm-name', 'Shared email check');
  await page.fill('#tm-email', CREATOR.email);
  await page.getByRole('dialog').getByText('View', { exact: true }).first().click();
  await shot(page, 'add-staff');
  await page.getByRole('button', { name: 'Create account' }).click();
  const code = page.locator('[role=dialog] code');
  await code.waitFor({ timeout: 30_000 });
  const link = new URL((await code.textContent()).trim());
  check('an email already used in the app is accepted', link.searchParams.has('token_hash'));
  await page.getByRole('button', { name: 'Done' }).click();
  const row = page.locator('li', { hasText: 'Shared email check' });
  await row.waitFor();
  const text = await row.textContent();
  check('the team list shows the email the person knows', text.includes(CREATOR.email) && !text.includes('+influnet-team'), text);
  await shot(page, 'team-list');

  const invite = await (await browser.newContext()).newPage();
  await invite.goto(`${WEB}${link.pathname}${link.search}`, { waitUntil: 'networkidle' });
  await invite.fill('#password', teamPassword);
  await invite.fill('#confirm', teamPassword);
  await invite.click('button[type=submit]');
  // The built site stops at the team sign-in; `next dev` goes straight on, as they are signed in.
  await invite.waitForURL(/\/dashboard\/admin|\/login\?team=1/, { timeout: 45_000 });
  check('after choosing a password they reach the console or its sign-in', true);

  const plain = await signIn(teamPassword);
  check('their normal email + team password opens the console', plain.path.startsWith('/dashboard/admin'), plain.path);
  const viaTeam = await signIn(teamPassword, { path: '/login?team=1' });
  check('the same from the team sign-in', viaTeam.path.startsWith('/dashboard/admin'), viaTeam.path);
  const app = await signIn(CREATOR.password);
  check('their normal email + app password opens the app, not the console', app.path.startsWith('/dashboard') && !app.path.startsWith('/dashboard/admin'), app.path);
  const sb = createClient(API, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { data: own, error: ownErr } = await sb.auth.signInWithPassword({ email: CREATOR.email, password: CREATOR.password });
  if (ownErr) throw ownErr;
  const denied = await fetch(`${WEB}/api/admin/team`, { headers: { Authorization: `Bearer ${own.session.access_token}` } });
  check('the app login, with its token, is refused by the console', denied.status === 403, String(denied.status));
  const isAdmin = await sb.rpc('is_admin');
  check('and is not an admin in the database', isAdmin.data === false, JSON.stringify(isAdmin));
  const wrong = await signIn('not-the-password');
  check('a wrong password opens neither', wrong.path === '/login' && (await wrong.page.textContent('body')).includes('Invalid login credentials'), wrong.path);

  const after = (await db.from('profiles').select('id, role').eq('email', CREATOR.email).single()).data;
  check('the app account is untouched', after.id === before.id && after.role === before.role && after.role !== 'admin');
} catch (e) {
  check('ran to the end', false, e.message);
} finally {
  await browser.close();
  await removeLogin();
  check('the login made for this check is gone', !(await teamRow()));
}
process.exit(failed ? 1 : 0);
