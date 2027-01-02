/**
 * Dev only: a business finds a test account when `test_accounts_mixed` is on (308), hears why
 * a creator who has not verified Instagram cannot be asked yet, and Home's steps move on.
 * Marks one made-up creator as a test account
 * for a moment and puts it back. Sends nothing to anybody.
 */
import { sb } from './lib/db.mjs';
import { Actor } from './lib/actor.mjs';
import { CREATORS, personaByKey } from './lib/personas.mjs';

let bad = 0;
const check = (name, ok, got) => { console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(got)?.slice(0, 300)); if (!ok) bad++; };

const biz = new Actor(personaByKey('bewakoof'));
await biz.signIn();
const find = (q) => biz.get(`/api/discover?q=${encodeURIComponent(q)}`);

const flag = await sb.from('feature_flags').select('enabled').eq('key', 'test_accounts_mixed').maybeSingle();
check('the switch exists and is on for dev', flag.data?.enabled === true, flag);

const maya = new Actor(CREATORS[2]);
await maya.signIn();
const { data: page } = await sb.from('influencer_profiles').select('username').eq('user_id', maya.userId).single();
const was = (await sb.from('profiles').select('is_test_user').eq('id', maya.userId).single()).data.is_test_user;
try {
  const marked = await sb.from('profiles').update({ is_test_user: true }).eq('id', maya.userId).select('is_test_user').single();
  check('the made-up creator is a test account now', marked.data?.is_test_user === true, marked);
  const r = await find(page.username);
  check('a test creator is found by username', r.body?.results?.some((x) => x.user_id === maya.userId), r);
  const line = await sb.rpc('crosses_test_boundary', { a: biz.userId, b: maya.userId });
  check('and the database would take a request', line.data === false, line);
} finally {
  await sb.from('profiles').update({ is_test_user: was }).eq('id', maya.userId);
}

const people = (await sb.from('influencer_profiles').select('user_id, username').limit(500)).data;
const locked = (await sb.rpc('instagram_locked_among', { p_users: people.map((p) => p.user_id) })).data.map((r) => r.instagram_locked_among ?? r);
const one = people.find((p) => locked.includes(p.user_id) && p.username);
if (one) {
  const r = await find(one.username);
  check('a creator who is not verified yet: says so', r.body?.not_ready === true && !r.body.results.length && !r.body.invite, r);
} else console.log('--   nobody is locked on dev, not checked');
const none = await find('zz.nobody.zz1');
check('nobody by that name: an invite', none.body?.invite?.handle === 'zz.nobody.zz1' && !none.body.not_ready, none);

const came = await biz.get('/api/brand-source');
check('Home hears about the latest request', came.ok && 'request' in came.body, came);

console.log(bad ? `${bad} FAILED` : 'ALL PASSED');
process.exit(bad ? 1 : 0);
