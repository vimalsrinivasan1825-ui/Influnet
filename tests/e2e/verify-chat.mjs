#!/usr/bin/env node
/**
 * Chat on the web, as two test accounts in a real browser: opens at the newest
 * message, opens again without "Connecting", works from the saved copy, takes a
 * pasted and a dropped image, and turns a link into a link.
 *
 *   node --env-file=apps/web/.env.local tests/e2e/verify-chat.mjs [http://localhost:3000]
 */
import fs from 'node:fs';
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
import { StreamChat } from 'stream-chat';
import { AUDIT_PASSWORD, BUSINESSES, CREATORS } from './lib/personas.mjs';

const BASE = process.argv[2] ?? 'http://localhost:3000';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(BASE)) throw new Error('Local servers only');
const OUT = new URL('./results/chat/', import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ref = new URL(url).hostname.split('.')[0];
async function signIn(email) {
  const sb = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { data, error } = await sb.auth.signInWithPassword({ email, password: AUDIT_PASSWORD });
  if (error) throw error;
  return { sb, session: data.session, id: data.user.id };
}
const results = [];
const check = (name, ok, seen = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${seen === '' ? '' : `  [${seen}]`}`);
};

// This brand has two chats, one of them with a test creator.
const BRAND = BUSINESSES.find((b) => b.key === 'plum');
const me = await signIn(BRAND.email);
const list = await fetch(`${BASE}/api/conversations?limit=30`, { headers: { Authorization: `Bearer ${me.session.access_token}` } }).then((r) => r.json());
const chats = (list.conversations ?? []).filter((c) => c.participants?.some((p) => p.user_id !== me.id));
if (chats.length < 2) throw new Error(`Need two conversations for ${BRAND.email}, found ${chats.length}. Run seed-ui-demo.mjs.`);
const otherOf = (c) => c.participants.find((p) => p.user_id !== me.id);
// Only the chat between two test accounts is ever written to; the other person
// may be real. B is opened and nothing more.
const A = chats.find((c) => CREATORS.some((p) => p.name === otherOf(c).profile?.name));
if (!A) throw new Error('No chat with a test creator');
const B = chats.find((c) => c !== A);

// A long thread, so "opens at the newest message" means something.
const server = StreamChat.getInstance(process.env.STREAM_API_KEY, process.env.STREAM_API_SECRET);
for (const c of [A]) {
  const members = [me.id, otherOf(c).user_id];
  await server.upsertUsers(members.map((id) => ({ id })));
  const ch = server.channel('messaging', `conv_${c.id}`, { members, created_by_id: me.id });
  await ch.create();
  const have = (await ch.query({ messages: { limit: 60 } })).messages.length;
  for (let i = have; i < 60; i++) {
    await ch.sendMessage({ text: `Test message ${i + 1}. ${i % 4 === 0 ? 'A longer one, so that the bubbles are different heights and the list has to measure them. '.repeat(2) : ''}`, user_id: members[i % 2] }, { skip_push: true });
  }
}

const browser = await chromium.launch({ headless: true, channel: 'chrome' });
const ctx = await browser.newContext({ viewport: { width: 1366, height: 820 } });
const value = `base64-${Buffer.from(JSON.stringify(me.session)).toString('base64url')}`;
const parts = value.match(/.{1,3180}/g);
await ctx.addCookies(parts.map((v, i) => ({ name: `sb-${ref}-auth-token${parts.length > 1 ? `.${i}` : ''}`, value: v, url: BASE })));
const page = await ctx.newPage();
page.setDefaultTimeout(8000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message.slice(0, 300)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));

const LIST = '.str-chat__message-list, .str-chat__main-panel-inner';
/**
 * Every frame until a second after the chat has painted: how far from the end,
 * is a waiting text up, and is the other chat's thread still on screen.
 */
const record = (name) => page.evaluate(([sel, name]) => {
  const t0 = performance.now();
  const log = (window.__chat = []);
  const before = document.querySelector('.str-chat__message');
  let painted = 0;
  window.__chatDone = false;
  // The message lands after the frame is drawn, so this sees what a person saw.
  const afterPaint = (fn) => requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = fn; c.port2.postMessage(0); });
  const tick = () => {
    const now = performance.now() - t0;
    const el = [...document.querySelectorAll(sel)].find((e) => e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY));
    const n = document.querySelectorAll('.str-chat__message').length;
    const stale = !!before && before.isConnected;
    const wait = /Connecting|Loading conversation/.test(document.querySelector('.str-chat')?.innerText ?? '');
    if (el && !el.__id) el.__id = ++window.__lists || (window.__lists = 1);
    log.push({ list: el?.__id, kids: el?.children.length, h: el?.clientHeight, sh: el?.scrollHeight, t: Math.round(now), gap: el && !stale ? Math.round(el.scrollHeight - el.clientHeight - el.scrollTop) : null, n: stale ? 0 : n, stale, wait });
    if (n && !stale && !painted) painted = now;
    if (now < 15000 && !(painted && now > painted + 1000)) afterPaint(tick);
    else window.__chatDone = true;
  };
  tick();
}, [LIST, name]);
const open = async (c) => {
  await record();
  await page.locator(`[data-chat="${c.id}"]`).click();
  await page.waitForFunction(() => window.__chatDone, null, { timeout: 20_000 });
  const log = await page.evaluate(() => window.__chat);
  const painted = log.filter((f) => f.gap !== null && f.n > 0);
  return { firstAt: log.find((f) => f.n > 0)?.t ?? null, worst: Math.max(0, ...painted.map((f) => f.gap)), offFrames: painted.filter((f) => f.gap > 40).length, end: painted.at(-1)?.gap ?? null, waited: log.filter((f) => f.wait).length, staleMs: log.findLast((f) => f.stale)?.t ?? 0 };
};

await page.goto(`${BASE}/dashboard/messages`, { waitUntil: 'domcontentloaded', timeout: 40_000 });
await page.getByText('Messages', { exact: true }).last().waitFor();
await page.locator('[data-chat]').first().waitFor({ timeout: 40_000 });
if (process.argv.includes('--open-only')) {
  // Where the thread sat, frame by frame, on a few cold opens. Sends nothing.
  for (let i = 0; i < 4; i++) {
    if (i) { await page.reload({ waitUntil: 'domcontentloaded' }); await page.locator('[data-chat]').first().waitFor({ timeout: 40_000 }); }
    const r = await open(A);
    const log = await page.evaluate(() => window.__chat);
    console.log(JSON.stringify(r), JSON.stringify(log.filter((f, n) => f.n && (f.list !== log[n - 1]?.list || f.h !== log[n - 1]?.h || f.gap !== log[n - 1]?.gap))));
  }
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'tests/e2e/results/chat/card.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'tests/e2e/results/chat/phone.png' });
  await browser.close();
  process.exit(0);
}
console.log('chats:', otherOf(A).profile?.name, '|', otherOf(B).profile?.name);
const a1 = await open(A); console.log('open A, first time', JSON.stringify(a1));
const b1 = await open(B); console.log('open B, first time', JSON.stringify(b1));
const a2 = await open(A); console.log('open A again      ', JSON.stringify(a2));
// A real wheel: Stream stops following on that, not on a scroll from code.
const topOf = () => page.locator('.str-chat__message-list').evaluate((e) => e.scrollTop);
await page.locator('.str-chat__message-list').hover();
await page.mouse.wheel(0, -400); await page.waitForTimeout(300);
const readFrom = await topOf();
const size = page.viewportSize();
await page.setViewportSize({ ...size, height: size.height - 90 }); await page.waitForTimeout(400);
await page.setViewportSize(size); await page.waitForTimeout(400);
const readUp = Math.abs((await topOf()) - readFrom);
await page.mouse.wheel(0, 5000); await page.waitForTimeout(200);
check('a reader further up is left there', readUp < 5, `moved ${Math.round(readUp)}px`);
check('opens at the newest message', a1.end !== null && a1.end <= 40 && (b1.end ?? 0) <= 40 && a2.end <= 40, `${a1.end}/${b1.end}/${a2.end}px from the end`);
check('never shows an older place first', a1.offFrames + b1.offFrames + a2.offFrames === 0, `${a1.offFrames}/${b1.offFrames}/${a2.offFrames} frames`);
check('never leaves the last chat on screen', b1.staleMs < 300 && a2.staleMs < 300, `${b1.staleMs}/${a2.staleMs}ms`);
check('a chat opened before is there at once', a2.firstAt !== null && a2.firstAt < 500 && a2.waited === 0, `${a2.firstAt}ms, ${a2.waited} waiting frames`);
await page.screenshot({ path: `${OUT}open.png` });

// Paste and drop.
const png = 'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAXklEQVR42u3PQQ0AAAgDsblBI0ZRhgw+pMkJaKrzuQABAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBgWsLf6yBTmgE3TkAAAAASUVORK5CYII=';
const send = (type, sel, extra) => page.evaluate(async ([type, sel, png, extra]) => {
  const dt = new DataTransfer();
  dt.items.add(new File([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], 'shot.png', { type: 'image/png' }));
  for (const [k, v] of Object.entries(extra ?? {})) dt.setData(k, v);
  const el = document.querySelector(sel);
  for (const t of type === 'paste' ? ['paste'] : ['dragenter', 'dragover', 'drop']) {
    el.dispatchEvent(type === 'paste' ? new ClipboardEvent(t, { clipboardData: dt, bubbles: true, cancelable: true }) : new DragEvent(t, { dataTransfer: dt, bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 150)); // a real drag takes time
  }
}, [type, sel, png, extra]);
const previews = () => page.locator('.str-chat__attachment-preview-list img, .str-chat__attachment-preview-media').count();
const attached = () => page.waitForFunction(() => document.querySelector('.str-chat__attachment-preview-list img, .str-chat__attachment-preview-media'), null, { timeout: 6000 }).then(() => true, () => false);
const clear = async () => {
  for (let i = 0; i < 5; i++) { const x = page.locator('[data-testid="file-preview-item-delete-button"], .str-chat__attachment-preview__remove-button, .str-chat__attachment-preview-delete').first(); if (!(await x.count())) break; await x.click({ force: true }).catch(() => {}); await page.waitForTimeout(200); }
};
await page.locator('textarea.str-chat__message-textarea').last().click();
await send('paste', 'textarea.str-chat__message-textarea'); 
check('a pasted image is attached', (await attached()));
await page.screenshot({ path: `${OUT}paste.png` });
await clear();
await send('paste', 'textarea.str-chat__message-textarea', { 'text/plain': 'shot.png' }); 
check('an image file copied in Finder is attached, not its name', (await attached()) && (await page.locator('textarea.str-chat__message-textarea').last().inputValue()) === '', await page.locator('textarea.str-chat__message-textarea').last().inputValue());
await clear();
await page.locator('textarea.str-chat__message-textarea').last().fill('');
await send('drop', '.str-chat__message'); 
check('an image dropped on the messages is attached', (await attached()));
await page.screenshot({ path: `${OUT}drop.png` });
if (await previews()) { await page.getByTestId('send-button').click(); await page.waitForTimeout(4000); }
await clear();

// Links.
await page.locator('textarea.str-chat__message-textarea').last().fill('');
await page.locator('textarea.str-chat__message-textarea').last().pressSequentially('see www.example.com/a and https://example.com/b?x=1');
await page.keyboard.press('Enter'); await page.locator('.str-chat__message', { hasText: 'www.example.com/a' }).last().waitFor({ timeout: 8000 }).catch(() => {});
const hrefs = await page.locator('.str-chat__message').last().locator('a[href]').evaluateAll((as) => as.map((a) => `${a.getAttribute('href')} ${a.target}`));
check('links in a message can be clicked', hrefs.some((h) => h.includes('example.com/a')) && hrefs.some((h) => h.includes('example.com/b?x=1')), hrefs.join(', '));
await page.screenshot({ path: `${OUT}links.png` });

// A full reload, with chat's servers unreachable: the saved copy must show.
if (process.env.OFFLINE !== '0') {
  await ctx.route(/stream-io-api\.com|\/api\/stream\//, (r) => r.abort());
  await page.goto(`${BASE}/dashboard/messages?conv=${A.id}`, { waitUntil: 'domcontentloaded', timeout: 40_000 });
  await page.getByText(/Test message \d+/).last().waitFor({ timeout: 12_000 }).then(() => check('the saved copy shows with no connection', true), () => check('the saved copy shows with no connection', false));
  await page.screenshot({ path: `${OUT}offline.png` });
}
console.log('page errors:', [...new Set(errors)].slice(0, 8));
await browser.close();
const failed = results.filter((r) => !r).length;
console.log(failed ? `${failed} FAILED` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
