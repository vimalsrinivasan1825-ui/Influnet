#!/usr/bin/env node
/**
 * Fill docs/design/mobile-v3 with the app's real screens, as plain HTML files.
 *
 * Opens every screen in scripts/prototype-screens.mjs in the phone website (the
 * app itself), copies what is drawn, and writes one editable file per screen.
 * People are renamed and no write reaches the server: each is answered here.
 *
 *   node scripts/build-web-app.mjs
 *   node --env-file=apps/web/.env.local scripts/capture-prototype.mjs http://localhost:3210 [only,these,ids]
 *
 * Needs a local server with WEB_PHONE_APP=1 on the dev database, where the audit
 * personas live. It overwrites screens/<id>.html, so edits made there by hand
 * are lost: copy a screen under another name to design on it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright';
import { createClient } from '@supabase/supabase-js';
import { AUDIT_PASSWORD } from '../tests/e2e/lib/personas.mjs';
import { FACES, FLOWS, LINKS, NAMES } from './prototype-screens.mjs';

const BASE = process.argv[2] ?? 'http://localhost:3210';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(BASE)) throw new Error('Local servers only');
const only = process.argv[3]?.split(',');
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../docs/design/mobile-v3');
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ref = new URL(url).hostname.split('.')[0];
const IDS = new Set(FLOWS.flatMap((f) => f.screens.map((s) => s[0])));
for (const d of ['screens', 'art']) fs.mkdirSync(path.join(OUT, d), { recursive: true });

// ── People ──────────────────────────────────────────────────────────────
const rename = (s) => NAMES.reduce((t, [a, b]) => t.replaceAll(a, b), s)
  .replace(/localhost:\d+/g, 'influnet.io')
  .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, 'hello@example.com')
  .replace(/\+91[\s-]?\d{5}[\s-]?\d{5}/g, '+91 98765 43210');
const faceOf = (name) => FACES[rename(String(name ?? '')).split(' ')[0]];
/** Demo names in every answer, and a demo picture for the people who have one. */
function demo(v) {
  if (Array.isArray(v)) return v.map(demo);
  if (!v || typeof v !== 'object') return typeof v === 'string' ? rename(v) : v;
  const out = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, demo(x)]));
  const name = out.name ?? out.full_name ?? out.display_name;
  for (const k of Object.keys(out)) {
    if (!/avatar|^image$|photo_url/.test(k) || (out[k] && typeof out[k] !== 'string')) continue;
    const own = k.replace(/_?avatar(_url)?$/, '');
    const face = faceOf(own ? out[`${own}_name`] ?? name : name);
    out[k] = face ? `${BASE}/__face/${face}.jpg` : null;
  }
  return out;
}

