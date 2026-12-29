#!/usr/bin/env node
/**
 * The journeys that matter on the phone website: a payment link opened signed
 * out, sign-in, paying; the tabs, the side menu and going back; and that a
 * computer still gets the website. Takes a picture at every step.
 *
 *   node --env-file=apps/web/.env.local tests/e2e/phone-app-flow.mjs [http://localhost:3210]
 *   PROJECT=<id of a project whose advance is unpaid> BRAND=<its brand's email>
 */
import fs from 'node:fs';
import { chromium, devices } from 'playwright';
import { AUDIT_PASSWORD, BUSINESSES, CREATORS } from './lib/personas.mjs';

const BASE = process.argv[2] ?? 'http://localhost:3210';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(BASE)) throw new Error('Local servers only');
const OUT = process.env.OUT ?? new URL('./results/ui-sweep/', import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });
const BRAND = process.env.BRAND ?? BUSINESSES.find((b) => /plum/.test(b.email)).email;
const PROJECT = process.env.PROJECT;

const only = process.env.ONLY?.split(',');
const results = [];
const check = (name, ok, note = '') => results.push({ name, ok: !!ok, note });
const at = (page) => new URL(page.url()).pathname.replace(/\/$/, '');
const until = (page, path) => page.waitForURL((u) => u.pathname.replace(/\/$/, '') === path, { timeout: 6_000 }).then(() => true, () => false);

const browser = await chromium.launch({ headless: true, channel: 'chrome' });
async function phone(name = 'iPhone 13') {
  const { defaultBrowserType: _b, ...device } = devices[name];
  const ctx = await browser.newContext({ ...device, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => {
    sessionStorage.setItem('influnet:intro-seen', '1');
    window.slid = 0;
    addEventListener('animationstart', (e) => { if (e.animationName === 'app-screen-in') window.slid += 1; }, true);
  });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message.slice(0, 200)));
  page.shot = (n) => page.screenshot({ path: `${OUT}/flow-${n}.jpg`, type: 'jpeg', quality: 70 });
  return page;
}
async function signIn(page, email) {
  await page.getByPlaceholder('you@email.com').fill(email);
  await page.getByPlaceholder('Password').fill(AUDIT_PASSWORD);
  await page.getByText('Sign in', { exact: true }).last().click();
}

/** Tap a field, then type, as a thumb does. `fill` would hide a field that cannot be typed in. */
async function typeIn(field, text) {
  await field.tap();
  await field.page().keyboard.type(text, { delay: 15 });
}

