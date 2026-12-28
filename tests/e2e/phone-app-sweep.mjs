#!/usr/bin/env node
/**
 * Open every screen of the phone website (apps/mobile served at /m) as a creator
 * and as a brand, and report errors, failed requests, blank and sideways screens.
 * Reads only. Needs `node scripts/build-web-app.mjs` first, and a local server
 * with WEB_PHONE_APP=1, email off and broadcasts dry.
 *
 *   node --env-file=apps/web/.env.local tests/e2e/phone-app-sweep.mjs [http://localhost:3210] [only,these,paths]
 */
import fs from 'node:fs';
import { chromium, devices } from 'playwright';
import { createClient } from '@supabase/supabase-js';
import { AUDIT_PASSWORD, BUSINESSES, CREATORS } from './lib/personas.mjs';

const BASE = process.argv[2] ?? 'http://localhost:3210';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(BASE)) throw new Error('Local servers only');
const only = process.argv[3]?.split(',');
const OUT = process.env.OUT ?? new URL('./results/ui-sweep/', import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const ref = new URL(url).hostname.split('.')[0];
const SHARED = ['home', 'requests', 'messages', 'projects', 'campaigns', 'profile', 'notifications', 'activity', 'connections', 'settings', 'blocked-accounts', 'devices',
  'email-preferences', 'notification-settings', 'legal', 'guides', 'edit-profile', 'support', 'feedback', 'billing', 'projects/deleted', 'projects/finished', 'search'];
const ROLES = {
  creator: { email: process.env.CREATOR ?? CREATORS[0].email, paths: [...SHARED, 'profile-viewers', 'insights', 'social-accounts', 'social-analytics', 'profile-design', 'verification', 'verification-guide', 'portfolio', 'portfolio/add', 'reviews', 'reminders', 'reminder', 'contacts', 'personal-project', 'level', 'level/stars', 'first-collab'] },
  brand: { email: process.env.BRAND ?? BUSINESSES[0].email, paths: [...SHARED, 'campaigns/new', 'verify-business-email', `creator/${CREATORS[0].username}`] },
};
const OPEN = ['', 'welcome', 'login', 'signup', 'signup/creator', 'signup/business', 'forgot-password', 'legal'];
const rows = [];

async function visit(ctx, who, path) {
  if (only && !only.includes(path)) return;
  const page = await ctx.newPage();
  const errors = [], failed = [];
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 220)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 220)));
  page.on('response', (r) => r.status() >= 400 && failed.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`));
  await page.goto(`${BASE}/m/${path}`, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 12_000 }).catch(() => {});
  await page.waitForTimeout(Number(process.env.WAIT ?? 1200));
  const seen = await page.evaluate(() => ({
    sideways: document.documentElement.scrollWidth > innerWidth + 2,
    text: document.body.innerText.trim().length,
    at: location.pathname,
  }));
  await page.screenshot({ path: `${OUT}/${who}-${path.replace(/\W+/g, '_') || 'index'}.jpg`, type: 'jpeg', quality: 70 });
  rows.push({ who, path, errors: [...new Set(errors)], failed: [...new Set(failed)], ...seen });
  await page.close();
}

/** A few at a time: a dev database is on the other end. */
async function all(ctx, who, paths) {
  const queue = [...paths];
  await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await visit(ctx, who, queue.shift()); }));
}

const { defaultBrowserType: _b, ...iphone } = devices['iPhone 13'];
const phone = { ...iphone, deviceScaleFactor: 1 };
/** The opening animation has its own look; every other screen is opened without it. */
const quick = async (ctx) => { await ctx.addInitScript(() => sessionStorage.setItem('influnet:intro-seen', '1')); return ctx; };
const browser = await chromium.launch({ headless: true, channel: 'chrome' });
await Promise.all([
  browser.newContext(phone).then(quick).then((ctx) => all(ctx, 'public', OPEN)),
  ...Object.entries(ROLES).map(async ([who, { email, paths }]) => {
    const sb = createClient(url, anon, { auth: { persistSession: false } });
    const { data, error } = await sb.auth.signInWithPassword({ email, password: AUDIT_PASSWORD });
    if (error) throw error;
    const api = async (p) => (await fetch(BASE + p, { headers: { authorization: `Bearer ${data.session.access_token}` } })).json().catch(() => ({}));
    const [projects, collabs, campaigns, chats] = await Promise.all(['/api/projects', '/api/collabs', '/api/campaigns', '/api/conversations'].map(api));
    const first = (v) => (Array.isArray(v) ? v[0]?.id : undefined);
    const project = first(projects.projects ?? projects);
    const extra = [
      project && [`projects/${project}`, `projects/${project}/files`, `projects/${project}/activity`, `projects/${project}/change-requests`, `projects/${project}/agreement`],
      first(collabs.collabs) && `requests/${first(collabs.collabs)}`,
      first(campaigns.campaigns) && `campaigns/${first(campaigns.campaigns)}`,
      first(chats.conversations) && `conversations/${first(chats.conversations)}`,
    ].flat().filter(Boolean);
    const ctx = await quick(await browser.newContext(phone));
    // The cookie @supabase/ssr writes, split the way it splits it.
    const parts = `base64-${Buffer.from(JSON.stringify(data.session)).toString('base64url')}`.match(/.{1,3180}/g);
    await ctx.addCookies(parts.map((v, i) => ({ name: `sb-${ref}-auth-token${parts.length > 1 ? `.${i}` : ''}`, value: v, url: BASE })));
    await all(ctx, who, [...paths, ...extra]);
  }),
]);
await browser.close();
let bad = 0;
for (const r of rows) {
  const notes = [
    ...r.errors.map((e) => `ERROR ${e}`),
    r.failed.length && `FAILED ${r.failed.join(', ')}`,
    r.sideways && 'SIDEWAYS',
    r.text < 60 && `BLANK (${r.text} chars)`,
    r.at !== `/m/${r.path}`.replace(/\/$/, '') && `ENDED AT ${r.at}`,
  ].filter(Boolean);
  if (notes.length) bad += 1;
  console.log(`${r.who} ${r.path}${notes.length ? `\n    ${notes.join('\n    ')}` : ''}`);
}
console.log(`\n${rows.length} screens, ${bad} with notes`);
