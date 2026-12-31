/**
 * Open console pages as somebody and report errors, sideways screens and the menu.
 *
 *   LOGINS=<file> WHO=super,staff WEB=https://dev.influnet.io OUT=<dir> \
 *     node --env-file=apps/web/.env.local tests/e2e/admin-look.mjs [path,path]
 *
 * LOGINS is the file verify-272-private-owner.mjs writes with KEEP. Reads only.
 * CHANNEL=chrome uses the installed Chrome. A login with a `totp` secret is taken through the authenticator step too.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
import { totp } from './lib/totp.mjs';

const API = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!API?.includes('jaajosocopoicmqcffuu') && !/127\.0\.0\.1|localhost/.test(API ?? '')) throw new Error('Dev only.');
const { WEB = 'http://localhost:3000', OUT = 'tests/e2e/results/admin-look', LOGINS, WHO = 'super' } = process.env;
const paths = (process.argv[2] ?? '').split(',');
const { password, people } = JSON.parse(readFileSync(LOGINS, 'utf8'));
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: process.env.CHANNEL });
for (const who of WHO.split(',')) {
  const p = people.find((x) => x.tier === who);
  const sb = createClient(API, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  let { data, error } = await sb.auth.signInWithPassword({ email: p.email, password });
  if (error) throw error;
  if (p.totp) {
    const done = await sb.auth.mfa.challengeAndVerify({ factorId: p.factor, code: totp(p.totp) });
    if (done.error) throw done.error;
    data = (await sb.auth.getSession()).data;
  }
  const parts = `base64-${Buffer.from(JSON.stringify(data.session)).toString('base64url')}`.match(/.{1,3180}/g);
  for (const [size, viewport] of Object.entries({ computer: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } })) {
    const ctx = await browser.newContext({ viewport });
    await ctx.addCookies(parts.map((v, i) => ({ name: `sb-${new URL(API).hostname.split('.')[0]}-auth-token${parts.length > 1 ? `.${i}` : ''}`, value: v, url: WEB })));
    for (const path of paths) {
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message.slice(0, 200)));
      page.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${new URL(r.url()).pathname}`));
      const res = await page.goto(`${WEB}/dashboard/admin${path ? `/${path}` : ''}`, { waitUntil: 'domcontentloaded' });
      await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
      await page.waitForTimeout(1500);
      const seen = await page.evaluate(() => ({ title: document.title, sideways: document.documentElement.scrollWidth > innerWidth + 2, menu: [...document.querySelectorAll('a[href^="/dashboard/admin"]')].map((a) => a.getAttribute('href').split('?')[0]) }));
      await page.screenshot({ path: `${OUT}/${who}-${size}-${path.replace(/\W+/g, '_') || 'home'}.png` });
      console.log(JSON.stringify({ who, size, path: path || 'home', status: res.status(), title: seen.title, sideways: seen.sideways, links: new Set(seen.menu).size, owner: new Set(seen.menu.filter((h) => /\/(health|vendors|errors|observability|rate-limits|emails|issues|claude|control)(\/|$)/.test(h))).size, errors: [...new Set(errors)] }));
      await page.close();
    }
    await ctx.close();
  }
}
await browser.close();