const parts = {
  /** Sign-up by tapping and typing, up to the proven number. Nothing is sent: every answer is made up here. */
  async typing() {
    for (const who of ['creator', 'business']) {
      const page = await phone();
      page.setDefaultTimeout(8000);
      await page.route('**/api/**', (r) => {
        const u = r.request().url();
        const json = /auth\/config/.test(u) ? { phoneOtpEnabled: true } : /check-/.test(u) ? { available: true, valid: true } : /otp\/verify/.test(u) ? { verified: true, verificationToken: 'demo' } : { providerSessionId: 'demo', resendAfterSec: 30 };
        return r.fulfill({ json });
      });
      await page.goto(`${BASE}/m/signup/${who}`);
      const steps = who === 'creator'
        ? [{ 'Your name': 'Arjun Nair' }, { yourname: 'arjunnair' }, { 'you@example.com': 'hello@example.com', 'Create a password': 'demo-pass-1', 'Repeat your password': 'demo-pass-1' }]
        : [{ 'Arjun Mehta': 'Sneha Rao', 'Kadai Foods': 'Poppy', kadaifoods: 'poppy' }, { 'you@company.com': 'hello@example.com', 'Create a password': 'demo-pass-1' }];
      for (const fields of steps) {
        for (const [hint, text] of Object.entries(fields)) await typeIn(page.getByPlaceholder(hint, { exact: true }).filter({ visible: true }), text);
        await page.waitForTimeout(1200);
        await page.getByRole('button', { name: 'Continue' }).filter({ visible: true }).tap().catch(async (e) => { await page.shot(`typing-stuck-${who}`); throw e; });
        await page.waitForTimeout(700);
      }
      await typeIn(page.getByPlaceholder('+91 98765 43210'), '9876543210');
      await page.waitForTimeout(900);
      await page.getByText('Send OTP').tap();
      const boxes = page.locator('input[maxlength="6"], input[autocomplete="one-time-code"], input[autocomplete="off"]').filter({ visible: true });
      const first = page.locator('input[autocomplete="one-time-code"]');
      await first.waitFor();
      const last = await boxes.last().boundingBox();
      check(`${who} sign-up: all six code boxes are on the screen`, last.x + last.width <= page.viewportSize().width, JSON.stringify(last));
      await typeIn(first, '123456');
      check(`${who} sign-up: every field can be typed in, up to the proven number`, await page.getByText('has been verified').waitFor().then(() => true, () => false));
      await page.shot(`typing-${who}`);
    }
  },
  /** The keyboard takes half the screen: the fields stay in sight and the button still works. */
  async keyboard() {
    const page = await phone();
    const { width, height } = page.viewportSize();
    await page.goto(`${BASE}/m/login`);
    const email = page.getByPlaceholder('you@email.com');
    const password = page.getByPlaceholder('Password');
    const button = page.getByText('Sign in', { exact: true }).last();
    await email.waitFor();
    await page.waitForTimeout(1500);
    await email.tap();
    await page.setViewportSize({ width, height: 380 });
    await page.waitForTimeout(800);
    await page.keyboard.type(CREATORS[0].email);
    /** What a finger would touch at the middle of it. */
    const onTop = (l) => l.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return r.top >= 0 && r.bottom <= innerHeight && !!hit && (el.contains(hit) || hit.contains(el));
    });
    check('keyboard up: the email is in sight', await onTop(email));
    await password.tap();
    await page.waitForTimeout(500);
    await page.keyboard.type(AUDIT_PASSWORD);
    check('keyboard up: the password is in sight', await onTop(password));
    await page.shot('keyboard');
    await button.tap();
    await page.waitForTimeout(300);
    await page.setViewportSize({ width, height });
    check('keyboard up: the button signs in', await page.waitForURL(/\/m\/home/, { timeout: 20_000 }).then(() => true, () => false), page.url());
  },
  async pay() {
    const page = await phone();
    await page.goto(`${BASE}/dashboard/projects/${PROJECT}`);
    check('a payment link opened signed out asks to sign in, in the app', at(page) === '/m/login', page.url());
    await signIn(page, BRAND);
    check('after signing in it opens that project', await until(page, `/m/projects/${PROJECT}`), page.url());
    await page.waitForTimeout(3000);
    await page.shot('pay-1-project');
    const pay = page.getByText(/^Pay ₹/).first();
    check('the project shows a pay button', await pay.isVisible().catch(() => false));
    await pay.click({ timeout: 5000 }).catch(() => {});
    const frame = await page.waitForSelector('iframe.razorpay-checkout-frame', { timeout: 15_000 }).catch(() => null);
    const inside = page.frameLocator('iframe.razorpay-checkout-frame').getByText(/UPI|Contact|Mobile|Cards?/i).first();
    check('the ways to pay load', await inside.waitFor({ timeout: 25_000 }).then(() => true, () => false));
    await page.waitForTimeout(1000);
    await page.shot('pay-2-razorpay');
    check('Razorpay opens over the project', !!frame && (await frame.isVisible()));
    check('still on the project', at(page) === `/m/projects/${PROJECT}`);
    check('no errors while paying', !page.errors.length, page.errors.join(' | '));
  },
  async tabs() {
    const page = await phone();
    await page.goto(`${BASE}/login`);
    await signIn(page, CREATORS[0].email);
    check('a normal sign-in opens Home', await until(page, '/m/home'), page.url());
    await page.waitForTimeout(5000);
    // The day's star: its own round close button, not the ones of what waits behind it.
    for (const b of await page.getByLabel('Close', { exact: true }).all()) {
      const box = await b.boundingBox();
      if (box?.width === 36 && box.x > 0) await b.tap({ timeout: 1500 }).catch(() => {});
    }
    await page.waitForTimeout(700);
    await page.shot('tabs-1-home');
    for (const [label, path] of [['Projects', 'projects'], ['Messages', 'messages'], ['Requests', 'requests'], ['Campaigns', 'campaigns'], ['Home', 'home']]) {
      await page.getByRole('button', { name: new RegExp(`^${label}(,|$)`) }).last().click({ timeout: 4000 }).catch(() => {});
      check(`the ${label} tab opens`, await until(page, `/m/${path}`), page.url());
    }
    await page.waitForTimeout(800);
    // News of the day covers the photo until it leaves by itself.
    await page.getByLabel(/^Your menu/).filter({ visible: true }).first().click({ timeout: 15_000 }).catch((e) => check('the photo opens the side menu', false, e.message.slice(0, 80)));
    await page.waitForTimeout(900);
    await page.shot('tabs-2-menu');
    await page.getByText('Settings and privacy').last().click({ timeout: 4000 }).catch(() => {});
    check('Settings opens from the side menu', await until(page, '/m/settings'), page.url());
    check('the screen slides in', await page.evaluate(() => window.slid > 0));
    await page.waitForTimeout(900);
    await page.shot('tabs-4-settings');
    await page.getByRole('button', { name: 'Back', exact: true }).filter({ visible: true }).last().click({ timeout: 4000 }).catch(() => {});
    check('the back arrow goes back', await until(page, '/m/home'), page.url());
    await page.goto(`${BASE}/m/projects/finished`);
    await page.waitForTimeout(2500);
    await page.getByRole('button', { name: 'Back', exact: true }).filter({ visible: true }).last().click({ timeout: 4000 }).catch(() => {});
    check('back from a link opened first goes Home', await until(page, '/m/home'), page.url());
    check('no errors while moving around', !page.errors.length, page.errors.join(' | '));
  },
  async android() {
    const page = await phone('Galaxy S9+');
    await page.goto(`${BASE}/login`);
    await signIn(page, BRAND);
    check('Android: sign-in opens Home', await until(page, '/m/home'), page.url());
    await page.waitForTimeout(3500);
    await page.shot('android-home');
    await page.goto(`${BASE}/dashboard/billing`);
    await page.waitForTimeout(3500);
    await page.shot('android-billing');
    check('Android: an old address opens the app screen', at(page) === '/m/billing', page.url());
  },
  async signup() {
    const page = await phone();
    await page.goto(`${BASE}/signup`);
    await page.waitForTimeout(2500);
    await page.shot('signup-1');
    check('sign-up is the app’s', at(page) === '/m/signup', page.url());
    for (const [n, path] of [['2-creator', 'signup/creator'], ['3-business', 'signup/business']]) {
      await page.goto(`${BASE}/m/${path}`);
      await page.waitForTimeout(2500);
      await page.shot(`signup-${n}`);
    }
    check('no errors in sign-up', !page.errors.length, page.errors.join(' | '));
  },
  async pro() {
    const page = await phone();
    await page.goto(`${BASE}/dashboard/billing`);
    await signIn(page, CREATORS[0].email);
    check('a plan link opens the plan after signing in', await until(page, '/m/billing'), page.url());
    await page.getByText('Pay now', { exact: true }).last().click({ timeout: 8000 }).catch((e) => check('Pay now can be tapped', false, e.message.slice(0, 80)));
    await page.waitForTimeout(6000);
    await page.shot('pro-1');
    check('no errors on the plan', !page.errors.length, page.errors.join(' | '));
    await page.goto(`${BASE}/m/messages`);
    await page.waitForTimeout(3000);
    await page.getByText('Plum Goodness').first().click({ timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(5000);
    await page.getByPlaceholder('Message').fill('typed, not sent').catch(() => {});
    await page.waitForTimeout(400);
    await page.shot('chat');
    check('the chat connects', !(await page.getByText(/^No connection/).isVisible().catch(() => false)));
  },
  async computer() {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
    await page.goto(`${BASE}/login`);
    check('a computer keeps the website', at(page) === '/login', page.url());
    await page.waitForTimeout(1500);
    await page.locator('input[type=email]').fill(BUSINESSES[0].email);
    await page.locator('input[type=password]').fill(AUDIT_PASSWORD);
    await page.locator('button[type=submit]').click();
    await page.waitForURL(/\/dashboard/, { timeout: 25_000 }).catch(() => {});
    await page.waitForTimeout(4000);
    await page.screenshot({ path: `${OUT}/flow-computer.jpg`, type: 'jpeg', quality: 70 });
    check('a computer opens the website dashboard', at(page).startsWith('/dashboard'), page.url());
  },
};
await Promise.all(Object.entries(parts).filter(([k]) => (!only || only.includes(k)) && (k !== 'pay' || PROJECT)).map(([k, run]) => run().catch((e) => check(k, false, e.message.slice(0, 300)))));
await browser.close();
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok || !r.note ? '' : `  (${r.note})`}`);
if (!PROJECT) console.log('SKIP  paying: set PROJECT to one whose advance is unpaid');
process.exit(results.every((r) => r.ok) ? 0 : 1);
