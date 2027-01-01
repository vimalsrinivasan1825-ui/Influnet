#!/usr/bin/env node
/**
 * Writes packages/core/src/page-designs/niche-widths.ts: how wide each letter is in each topic
 * design's own font, so a name is never cut off. Run it after adding a topic design, or after
 * changing its font or the size of its name:  node scripts/measure-name-widths.mjs
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'packages/core/src/page-designs/niche-widths.ts');
const CSS = path.join(ROOT, 'docs/design/mobile-v3/niches');
const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'];
const NAMES = [['Arjun', 'Menon'], ['Mohammed', 'Momin'], ['Meenamma', 'Swaminathan'], ['Gowri', 'Muthuswamy'], ['Mamta', 'Mow'], ['Lilli', 'Patil'], ['Om', 'Gum'], ['Sam', ''], ['Mohammed', ''], ['Venkatanarasimha', 'Ramachandran']];
const keep = (rows) => fs.writeFileSync(OUT, `/** Written by scripts/measure-name-widths.mjs. Do not edit. */\nimport type { NicheDesignKey } from './niches';\n\nexport const NAME_WIDTHS: Record<NicheDesignKey, string> = {\n${Object.entries(rows).map(([k, v]) => `  ${k}: ${JSON.stringify(v)},`).join('\n')}\n};\n`);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'name-widths-'));
async function core() {
  const to = path.join(tmp, `core-${Date.now()}.mjs`);
  execFileSync(path.join(ROOT, 'node_modules/.bin/esbuild'), [path.join(ROOT, 'packages/core/src/page-designs/index.ts'), '--bundle', '--format=esm', `--outfile=${to}`, '--log-level=error']);
  return import(pathToFileURL(to).href);
}
const art = { level: () => '', social: () => '', logo: '', object: () => '' };
const person = (first, last) => ({ key: 'rising', name: '', first, last, at: 'someone', line: 'A line about them', city: 'Pune', reply: '', dp: 'data:,', big: '', level: 0, range: '', ratings: 0, score: 0, badges: ['verified'], verified: true, total: '', short: '', lines: [], asof: '', ages: [], jobs: [], reels: [], links: [], rates: [], socials: [], socialLinks: {}, quote: '', by: null });

let { NICHE_DESIGNS, renderDesign } = await core();
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
const open = async (d, first, last, width) => {
  const css = ['_base', d.key].map((f) => fs.readFileSync(path.join(CSS, `${f}.css`), 'utf8')).join('');
  await page.setViewportSize({ width, height: 844 });
  await page.setContent(`<!doctype html><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${d.font.replace(/ /g, '+')}${d.weights === '400' ? '' : `:wght@${d.weights}`}&display=block"><style>*{box-sizing:border-box;margin:0;padding:0}.nd{--nf:'${d.font}';--st:0px}${css}</style>${renderDesign(d.key, person(first, last), art, { live: { href: '/x', label: 'Work', end: true, endLabel: 'Work' } })}`);
  const loaded = await page.evaluate(async (f) => {
    const h = document.querySelector('.nd h1');
    if (!h) return true;
    const got = await document.fonts.load(`${getComputedStyle(h).fontWeight} 20px "${f}"`, h.textContent);
    await document.fonts.ready;
    return got.length > 0;
  }, d.font);
  if (!loaded) throw new Error(`${d.font} did not load`);
};
const code = (em, unit) => String.fromCharCode(Math.min(126, 35 + Math.ceil((em / unit) * 20 - 0.2)));
const rows = {}, ems = {}, units = {};
for (const d of NICHE_DESIGNS) {
  await open(d, 'Arjun', 'Menon', 390);
  ems[d.key] = await page.evaluate((letters) => {
    const h = document.querySelector('.nd h1');
    if (!h) return letters.map(() => 0.6);
    const s = document.createElement('span');
    s.style.cssText = 'position:absolute;font-size:100px;white-space:nowrap';
    h.append(s);
    return letters.map((l) => { s.textContent = l.repeat(10); return s.offsetWidth / 1000; });
  }, LETTERS);
  const small = ems[d.key].slice(26);
  units[d.key] = small.reduce((a, b) => a + b, 0) / small.length;
  rows[d.key] = ems[d.key].map((em) => code(em, units[d.key])).join('');
}
// A name is as wide as its units say, so one factor per design makes every name fit.
for (let round = 0; round < 3; round += 1) {
  keep(rows);
  ({ NICHE_DESIGNS, renderDesign } = await core());
  for (const d of NICHE_DESIGNS) {
    let most = 0, where = '';
    for (const [first, last] of NAMES) for (const width of [320, 360, 390, 430, 1280]) {
      await open(d, first, last, width);
      const used = await page.evaluate(() => {
        const h = document.querySelector('.nd h1');
        if (!h) return 0;
        const r = document.createRange();
        return Math.max(...[...h.querySelectorAll(':scope>span')].map((s) => { r.selectNodeContents(s); return s.getClientRects().length && getComputedStyle(h).transform === 'none' ? r.getBoundingClientRect().width : s.scrollWidth; })) / h.clientWidth;
      });
      const share = width === 320 ? used / 1.03 : used;
      if (share > most) { most = share; where = `${first} ${last} at ${width}`; }
    }
    if (most > 1) units[d.key] *= 0.99 / most;
    rows[d.key] = ems[d.key].map((em) => code(em, units[d.key])).join('');
    console.log(round, d.key, most.toFixed(3), where);
  }
}
keep(rows);
await browser.close();
fs.rmSync(tmp, { recursive: true });
