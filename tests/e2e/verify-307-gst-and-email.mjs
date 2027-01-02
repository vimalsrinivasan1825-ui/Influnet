#!/usr/bin/env node
/**
 * Migration 307 on a real server: GST in the Pro price, the email a creator agrees to
 * show, and the two dashboard counts being closed to everybody else. Opens no payment.
 *
 *   E2E_BASE_URL=https://dev.influnet.io node --env-file=apps/web/.env.local tests/e2e/verify-307-gst-and-email.mjs
 */
import { createClient } from '@supabase/supabase-js';
import { Actor } from './lib/actor.mjs';
import { sb } from './lib/db.mjs';
import { CREATORS } from './lib/personas.mjs';

const BASE = process.env.E2E_BASE_URL;
let bad = 0;
const check = (name, ok, got) => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  got ${JSON.stringify(got)?.slice(0, 400)}`}`); };
const me = CREATORS[0];
const creator = new Actor(me);
await creator.signIn();
const { username } = (await sb.from('influencer_profiles').select('username').eq('user_id', creator.userId).single()).data;
const page = async () => (await fetch(`${BASE}/${username}?app=1&t=${Date.now()}`)).text();
const before = (await creator.get('/api/profile')).body?.profile?.public_email ?? null;
const EMAIL = 'hello@influnet-audit.test';
try {
  const plan = (await creator.get('/api/billing/entitlements')).body;
  if (plan?.tier === 'free' && plan.subscriptionsEnabled) {
    for (const [what, p] of [['the normal price', plan.price], ['the offer', plan.offer]]) {
      if (!p) { console.log(`SKIP  ${what}: not open`); continue; }
      check(`${what} has 18% GST in it`, p.gstPaise > 0 && p.gstPaise === Math.round((p.paise - p.gstPaise) * 0.18), p);
    }
    const old = await creator.post('/api/billing/checkout', { shown: { paise: 99900, days: 365 } });
    check('a screen that still says 999 is told, and nothing is opened', old.status === 409 && old.body?.code === 'price_changed' && old.body.paise === 117882, old);
  } else console.log('SKIP  the price: this creator is on Pro, or plans are off');

  await creator.patch('/api/profile', { public_email: null });
  check('hidden at first', !(await page()).includes('mailto:'), 'mailto on the page');
  const on = await creator.patch('/api/profile', { public_email: EMAIL });
  check('the creator switches it on', on.ok, on);
  check('a visitor who is not signed in sees it', (await page()).includes(`mailto:${EMAIL}`), 'not on the page');
  const wrong = await creator.patch('/api/profile', { public_email: 'not an address' });
  check('only an address is taken', wrong.status === 400, wrong);
  await creator.patch('/api/profile', { public_email: null });
  check('and hides it again', !(await page()).includes(EMAIL), 'still on the page');

  const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  for (const fn of ['admin_creators_by_state', 'admin_instagram_link_counts', 'pro_terms_for']) {
    const { error } = await anon.rpc(fn, fn === 'pro_terms_for' ? { p_user: creator.userId } : {});
    check(`${fn} is closed to the public key`, !!error, 'answered');
  }
  const state = await creator.get('/api/admin/insights/creators_by_state');
  check('a creator cannot read the state list', state.status === 403, state);
} finally {
  await creator.patch('/api/profile', { public_email: before });
}
console.log(bad ? `\n${bad} FAILED` : '\nALL PASSED');
process.exit(bad ? 1 : 0);
