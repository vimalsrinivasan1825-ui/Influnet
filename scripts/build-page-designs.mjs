/**
 * Packs the public page designs for the app (their styles, their movement and the
 * example creator's pictures, as one file the preview can show without a server)
 * and for the website (the same page styles, limited to one wrapper, and small
 * copies of our own pictures).
 *
 *   node scripts/build-page-designs.mjs
 *
 * Run it after changing docs/design/mobile-v3/{folio*,pages}.{css,js} or niches/*.css.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'docs/design/mobile-v3');
const read = (f) => fs.readFileSync(path.join(src, f), 'utf8');
const squash = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\n\s*/g, '\n').replace(/\n+/g, '\n').trim();
const CSS = { folio: 'folio.css', gallery: 'folio-gallery.css', story: 'folio-story.css', page: 'pages.css' };
const JS = { scroll: 'folio-scroll.js', folio: 'folio.js', gallery: 'folio-gallery.js', story: 'folio-story.js', page: 'pages-screen.js' };
/** The topic designs: what they share, then one file each. */
const NICHES = Object.fromEntries(fs.readdirSync(path.join(src, 'niches')).filter((f) => f.endsWith('.css')).sort().map((f) => [f.slice(0, -4), squash(read(`niches/${f}`))]));
const pictures = {};
for (const k of ['arjun-dp', 'cv1', 'cv2', 'cv3', 'cv4', 'cv5', 'cv6', 'rl2']) {
  const buf = await sharp(path.join(src, 'img', k.endsWith('-dp') ? `pages/${k}.jpg` : `${k}.jpg`)).resize({ width: 480, withoutEnlargement: true }).webp({ quality: 66 }).toBuffer();
  pictures[k] = `data:image/webp;base64,${buf.toString('base64')}`;
}
const out = `// Written by scripts/build-page-designs.mjs from docs/design/mobile-v3. Do not edit.
/* eslint-disable */
export const CSS: Record<string, string> = ${JSON.stringify(Object.fromEntries(Object.entries(CSS).map(([k, f]) => [k, squash(read(f))])), null, 1)};
/** One per topic design, and _base, which goes before each. */
export const NICHE_CSS: Record<string, string> = ${JSON.stringify(NICHES, null, 1)};
export const JS: Record<string, string> = ${JSON.stringify(Object.fromEntries(Object.entries(JS).map(([k, f]) => [k, read(f)])), null, 1)};
export const PICTURES: Record<string, string> = ${JSON.stringify(pictures, null, 1)};
`;
fs.writeFileSync(path.join(root, 'apps/mobile/lib/page-designs/runtime.ts'), out);
console.log(`${Math.round(out.length / 1024)} KB`);

// ── The website ────────────────────────────────────────────────────────────
const web = path.join(root, 'apps/web/src/components/public-profile/design');

/** The part of pages.css a public page uses, every rule limited to the wrapper. */
function scope(css) {
  let out = '', at = 0;
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  while (at < text.length) {
    const open = text.indexOf('{', at);
    if (open < 0) break;
    const head = text.slice(at, open).trim();
    let depth = 1, end = open + 1;
    for (; end < text.length && depth; end++) depth += text[end] === '{' ? 1 : text[end] === '}' ? -1 : 0;
    const body = text.slice(open + 1, end - 1);
    if (/^@(media|supports)/.test(head)) out += `${head}{${scope(body)}}\n`;
    // Names, not selectors: nothing to limit.
    else if (head.startsWith('@keyframes')) out += `${head}{${body}}\n`;
    else if (head.startsWith('@')) throw new Error(`cannot limit ${head}`);
    else out += `${head.split(/,(?![^(]*\))/).map((s) => `.ipd ${s.trim()}`).join(',')}{${body}}\n`;
    at = end;
  }
  return out;
}

const pagesCss = read('pages.css');
const from = pagesCss.indexOf('/* public:start'), to = pagesCss.indexOf('/* public:end */');
if (from < 0 || to < from) throw new Error('pages.css has lost its public:start / public:end marks');
const base = `.ipd{font:500 15px/1.45 var(--ipd-sans),system-ui,sans-serif;color:#111114;text-align:left;color-scheme:only light;-webkit-font-smoothing:antialiased;-webkit-tap-highlight-color:transparent}
.ipd *{box-sizing:border-box;margin:0;padding:0;scrollbar-width:none}
.ipd button{font:inherit;color:inherit;background:none;border:0;cursor:pointer}
.ipd button:focus-visible,.ipd a:focus-visible{outline:2px solid #DB0A7B;outline-offset:2px}
.ipd img{display:block;max-width:100%}
.ipd svg{flex:none;display:block}
.ipd h1,.ipd h2,.ipd h3{letter-spacing:-.02em;line-height:1.2;text-wrap:balance}
.ipd [hidden]{display:none!important}
.ipd .pp{min-height:100svh}
`;
/** The same start without the heading rule: each topic design sets its own. */
const nicheBase = base.split('\n').filter((l) => !/^\.ipd h1|^\.ipd \.pp/.test(l)).join('\n');
const sheet = (base + scope(squash(pagesCss.slice(from, to))))
  .replace(/'Plus Jakarta Sans'/g, 'var(--ipd-sans)')
  .replace(/'Bodoni Moda'/g, 'var(--ipd-serif)')
  .replace(/'Archivo'/g, 'var(--ipd-wide)')
  .replace(/'Young Serif'/g, 'var(--ipd-slab)');
fs.mkdirSync(path.join(web, 'art'), { recursive: true });
fs.writeFileSync(path.join(web, 'design-css.ts'), `// Written by scripts/build-page-designs.mjs from docs/design/mobile-v3/pages.css. Do not edit.
/* eslint-disable */
export const DESIGN_CSS = ${JSON.stringify(sheet)};
`);
fs.writeFileSync(path.join(web, 'niche-css.ts'), `// Written by scripts/build-page-designs.mjs from docs/design/mobile-v3/niches. Do not edit.
/* eslint-disable */
/** Goes before the one the page uses. */
export const NICHE_BASE_CSS = ${JSON.stringify(nicheBase + scope(NICHES._base))};
export const NICHE_CSS: Record<string, string> = ${JSON.stringify(Object.fromEntries(Object.entries(NICHES).filter(([k]) => k !== '_base').map(([k, css]) => [k, scope(css)])), null, 1)};
`);

// Our own pictures, at the size a design draws them: the originals are up to 600 KB.
const pub = path.join(root, 'apps/web/public');
const small = async (from, name, width) => sharp(path.join(pub, from)).resize({ width, height: width, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toFile(path.join(web, 'art', `${name}.webp`));
for (const f of fs.readdirSync(path.join(pub, 'level-up'))) if (f.endsWith('.webp')) await small(`level-up/${f}`, f.replace('.webp', ''), f === 'star.webp' ? 64 : 160);
await small('instagram-logo.png', 'instagram', 64);
await small('youtube-logo.png', 'youtube', 64);
await small('facebook-logo.png', 'facebook', 64);
await small('X-logo.png', 'x', 64);
await small('influet_logo.png', 'logo', 64);
