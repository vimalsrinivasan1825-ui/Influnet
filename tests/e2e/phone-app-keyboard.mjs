#!/usr/bin/env node
/**
 * Taps every field on the phone website's screens, opens a keyboard over the lower
 * half, and reports any field that ends up covered or off the screen. Types nothing
 * and sends nothing. Same server as phone-app-sweep.mjs.
 *
 *   node --env-file=apps/web/.env.local tests/e2e/phone-app-keyboard.mjs [http://localhost:3210]
 */
import fs from 'node:fs';
import { chromium, devices } from 'playwright';
import { createClient } from '@supabase/supabase-js';
import { AUDIT_PASSWORD, BUSINESSES, CREATORS } from './lib/personas.mjs';

const BASE = process.argv[2] ?? 'http://localhost:3210';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(BASE)) throw new Error('Local servers only');
const OUT = process.env.OUT ?? new URL('./results/ui-sweep/', import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });
const FULL = { width: 390, height: 664 };
const TYPING = { width: 390, height: 330 };
const FIELDS = 'input:not([type=file]):not([type=checkbox]):not([type=radio]), textarea';

const SCREENS = {
  public: ['login', 'forgot-password', 'signup/creator', 'signup/business'],
  creator: ['messages', 'campaigns', 'contact', 'edit-profile', 'external-project', 'feedback', 'personal-project', 'portfolio/add', 'profile-design', 'reminder', 'search', 'support', 'social-accounts', 'first-collab/help'],
  brand: ['campaigns/new', 'edit-profile', 'search', 'verify-business-email', `requests/new?to=${CREATORS[0].username}`],
};
const rows = [];

async function screen(ctx, who, path) {
  const page = await ctx.newPage();
  await page.setViewportSize(FULL);
  await page.goto(`${BASE}/m/${path}`, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
  await page.waitForTimeout(2500);
  const fields = page.locator(FIELDS).filter({ visible: true });
  const n = Math.min(await fields.count(), 12);
  if (!n) rows.push({ who, path, field: '-', ok: null });
  for (let i = 0; i < n; i++) {
    const f = fields.nth(i);
    const name = (await f.getAttribute('placeholder').catch(() => '')) || `field ${i + 1}`;
    if (!(await f.isEditable().catch(() => false))) continue;
    // A finger can only tap what it can see.
    await f.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(150);
    const tapped = await f.tap({ timeout: 3000 }).then(() => true, () => false);
    await page.setViewportSize(TYPING);
    await page.waitForTimeout(900);
    const seen = await f.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const y = (at) => document.elementFromPoint(r.x + r.width / 2, at);
      const mine = (hit) => !!hit && (el === hit || el.contains(hit) || hit.contains(el));
      const last = Math.min(r.bottom - 5, r.top + 40);
      return { focus: document.activeElement === el, top: Math.round(r.top), bottom: Math.round(r.bottom), ok: r.top >= 0 && last <= innerHeight && mine(y(r.top + 5)) && mine(y(last)) };
    }).catch((e) => ({ ok: false, note: e.message.slice(0, 80) }));
    rows.push({ who, path, field: name, tapped, ...seen, ok: tapped && seen.ok });
    if (!seen.ok) await page.screenshot({ path: `${OUT}/kb-${who}-${path.replace(/\W+/g, '_')}-${i}.jpg`, type: 'jpeg', quality: 70 });
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.setViewportSize(FULL);
    await page.waitForTimeout(400);
  }
  await page.close();
}

const browser = await chromium.launch({ headless: true, channel: 'chrome' });
const { defaultBrowserType: _b, viewport: _v, ...iphone } = devices['iPhone 13'];
async function visitor(email) {
  const ctx = await browser.newContext({ ...iphone, viewport: FULL, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => sessionStorage.setItem('influnet:intro-seen', '1'));
  if (!email) return ctx;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const { data, error } = await createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } }).auth.signInWithPassword({ email, password: AUDIT_PASSWORD });
  if (error) throw error;
  const value = `base64-${Buffer.from(JSON.stringify(data.session)).toString('base64url')}`;
  const name = `sb-${new URL(url).hostname.split('.')[0]}-auth-token`;
  await ctx.addCookies((value.match(/.{1,3180}/g) ?? []).map((v, i, all) => ({ name: all.length > 1 ? `${name}.${i}` : name, value: v, url: BASE })));
  return ctx;
}
const who = { public: null, creator: CREATORS[0].email, brand: BUSINESSES[0].email };
await Promise.all(Object.entries(SCREENS).map(async ([k, paths]) => {
  const ctx = await visitor(who[k]);
  const queue = [...paths];
  if (who[k]) {
    // The chat box is on a conversation of their own.
    const token = JSON.parse(Buffer.from((await ctx.cookies()).filter((c) => /auth-token/.test(c.name)).sort((a, b) => a.name.localeCompare(b.name)).map((c) => c.value).join('').slice(7), 'base64url')).access_token;
    const chats = await (await fetch(`${BASE}/api/conversations`, { headers: { authorization: `Bearer ${token}` } })).json();
    if (chats.conversations?.[0]) queue.push(`conversations/${chats.conversations[0].id}`);
  }
  await Promise.all(Array.from({ length: 2 }, async () => { while (queue.length) { const p = queue.shift(); await screen(ctx, k, p).catch((e) => rows.push({ who: k, path: p, field: '?', ok: false, note: e.message.slice(0, 120) })); } }));
}));
await browser.close();
for (const r of rows) if (r.ok !== true) console.log(r.ok === null ? 'NONE' : 'FAIL', r.who, r.path, r.field, JSON.stringify({ tapped: r.tapped, focus: r.focus, top: r.top, bottom: r.bottom, note: r.note }));
console.log(`${rows.filter((r) => r.ok).length} of ${rows.filter((r) => r.ok !== null).length} fields stay in sight, ${new Set(rows.map((r) => r.who + r.path)).size} screens`);
process.exit(rows.some((r) => r.ok === false) ? 1 : 0);
