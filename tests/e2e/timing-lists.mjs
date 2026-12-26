// How long the Messages, Requests and Home reads take for two audit accounts.
//   E2E_BASE_URL=https://dev.influnet.io node --env-file=apps/web/.env.local tests/e2e/timing-lists.mjs
// Read-only. Paced to stay under the list rate limits.
import { Actor, BASE_URL } from './lib/actor.mjs';
import { CREATORS, BUSINESSES } from './lib/personas.mjs';

const RUNS = Number(process.env.RUNS || 8);
const people = [CREATORS.find((p) => p.key === 'sourav'), BUSINESSES.find((p) => p.key === 'mamaearth')];
const paths = ['/api/conversations', '/api/collabs', '/api/home'];
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

console.log(BASE_URL);
for (const p of people) {
  const a = new Actor(p);
  await a.signIn();
  for (const path of paths) {
    const ms = [];
    let last;
    for (let i = 0; i < RUNS + 1; i++) {
      last = await a.get(path, { headers: { 'Cache-Control': 'no-cache' } });
      if (i > 0) ms.push(a.log.at(-1).ms); // the first call pays for the connection
      await new Promise((r) => setTimeout(r, 400));
    }
    const rows = last.body?.conversations?.length ?? last.body?.collabs?.length ?? '';
    console.log(`${p.key.padEnd(10)} ${path.padEnd(20)} ${last.status}  median ${median(ms)} ms  worst ${Math.max(...ms)} ms  rows ${rows}`);
  }
}
