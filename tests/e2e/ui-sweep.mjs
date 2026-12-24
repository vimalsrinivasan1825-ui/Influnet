#!/usr/bin/env node
/**
 * Open every signed-in screen as a creator and as a brand, at desktop and phone
 * width, and report what a person would notice: errors, failed requests, a page
 * that scrolls sideways, a blank page, a slow one.
 *
 * Reads only; run it against a local server started with the web-e2e-prod
 * profile (email off, broadcasts dry).
 *
 *   node --env-file=apps/web/.env.local tests/e2e/ui-sweep.mjs [http://localhost:3100]
 */
import fs from 'node:fs';
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
import { AUDIT_PASSWORD, BUSINESSES, CREATORS } from './lib/personas.mjs';

const BASE = process.argv[2] ?? 'http://localhost:3100';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(BASE)) throw new Error('Local servers only');
const OUT = new URL('./results/ui-sweep/', import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });

const SHARED = ['activity', 'billing', 'campaigns', 'connections', 'messages', 'projects', 'projects/external', 'requests', 'settings', 'support'];
const ROLES = {
  creator: { email: CREATORS[0].email, paths: ['', 'home', 'influencer', 'profile', 'profile/design', 'profile-viewers', ...SHARED] },
  brand: { email: BUSINESSES[0].email, paths: ['', 'home', 'find-creator', 'campaigns/new', 'requests/new', ...SHARED] },
};
const PUBLIC = ['/login', '/signup', '/signup/influencer', '/signup/business', '/reset-password', '/legal/terms', `/${CREATORS[0].username}`, `/${CREATORS[0].username}/media-kit`, '/nobody_here_404'];
const SIZES = { desktop: { width: 1366, height: 820 }, phone: { width: 390, height: 844 } };

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ref = new URL(url).hostname.split('.')[0];
const rows = [];

async function visit(ctx, who, size, path) {
  const page = await ctx.newPage();
  const errors = [], failed = [], calls = {};
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 200)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  page.on('response', (r) => {
    const p = new URL(r.url());
    if (r.url().startsWith(BASE) && p.pathname.startsWith('/api/')) calls[`${r.request().method()} ${p.pathname}${p.search}`] = (calls[`${r.request().method()} ${p.pathname}${p.search}`] ?? 0) + 1;
    if (r.status() >= 400) failed.push(`${r.status()} ${r.request().method()} ${p.host === new URL(BASE).host ? '' : p.host}${p.pathname}`);
  });
  const t0 = Date.now();
  await page.goto(BASE + path, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 12_000 }).catch(() => {});
  const ms = Date.now() - t0 - 500; // networkidle is 500 ms of quiet
  await page.waitForTimeout(700);
  const seen = await page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll('body *')].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.right > w + 2 && getComputedStyle(e).position !== 'fixed';
    });
    return {
      sideways: document.documentElement.scrollWidth > w + 2 ? wide.slice(0, 3).map((e) => `${e.tagName}.${String(e.className).slice(0, 70)}`) : null,
      text: document.body.innerText.trim().length,
      at: location.pathname,
    };
  });
  const repeats = Object.entries(calls).filter(([, n]) => n > 1).map(([k, n]) => `${n}x ${k}`);
  await page.screenshot({ path: `${OUT}${who}-${size}-${path.replace(/\W+/g, '_')}.png` });
  rows.push({ who, size, path, ms, errors, failed, repeats, calls: Object.keys(calls).length, ...seen });
  await page.close();
}

const browser = await chromium.launch({ headless: true, channel: 'chrome' });
for (const [size, viewport] of Object.entries(SIZES)) {
  const out = await browser.newContext({ viewport });
  for (const p of PUBLIC) await visit(out, 'public', size, p);
  await out.close();
  for (const [who, { email, paths }] of Object.entries(ROLES)) {
    const sb = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const { data, error } = await sb.auth.signInWithPassword({ email, password: AUDIT_PASSWORD });
    if (error) throw error;
    const ctx = await browser.newContext({ viewport });
    // Same cookie @supabase/ssr writes, split the way it splits it.
    const value = `base64-${Buffer.from(JSON.stringify(data.session)).toString('base64url')}`;
    const parts = value.match(/.{1,3180}/g);
    await ctx.addCookies(parts.map((v, i) => ({ name: `sb-${ref}-auth-token${parts.length > 1 ? `.${i}` : ''}`, value: v, url: BASE })));
    for (const p of paths) await visit(ctx, who, size, `/dashboard${p ? `/${p}` : ''}`);
    await ctx.close();
  }
}
await browser.close();
fs.writeFileSync(`${OUT}result.json`, JSON.stringify(rows, null, 1));
for (const r of rows) {
  const bad = [
    r.errors.length && `ERRORS ${[...new Set(r.errors)].join(' | ')}`,
    r.failed.length && `FAILED ${[...new Set(r.failed)].join(', ')}`,
    r.sideways && `SIDEWAYS ${r.sideways.join(' ')}`,
    r.text < 60 && `BLANK (${r.text} chars)`,
    r.repeats.length && `REPEATED ${r.repeats.join(', ')}`,
    r.at !== r.path && `ENDED AT ${r.at}`,
  ].filter(Boolean);
  console.log(`${r.who} ${r.size} ${r.path} ${r.ms}ms ${r.calls} calls${bad.length ? `\n    ${bad.join('\n    ')}` : ''}`);
}
