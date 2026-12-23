/**
 * Live proof, against a deployed app (E2E_BASE_URL), that the launch-scale work (214)
 * answers correctly and quickly, and how it holds up under light concurrency.
 *
 * GET only. Signs in as existing personas; seeds nothing, notifies nobody.
 * LOAD=1 adds a short burst (40 requests in flight, 400 total).
 */
import { Actor, BASE_URL } from './lib/actor.mjs';
import { CREATORS, BUSINESSES } from './lib/personas.mjs';

const biz = new Actor(BUSINESSES.find((b) => b.key === 'mamaearth'));
const creator = new Actor(CREATORS.find((c) => c.key === 'sourav'));
await biz.signIn();
await creator.signIn();

let bad = 0;
const t = (name, ok, detail = '') => {
  if (!ok) bad++;
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` (${detail})` : ''}`);
};
const pct = (xs, p) => xs.toSorted((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))];

async function time(label, fn, n = 8) {
  await fn();
  const ms = [];
  let last;
  for (let i = 0; i < n; i++) {
    const s = performance.now();
    last = await fn();
    ms.push(performance.now() - s);
  }
  console.log(`  ${label}: median ${Math.round(pct(ms, 0.5))} ms, slowest ${Math.round(Math.max(...ms))} ms`);
  return last;
}

for (const a of [creator, biz]) {
  console.log(`\n${a === creator ? 'creator' : 'business'}`);
  const home = await time('/api/home', () => a.get('/api/home'));
  t('home answers 200', home.status === 200, `status ${home.status}`);
  t('home has counts, series and money', !!home.body?.counts && !!home.body?.series && 'money' in (home.body ?? {}));
  t('30-day views series', (home.body?.series?.profile_views?.length ?? 0) === 30);
  t('active count matches the list', home.body?.counts?.ongoing === home.body?.ongoing?.length);
  const sum = await time('/api/notifications/summary', () => a.get('/api/notifications/summary'));
  t('badge counts answer 200', sum.status === 200, `status ${sum.status}`);
}

const profile = await time('public profile', () => fetch(`${BASE_URL}/${creator.persona.username}`).then((r) => ({ status: r.status })));
t('public profile renders', profile.status === 200, `status ${profile.status}`);

const bizPage = await fetch(`${BASE_URL}/${biz.persona.username}`, { redirect: 'manual' });
t('a business link asks a signed-out visitor to log in, with one clean address',
  (await bizPage.text()).includes(`/login?next=/${biz.persona.username}"`) && !bizPage.headers.get('location'));

if (process.env.LOAD) {
  const url = `${BASE_URL}/${creator.persona.username}`;
  const ms = [];
  const codes = {};
  let left = 400;
  const start = performance.now();
  await Promise.all(Array.from({ length: 40 }, async () => {
    while (left-- > 0) {
      const s = performance.now();
      const r = await fetch(url);
      await r.arrayBuffer();
      ms.push(performance.now() - s);
      codes[r.status] = (codes[r.status] ?? 0) + 1;
    }
  }));
  const secs = (performance.now() - start) / 1000;
  console.log(`\nburst: ${ms.length} profile pages, ${Math.round(ms.length / secs)}/s, median ${Math.round(pct(ms, 0.5))} ms, p95 ${Math.round(pct(ms, 0.95))} ms, statuses ${JSON.stringify(codes)}`);
}

console.log(bad ? `\n${bad} FAILED` : '\nall passed');
process.exit(bad ? 1 : 0);
