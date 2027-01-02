/**
 * Live proof of the creator invite (migration 303): search finds nobody, invite, the
 * creator proves that Instagram, both sides get what was promised. Puts everything back.
 * Proving is written straight to the claims table: the real check reads Instagram.
 *
 *   E2E_BASE_URL=https://dev.influnet.io node --env-file=<dev env> tests/e2e/verify-303-brand-invites.mjs
 */
import { Actor } from './lib/actor.mjs';
import { sb } from './lib/db.mjs';
import { BUSINESSES, CREATORS } from './lib/personas.mjs';

const biz = new Actor(BUSINESSES[0]);
const rival = new Actor(BUSINESSES[1]);
const creator = new Actor(CREATORS[2]);
for (const a of [biz, rival, creator]) await a.signIn();
const handle = `inv.test.${Date.now().toString(36)}`;
let bad = 0;
const check = (name, ok, got) => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  got ${JSON.stringify(got)}`}`); };
const one = async (q) => { const { data, error } = await q; if (error) throw error; return data; };

const starsBefore = await one(sb.from('creator_stars').select('id').eq('user_id', creator.userId).eq('dedupe_key', 'setup:brand_invite'));
try {
  const look = await biz.get(`/api/discover?q=${encodeURIComponent('@' + handle.toUpperCase())}`);
  check('a search that finds nobody offers the invite', look.body?.invite?.handle === handle, look.body);
  const asCreator = await creator.get(`/api/discover?q=${handle}`);
  check('a creator is offered none', !asCreator.body?.invite, asCreator.body);
  check('a sentence offers none', !(await biz.get('/api/discover?q=priya%20from%20chennai')).body?.invite);

  const made = await biz.post('/api/brand-invites', { q: `https://instagram.com/${handle}` });
  const url = made.body?.invite?.url;
  check('the invite is made', made.status === 200 && /\/join\/[a-z0-9]{10}$/.test(url ?? ''), made.body);
  const again = await biz.post('/api/brand-invites', { q: handle });
  check('asking again answers the same link', again.body?.invite?.url === url, again.body);
  check('a creator cannot invite', (await creator.post('/api/brand-invites', { q: handle })).status === 403);
  check('no name, no invite', (await biz.post('/api/brand-invites', { q: 'two words' })).status === 400);
  const direct = await biz.client.from('brand_invites').select('id').limit(1);
  check('the table is closed to a signed-in client', !!direct.error, direct);
  const others = await rival.get('/api/brand-invites');
  check('another business does not see it', others.status === 200 && !others.body.invites.some((i) => i.handle === handle), others.body);

  const page = await fetch(url);
  const html = await page.text();
  check('the page names the Instagram', page.status === 200 && html.includes(handle), page.status);
  check('a wrong code is not found', (await fetch(url.replace(/[a-z0-9]{10}$/, 'zzzzzzzzzz'))).status === 404);

  const before = (await biz.get('/api/brand-invites')).body.stars;
  await one(sb.from('social_account_claims').insert({ user_id: creator.userId, platform: 'instagram', handle, code: 'e2e', expires_at: new Date(Date.now() + 9e5).toISOString(), status: 'verified' }));
  const after = (await biz.get('/api/brand-invites')).body;
  const mine = after.invites.find((i) => i.handle === handle);
  check('proving it joins them', mine?.creator?.user_id === creator.userId, mine);
  check('the business gets 10 stars', after.stars === before + 10, { before, after: after.stars });
  const star = await one(sb.from('creator_stars').select('points, detail').eq('user_id', creator.userId).eq('dedupe_key', 'setup:brand_invite'));
  check('the creator gets 10 stars once', star.length === 1 && star[0].points === 10, star);
} finally {
  await sb.from('brand_invites').delete().eq('handle', handle);
  await sb.from('social_account_claims').delete().eq('handle', handle);
  if (!starsBefore.length) await sb.from('creator_stars').delete().eq('user_id', creator.userId).eq('dedupe_key', 'setup:brand_invite');
}
console.log(bad ? `\n${bad} FAILED` : '\nALL PASSED');
process.exit(bad ? 1 : 0);
