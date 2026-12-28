/**
 * Live proof that Find creator answers to an Influnet username, a proven
 * Instagram name and a link to either, and to nothing else.
 * Signs in only; never opens a profile, so no creator sees a view.
 *
 *   IG_NAME=<proven name> IG_OWNER=<its Influnet username> \
 *   E2E_BASE_URL=… node --env-file=apps/web/.env.local tests/e2e/verify-creator-lookup.mjs
 */
import { Actor } from './lib/actor.mjs';
import { BUSINESSES, CREATORS } from './lib/personas.mjs';

const { IG_NAME, IG_OWNER } = process.env;
if (!IG_NAME || !IG_OWNER) throw new Error('Set IG_NAME and IG_OWNER');
const biz = new Actor(BUSINESSES.find((b) => b.key === 'mamaearth'));
const persona = CREATORS.find((c) => c.key === 'sourav');
await biz.signIn();

let bad = 0;
async function check(q, want) {
  const res = await biz.get(`/api/discover?q=${encodeURIComponent(q)}`);
  const got = (res.body?.results ?? []).map((r) => `${r.username}:${r.matched_by}`).join(',');
  const ok = res.status === 200 && got === want;
  if (!ok) bad++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${q}  ->  ${got || 'nobody'}${ok ? '' : `  (wanted ${want || 'nobody'}, status ${res.status})`}`);
}

for (const q of [IG_NAME, `@${IG_NAME.toUpperCase()}`, `https://www.instagram.com/${IG_NAME}/?igsh=x`, `instagram.com/${IG_NAME}`]) {
  await check(q, `${IG_OWNER}:instagram`);
}
for (const q of [IG_OWNER, `@${IG_OWNER}`, `https://influnet.io/${IG_OWNER}`]) await check(q, `${IG_OWNER}:username`);
await check(persona.username, `${persona.username}:username`);
await check(IG_NAME.slice(0, -2), '');
await check(`https://instagram.com/${IG_OWNER}`, '');
await check(`https://instagram.com/p/${IG_NAME}`, '');
await check(persona.name, '');
const byId = await biz.get('/api/discover?niche=Lifestyle');
if (byId.body?.results?.length !== 0) bad++, console.log('FAIL  filters alone returned people');

console.log(bad ? `\n${bad} FAILED` : '\nALL PASSED');
process.exit(bad ? 1 : 0);
