/**
 * Dev only: a business says what it can pay and gets creators who fit (migration 309).
 * Puts the business's budget and list back. Sends no request to anybody.
 */
import { sb } from './lib/db.mjs';
import { Actor } from './lib/actor.mjs';
import { CREATORS, personaByKey } from './lib/personas.mjs';

let bad = 0;
const check = (name, ok, got) => { console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(got)?.slice(0, 400)); if (!ok) bad++; };
const URL_ = '/api/creator-suggestions';

const biz = new Actor(personaByKey('bewakoof'));
await biz.signIn();
const me = biz.userId;
const clean = async () => { for (const [t, c] of [['creator_suggestions', 'brand_id'], ['brand_budgets', 'user_id']]) await sb.from(t).delete().eq(c, me); };
const before = (await sb.from('brand_budgets').select('*').eq('user_id', me).maybeSingle()).data;
await clean();
try {
  const first = await biz.get(URL_);
  check('no budget yet: nobody is shown', first.ok && first.body.budget === null && first.body.creators.length === 0, first);
  for (const body of [{ min: null, max: 50 }, { min: 5000, max: 1000 }, { min: null, max: null }, { max: 'x' }]) {
    const r = await biz.post(URL_, body);
    check(`refuses ${JSON.stringify(body)}`, r.status === 400, r);
  }
  const wide = await biz.post(URL_, { min: null, max: 10000000 });
  const list = wide.body?.creators ?? [];
  console.log('--  ', list.length, 'people on dev:', list.map((c) => `${c.topic ?? '-'} ${c.price}`).join(', '));
  check('somebody fits, six at most', wide.ok && list.length > 0 && list.length <= 6, wide);
  const again = await biz.get(URL_);
  check('the same people next time', JSON.stringify(again.body.creators) === JSON.stringify(list), again);
  const locked = (await sb.rpc('instagram_locked_among', { p_users: list.map((c) => c.user_id) })).data;
  check('everybody has proven their Instagram', locked?.length === 0, locked);
  for (const c of list) if (!(await sb.rpc('has_verified_instagram_ownership', { p_user_id: c.user_id })).data) check(`proven: ${c.username}`, false);

  if (list.length) {
    const gone = await biz.del(`${URL_}?creator=${list[0].user_id}`);
    check('X: they are gone', gone.ok && !gone.body.creators.some((c) => c.user_id === list[0].user_id), gone);
    check('X: and stay gone', !(await biz.get(URL_)).body.creators.some((c) => c.user_id === list[0].user_id));
  }
  const small = await biz.post(URL_, { min: 1000, max: 3000 });
  check('a range: every price fits it', small.ok && small.body.creators.every((c) => (c.price >= 500 && c.price <= 3000) || c.over), small);

  const maya = new Actor(CREATORS[2]);
  await maya.signIn();
  check('a creator may not ask', (await maya.get(URL_)).status === 403);
  // Straight to the database with their own login, past our server.
  const direct = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/brand_budgets?select=*`, { headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, authorization: `Bearer ${biz.token ?? biz.accessToken ?? ''}` } });
  check('nobody reads budgets past our server', direct.status >= 400, direct.status);
} finally {
  await clean();
  if (before) await sb.from('brand_budgets').insert(before);
}
console.log(bad ? `${bad} FAILED` : 'ALL PASSED');
process.exit(bad ? 1 : 0);
