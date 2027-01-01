/**
 * Loaded into the local web server by verify-224 (NODE_OPTIONS=--import=…): answers the
 * reel lookup from a file instead of asking Instagram. { "<code>": { …answer } | "gone" }.
 * The two posts the server uses to see if Instagram answers are "known"; anything not in
 * the file gets a 500, which must never count as gone.
 */
import { readFileSync } from 'node:fs';
const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input?.url ?? input);
  if (!url.startsWith('https://www.instagram.com/api/v1/oembed/')) return real(input, init);
  const code = /reel\/([^/]+)\//.exec(decodeURIComponent(url))?.[1];
  const all = JSON.parse(readFileSync(process.env.FAKE_INSTAGRAM, 'utf8'));
  const a = ['BsOGulcndj-', 'CmUv48DLvxd'].includes(code) ? all.known : all[code];
  if (a === 'gone') return Response.json({ message: 'No Media Match', status: 'fail' }, { status: 404 });
  return a ? Response.json(a) : new Response('down', { status: 500 });
};
