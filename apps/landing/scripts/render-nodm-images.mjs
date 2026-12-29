// Draws the #NoDMOnlyInflunet images people download (public/nodm/story.png, post.png) and
// the link preview (share.png). Run from apps/landing after changing the words:
//   node scripts/render-nodm-images.mjs   (uses the installed Google Chrome)
import { chromium } from 'playwright';

// Same geometry as components/brand/logo-mark.tsx: spokes start at the ring's edge.
const NODES = [[960, 246, 87], [525, 396, 76], [1013, 617, 80], [566, 774, 84]];
const spoke = ([x, y]) => {
  const len = Math.hypot(x - 752, y - 520);
  return `<line x1="${752 + ((x - 752) / len) * 118}" y1="${520 + ((y - 520) / len) * 118}" x2="${x}" y2="${y}"/>`;
};
const mark = `<svg viewBox="430 150 690 720"><g stroke="currentColor" stroke-width="44" stroke-linecap="round">${NODES.map(spoke).join('')}</g>
<g fill="currentColor">${NODES.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}</g>
<circle cx="752" cy="520" r="96" fill="none" stroke="currentColor" stroke-width="44"/></svg>`;

const page = ({ w, h, tag, line, sub, pad, bottom, subText }) => `<!doctype html><style>
*{box-sizing:border-box;margin:0}
body{width:${w}px;height:${h}px;background:#ff078e;color:#17141d;overflow:hidden;position:relative;
font-family:system-ui,sans-serif;font-variant-ligatures:none;padding:${pad}px;padding-bottom:${bottom}px;
display:flex;flex-direction:column;justify-content:space-between}
.big{position:absolute;color:#e6007f;width:${Math.max(w, h) * 0.85}px;right:-${w * 0.28}px;top:-${h * 0.12}px}
.brand{position:relative;display:flex;align-items:center;gap:18px;font-weight:700;font-size:${sub * 1.2}px;letter-spacing:-.02em}
.brand svg{width:${sub * 1.5}px}
.copy{position:relative}
.tag{font-size:${tag}px;font-weight:800;line-height:.9;letter-spacing:-.055em;color:#fff;margin-left:-.03em}
.line{font-size:${line}px;font-weight:800;line-height:1;letter-spacing:-.03em;margin-top:.04em;color:#fff;margin-left:-.02em}
.sub{font-size:${sub}px;font-weight:600;line-height:1.35;margin-top:1em;white-space:pre-line}
</style><div class="big">${mark}</div>
<div class="brand">${mark}influnet</div>
<div class="copy"><div class="tag">#NoDM</div><div class="line">OnlyInflunet</div><div class="sub">${subText}</div></div>`;

const IMAGES = [
  // The bottom of a story is left clear for a link sticker and the reply bar.
  { file: 'story', w: 1080, h: 1920, tag: 276, line: 164, sub: 48, pad: 84, bottom: 520, subText: 'Brands, send me a request.\nThe link is in my bio.' },
  { file: 'post', w: 1080, h: 1350, tag: 276, line: 164, sub: 46, pad: 80, bottom: 90, subText: 'Brands, send me a request.\nThe link is in my bio.' },
  { file: 'share', w: 1200, h: 630, tag: 226, line: 134, sub: 34, pad: 60, bottom: 56, subText: 'Take brand collabs out of your DMs. influnet.io/nodm' },
];

const browser = await chromium.launch({ channel: 'chrome' });
for (const im of IMAGES) {
  const tab = await browser.newPage({ viewport: { width: im.w, height: im.h } });
  await tab.setContent(page(im));
  await tab.screenshot({ path: `public/nodm/${im.file}.png` });
  await tab.close();
}
await browser.close();