/** `creator.sourav#260a`: the same account with 260 stars, so a screen about spending has some. */
function starred(v, who) {
  const total = Number(who?.match(/#(\d+)/)?.[1]);
  if (!total) return v;
  const walk = (o) => { if (o && typeof o === 'object') { if (o.stars && typeof o.stars === 'object' && 'total' in o.stars) o.stars.total = total; Object.values(o).forEach(walk); } };
  walk(v);
  return v;
}

// ── The server's answers ────────────────────────────────────────────────
/** Writes the app needs an answer to before it shows the next screen. */
const ANSWERS = [
  [/phone.*verify|verify.*otp/, { verified: true, verificationToken: 'demo' }],
  [/phone|otp/, { providerSessionId: 'demo', phoneE164: '919876543210', resendAfterSec: 30 }],
  [/instagram|bio|social/, { verified: true, status: 'verified', followers: 48200 }],
];
/** Reads answered here too: nobody's number or handle is looked up, and no paid lookup runs. */
const FIXED = [
  [/\/auth\/config$/, { phoneOtpEnabled: true }],
  [/\/auth\/check-(phone|instagram)$/, { available: true, valid: true }],
  [/\/auth\/(social-preview|scrape-instagram)$/, { status: 'found', profile: { displayName: 'Arjun Nair', biography: 'Travel and food from Kochi.', followerCount: 48200, avatarUrl: `${BASE}/__face/av2.jpg`, isVerified: false, isPrivate: false } }],
];
/** Writes that only read. */
const READS = /\/api\/(level-up\/check-in|stream\/(token|channel))|\/auth\/v1\/token/;
const kept = new Map();
async function answers(ctx, who) {
  await ctx.route('**/__face/*', (r) => r.fulfill({ path: path.join(OUT, 'img', path.basename(new URL(r.request().url()).pathname)) }));
  await ctx.route((u) => /^\/(api|rest\/v1|functions\/v1|auth\/v1)\//.test(u.pathname), async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    const read = req.method() === 'GET' || READS.test(p) || /\/rest\/v1\/rpc\/get_/.test(p);
    if (req.method() === 'OPTIONS' || req.method() === 'HEAD') return route.continue();
    if (!read) return route.fulfill({ json: ANSWERS.find(([re]) => re.test(p))?.[1] ?? { ok: true } });
    const fixed = FIXED.find(([re]) => re.test(p));
    if (fixed) return route.fulfill({ json: fixed[1] });
    if (/token/.test(p)) return route.continue();
    const key = `${who} ${req.method()} ${req.url()} ${req.postData() ?? ''} ${req.headers().accept ?? ''}`;
    if (!kept.has(key)) {
      const ask = () => route.fetch({ timeout: 20_000 });
      kept.set(key, ask().catch(ask).then(async (res) => ({ status: res.status(), headers: res.headers(), body: await res.text() })));
    }
    const { status, headers, body } = await kept.get(key).catch(() => ({ status: 500, headers: {}, body: '{}' }));
    let out = body;
    try { out = JSON.stringify(starred(demo(JSON.parse(body)), who)); } catch { /* not JSON */ }
    const { 'content-encoding': _e, 'content-length': _l, ...rest } = headers;
    return route.fulfill({ status, headers: rest, body: out }).catch(() => {});
  });
}

// ── One screen, as HTML ─────────────────────────────────────────────────
/** Runs in the page: what is drawn, without what is hidden, and the CSS it uses. */
function draw({ links, table }) {
  const W = innerWidth;
  const loose = [];
  // The whole label: "Silver lookbook. See Rohan's profile".
  const label = (el) => (el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || '').trim().split('\n')[0].trim();
  const sheet = document.querySelector('[aria-label="Bottom Sheet"]');
  const find = (name, el) => {
    const inSheet = sheet?.contains(el);
    const own = Object.keys(links).filter((k) => k[0] !== '*').find((k) => name === k) ?? Object.keys(links).filter((k) => k[0] !== '*').find((k) => name.startsWith(k));
    if (own) return links[own];
    if (inSheet && links['*sheet']) return links['*sheet'];
    if (/^slide to/i.test(name) && links['*slide']) return links['*slide'];
    if (/^(send|post|save|create)\b/i.test(name) && links['*submit']) return links['*submit'];
    if (/^(back|go back)$/i.test(name)) return 'back';
    const any = table.find(([re]) => new RegExp(re).test(name));
    return any?.[1];
  };
  const copy = (node) => {
    if (node.nodeType === 3) return document.createTextNode(node.data);
    if (node.nodeType !== 1 || /^(SCRIPT|NOSCRIPT|STYLE|LINK)$/.test(node.tagName)) return null;
    const css = getComputedStyle(node);
    if (css.display === 'none' || node.hasAttribute('data-notice')) return null;
    const box = node.getBoundingClientRect();
    // A menu waiting off the side of the screen.
    if (css.position === 'absolute' && box.width > 200 && box.right <= 1) return null;
    // A row that is a button can hold another one, which a file of HTML may not: both become boxes.
    const c = /^(BUTTON|A)$/.test(node.tagName) ? document.createElement('div') : node.cloneNode(false);
    if (c.tagName !== node.tagName) for (const a of node.attributes) if (!/^(type|href|target|rel)$/.test(a.name)) c.setAttribute(a.name, a.value);
    // Gradients and masks are found by id.
    if (!node.closest('svg')) c.removeAttribute('id');
    for (const a of ['data-testid', 'tabindex', 'aria-hidden', 'data-expoimage', 'decoding', 'fetchpriority', 'loading', 'srcset', 'sizes']) c.removeAttribute(a);
    if (c.style) for (const p of ['animation', 'animation-name', 'animation-duration', 'animation-delay', 'animation-timing-function', 'animation-fill-mode', 'will-change', 'transition']) c.style.removeProperty(p);
    if (c.getAttribute('style') === '') c.removeAttribute('style');
    if (node.tagName === 'INPUT') c.setAttribute('value', node.value);
    // A page design is a page of its own; prototype-pages.mjs writes those files.
    if (node.dataset?.design) { const f = document.createElement('iframe'); f.title = node.title; f.setAttribute('style', 'border:0;width:100%;height:100%;display:block'); f.setAttribute('data-frame', `design-${node.dataset.design}${node.srcdoc.includes('class="wm"') ? '' : '-mine'}.html`); return f; }
    if (node.tagName === 'IFRAME') { const d = document.createElement('div'); d.setAttribute('style', c.getAttribute('style') ?? ''); d.className = c.className; d.style.cssText += ';display:flex;align-items:center;justify-content:center;background:#ececf2;color:#6b6b7b;font:500 13px system-ui'; d.textContent = 'Your public page shows here'; return d; }
    if (node.scrollTop > 1) c.setAttribute('data-top', Math.round(node.scrollTop));
    if (node.scrollLeft > 1) c.setAttribute('data-left', Math.round(node.scrollLeft));
    const role = node.getAttribute('role');
    if (role === 'button' || role === 'tab' || role === 'link' || node.tagName === 'BUTTON' || node.tagName === 'A' || css.cursor === 'pointer') {
      if (!node.parentElement.closest('[data-seen]')) {
        const name = label(node);
        const to = name && find(name, node);
        if (to) c.setAttribute('data-go', to); else if (name && box.width) loose.push(name.slice(0, 60));
      }
      node.setAttribute('data-seen', '');
    }
    if (node.tagName === 'SLIDER' || /^slide to/i.test(node.getAttribute('aria-label') ?? '')) { const to = find(node.getAttribute('aria-label'), node); if (to) c.setAttribute('data-go', to); }
    c.removeAttribute('data-seen'); c.removeAttribute('href');
    if (node.tagName === 'TEXTAREA') { c.textContent = node.value; return c; }
    for (const k of node.childNodes) { const x = copy(k); if (x) c.appendChild(x); }
    return c;
  };
  const holder = document.createElement('div');
  for (const el of document.body.children) { const c = copy(el); if (c && (c.childNodes.length || c.className)) holder.appendChild(c); }
  document.querySelectorAll('[data-seen]').forEach((e) => e.removeAttribute('data-seen'));

  const used = new Set(); holder.querySelectorAll('*').forEach((e) => e.classList.forEach((k) => used.add(k)));
  const rules = [];
  for (const s of document.styleSheets) {
    let group = '0', list; try { list = s.cssRules; } catch { continue; }
    for (const r of list) {
      const g = r.selectorText?.match(/^\[stylesheet-group="([\d.]+)"\]/); if (g) { group = g[1]; continue; }
      const names = r.selectorText?.match(/\.[\w-]+/g);
      if (names?.some((n) => used.has(n.slice(1)))) rules.push([group, r.cssText]);
    }
  }
  return { html: holder.innerHTML, rules, loose: [...new Set(loose)], sideways: document.documentElement.scrollWidth > W + 2 };
}

// ── Files the screens use ───────────────────────────────────────────────
const files = new Map();
const saving = [];
function local(src) {
  const u = new URL(src, BASE);
  if (u.pathname.startsWith('/__face/')) return `../img/${path.basename(u.pathname)}`;
  if (u.origin !== new URL(BASE).origin) return null;
  if (files.has(u.pathname)) return files.get(u.pathname);
  // /m/assets/assets/home3d/views.<hash>.webp -> art/home3d-views.webp
  const parts = decodeURIComponent(u.pathname).split('/').filter(Boolean);
  const m = parts.at(-1).match(/^(.*?)(?:\.[0-9a-f]{16,})?(\.\w+)$/);
  if (!m) return null;
  const name = `${parts.at(-2) === 'assets' ? '' : `${parts.at(-2)}-`}${m[1]}${m[2]}`;
  const to = `art/${name}`;
  files.set(u.pathname, `../${to}`);
  saving.push(fetch(u).then(async (r) => { if (r.ok) fs.writeFileSync(path.join(OUT, to), Buffer.from(await r.arrayBuffer())); else console.log('missing', u.pathname); }));
  return `../${to}`;
}
const localise = (s) => s
  .replace(/url\((&quot;|["']?)(.*?)\1\)/g, (all, q, src) => (src.startsWith('data:') || src.startsWith('#') ? all : `url(${q}${local(src) ?? ''}${q})`))
  .replace(/src="([^"]+)"/g, (all, src) => (src.startsWith('data:') ? all : `src="${local(src.replaceAll('&amp;', '&')) ?? '../img/cv1.jpg'}"`));

/** New lines between boxes, never inside text, where a browser would show them. */
function lines(html) {
  let depth = 0;
  return html.replace(/(<\/?)(div|main|nav|section|button)\b([^>]*>)(?=(<\/?(?:div|main|nav|section|button)\b)?)/g, (all, open, tag, rest, next) => {
    depth += open === '<' ? 1 : -1;
    return next ? `${all}\n${'  '.repeat(Math.max(0, Math.min(12, next.startsWith('</') ? depth - 1 : depth)))}` : all;
  });
}

// ── Go ──────────────────────────────────────────────────────────────────
const { defaultBrowserType: _b, ...iphone } = devices['iPhone 13'];
const browser = await chromium.launch({ headless: true, channel: 'chrome' });
const people = new Map();
async function person(who) {
  const ctx = await browser.newContext({ ...iphone, viewport: { width: 393, height: 852 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  await answers(ctx, who);
  await ctx.addInitScript(() => {
    if (!location.hash.includes('intro')) sessionStorage.setItem('influnet:intro-seen', '1');
    // Notices that slide in over the top are news, not part of the screen.
    setInterval(() => {
      for (const e of document.querySelectorAll('[role=button][aria-label]')) {
        const b = e.getBoundingClientRect();
        if (b.x !== 12 || b.width < innerWidth - 26 || b.top > 80 || b.height > 130) continue;
        let host = e;
        while (host.parentElement && getComputedStyle(host).position !== 'absolute') host = host.parentElement;
        host.style.visibility = 'hidden';
        host.style.pointerEvents = 'none';
        host.dataset.notice = '';
      }
    }, 60);
  });
  if (!who) return { ctx, first: {} };
  const sb = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { data, error } = await sb.auth.signInWithPassword({ email: `audit.${who.split('#')[0]}@influnet-audit.test`, password: AUDIT_PASSWORD });
  if (error) throw new Error(`${who}: ${error.message}`);
  const session = { ...data.session, user: data.session.user };
  const parts = `base64-${Buffer.from(JSON.stringify(session)).toString('base64url')}`.match(/.{1,3180}/g);
  await ctx.addCookies(parts.map((v, i) => ({ name: `sb-${ref}-auth-token${parts.length > 1 ? `.${i}` : ''}`, value: v, url: BASE })));
  const get = async (p) => (await fetch(BASE + p, { headers: { authorization: `Bearer ${data.session.access_token}` } })).json().catch(() => ({}));
  const [collabs, campaigns, chats] = await Promise.all(['/api/collabs', '/api/campaigns', '/api/conversations'].map(get));
  const one = (v) => (Array.isArray(v) ? v[0]?.id : undefined);
  return { ctx, first: { request: (collabs.collabs?.find((c) => c.status === 'pending') ?? collabs.collabs?.[0])?.id, campaign: one(campaigns.campaigns), chat: one(chats.conversations), chat2: chats.conversations?.[1]?.id, brand: 'techstellars' } };
}
const known = (who) => { if (!people.has(who)) people.set(who, person(who)); return people.get(who); };

async function step(page, s) {
  const [, what, arg = ''] = s.match(/^(\w+):?(.*)$/);
  const named = (n) => (n[0] === '^' ? new RegExp(n) : new RegExp(`^${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(,|$|\\n)`));
  if (what === 'wait') return page.waitForTimeout(Number(arg));
  if (what === 'top') {
    await page.waitForTimeout(2200);
    for (const b of await page.getByLabel('Close', { exact: true }).all()) {
      const box = await b.boundingBox();
      if (box?.width === 36 && box.x > 0) await b.tap({ timeout: 1500 }).catch(() => {});
    }
    return page.waitForTimeout(700);
  }
  if (what === 'fill') {
    const [ph, v] = arg.split('=');
    return page.getByPlaceholder(ph, { exact: true }).filter({ visible: true }).first().fill(v, { timeout: 5000 });
  }
  if (what === 'code') return page.locator('input[autocomplete="sms-otp"], input[autocomplete="one-time-code"]').first().tap({ timeout: 4000 });
  if (what === 'enter') return page.keyboard.press('Enter');
  if (what === 'keys') { await page.keyboard.type(arg, { delay: 40 }); return page.waitForTimeout(900); }
  if (what === 'tap') {
    const by = page.getByRole('button', { name: named(arg) }).or(page.getByRole('tab', { name: named(arg) })).or(page.getByText(named(arg))).filter({ visible: true });
    await by.first().tap({ timeout: 6000 }).catch(() => by.first().click({ timeout: 2000, force: true }));
    return page.waitForTimeout(900);
  }
  throw new Error(`Unknown step ${s}`);
}

const css = new Map();
const report = [];
const queue = FLOWS.flatMap((f) => f.screens.map((s) => ({ role: f.role, s }))).filter(({ s }) => !only || only.includes(s[0]));
async function capture({ role, s: [id, , who, where, steps = [], links = {}] }) {
  const { ctx, first } = await known(who);
  const page = await ctx.newPage();
  const note = [];
  page.on('pageerror', (e) => note.push(`ERROR ${e.message.slice(0, 120)}`));
  try {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 54, topMax: 54, bottom: 30, bottomMax: 30 } });
    const to = where.replace(/\{(\w+)\}/g, (_, k) => first[k] ?? 'none').replace('arjunnair', 'souravjoshi').replace('brightbox', 'techstellars');
    // The collab with Influnet, at the step this screen is about.
    if (links['*collab']) {
      await page.route('**/api/first-collab', async (route) => {
        const { trail, ...now } = links['*collab'];
        const collab = { status: 'offered', attempt: 1, followers: 48200, goal_views: 20000, offered_at: '2026-12-26T09:00:00Z', seen_at: null, accepted_at: null, post_by: null, idea: null, post_on: null, reel_url: null, reel_checks: null, posted_at: null, count_until: null, views: 0, proof_status: null, proof_views: null, proof_note: null, reward_until: null, reward_manual: false, ...now };
        return route.fulfill({ json: { enabled: true, collab, locked: null, trail: trail ?? [], help: null, handle: 'arjunnair', terms: { min_followers: 10000, post_days: 14, count_days: 14, reward_months: 3, consolation_months: 1 } } });
      });
    }
    const intro = steps[0] === 'intro';
    await page.goto(`${BASE}/m/${to}${intro ? '#intro' : ''}`, { waitUntil: 'domcontentloaded' });
    // The opening, once its words are in. Without reduced motion it would move on.
    if (intro) await page.getByText('Where brands and creators').waitFor({ timeout: 8000 }).then(() => page.waitForTimeout(250));
    else {
      await page.waitForLoadState('networkidle', { timeout: 9000 }).catch(() => {});
      // Grey bars are a screen still loading; its words come after.
      await page.waitForFunction(() => document.body.innerText.trim().length > 60, null, { timeout: 12_000 }).catch(() => {});
      await page.waitForTimeout(1500);
      for (const st of steps) {
        const ok = await step(page, st).then(() => true, (e) => { note.push(`STEP ${st}: ${e.message.split('\n')[0].slice(0, 90)}`); });
        if (!ok) break;
      }
      await page.waitForTimeout(500);
    }
    const own = (v) => [v.startsWith('p-') ? `b${v}` : `b-${v}`].find((x) => IDS.has(x)) ?? v;
    const table = LINKS.map(([re, v, brand]) => [re.source, role === 'brand' ? brand ?? own(v) : v]);
    for (const [, v] of table) if (v !== 'back' && !IDS.has(v)) note.push(`LINK to nothing: ${v}`);
    const out = await page.evaluate(draw, { links, table });
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${id}.jpg`, type: 'jpeg', quality: 60 });
    for (const [g, r] of out.rules) css.set(`${g}|${localise(r)}`, g);
    const title = FLOWS.flatMap((f) => f.screens).find((x) => x[0] === id)[1];
    fs.writeFileSync(path.join(OUT, 'screens', `${id}.html`), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<title>${title}</title>
<link rel="stylesheet" href="../app.css">
<script src="../screen.js" defer></script>
</head>
<body>
${lines(rename(localise(out.html))).replaceAll(' data-frame="design-', ' src="design-')}
</body>
</html>
`);
    for (const v of Object.values(links)) if (typeof v === 'string' && v !== 'back' && !IDS.has(v)) note.push(`LINK to nothing: ${v}`);
    if (/That didn.t load|Request failed/.test(out.html)) note.push('DID NOT LOAD');
    if (out.html.replace(/<[^>]+>/g, '').trim().length < 40) note.push('BLANK');
    report.push({ id, note, loose: out.loose });
  } catch (e) { report.push({ id, note: [`FAILED ${e.message.split('\n')[0].slice(0, 160)}`], loose: [] }); }
  await page.close();
}
const all = [...queue];
await Promise.all(Array.from({ length: 7 }, async () => { while (queue.length) await capture(queue.shift()); }));
// The opening is on for a moment only, and a busy computer can miss it: once more, alone.
for (const again of all.filter(({ s }) => report.find((r) => r.id === s[0]).note.length)) {
  report.splice(report.findIndex((r) => r.id === again.s[0]), 1);
  await capture(again);
}
await browser.close();
await Promise.all(saving);

// Atomic classes: the same everywhere, so one file, kept in the order the app keeps them.
const cssFile = path.join(OUT, 'app.css');
const old = only && fs.existsSync(cssFile) ? fs.readFileSync(cssFile, 'utf8') : '';
const byGroup = new Map();
let g0 = null;
for (const line of old.split('\n')) {
  const m = line.match(/^\/\* group (\S+) \*\/$/);
  if (m) g0 = m[1]; else if (g0 && line) byGroup.set(g0, (byGroup.get(g0) ?? new Set()).add(line));
}
for (const [k, g] of css) byGroup.set(g, (byGroup.get(g) ?? new Set()).add(k.slice(g.length + 1).replace(/\s*\n\s*/g, ' ').replaceAll('"../art', '"art')));
const order = [...byGroup.keys()].sort((a, b) => Number(a) - Number(b));
fs.writeFileSync(cssFile, `/* The app's own styles, written by scripts/capture-prototype.mjs. One class does one thing. */
html, body { margin: 0; height: 100%; overflow: hidden; overscroll-behavior: none; background: #fff; }
body { position: relative; display: flex; flex-direction: column; -webkit-text-size-adjust: 100%; -webkit-font-smoothing: antialiased; }
body > div { flex: 1 1 100%; min-height: 0; display: flex; }
* { scrollbar-width: none; -webkit-tap-highlight-color: transparent; }
input { min-width: 0; }
textarea { field-sizing: content; }
[data-go] { cursor: pointer; }
${order.map((g) => `/* group ${g} */\n${[...byGroup.get(g)].join('\n')}`).join('\n')}
`);
fs.writeFileSync(path.join(OUT, 'flows.js'), `// Written by scripts/capture-prototype.mjs from scripts/prototype-screens.mjs.\nwindow.FLOWS = ${JSON.stringify(FLOWS.map((f) => ({ id: f.id, name: f.name, role: f.role, section: f.section, screens: f.screens.map(([id, title, , where]) => ({ id, title, path: `/${where.replace(/\?.*/, '')}` })) })), null, 1)};\n`);
for (const r of report) if (r.note.length || process.env.LOOSE) console.log(r.id, r.note.join(' ; '), process.env.LOOSE ? `\n     ${r.loose.join(' | ')}` : '');
console.log(`${report.length} screens, ${report.filter((r) => r.note.length).length} with notes, ${files.size} pictures and fonts`);
