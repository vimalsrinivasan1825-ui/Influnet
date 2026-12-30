/**
 * Packs the public page designs for the app: their styles, their movement and the
 * example creator's pictures, as one file the preview can show without a server.
 *
 *   node scripts/build-page-designs.mjs
 *
 * Run it after changing docs/design/mobile-v3/{folio*,pages}.{css,js}.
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
const pictures = {};
for (const k of ['arjun-dp', 'cv1', 'cv2', 'cv3', 'cv4', 'cv5', 'cv6', 'rl2']) {
  const buf = await sharp(path.join(src, 'img', k.endsWith('-dp') ? `pages/${k}.jpg` : `${k}.jpg`)).resize({ width: 480, withoutEnlargement: true }).webp({ quality: 66 }).toBuffer();
  pictures[k] = `data:image/webp;base64,${buf.toString('base64')}`;
}
const out = `// Written by scripts/build-page-designs.mjs from docs/design/mobile-v3. Do not edit.
/* eslint-disable */
export const CSS: Record<string, string> = ${JSON.stringify(Object.fromEntries(Object.entries(CSS).map(([k, f]) => [k, squash(read(f))])), null, 1)};
export const JS: Record<string, string> = ${JSON.stringify(Object.fromEntries(Object.entries(JS).map(([k, f]) => [k, read(f)])), null, 1)};
export const PICTURES: Record<string, string> = ${JSON.stringify(pictures, null, 1)};
`;
fs.writeFileSync(path.join(root, 'apps/mobile/lib/page-designs/runtime.ts'), out);
console.log(`${Math.round(out.length / 1024)} KB`);
