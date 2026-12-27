/**
 * Draws the pictures that stand on the project road (components/project-road.tsx)
 * and writes assets/road/<name>.webp plus a pale <name>-later.webp, and the same
 * object filling its square, <name>-card.webp, for the job card and the lists.
 *
 *   node apps/mobile/scripts/road-art.mjs
 *
 * Everything is a solid in one world: x runs down to the right, y down to the
 * left, z up, at the angle the road's blocks are drawn at. The picture is 200
 * units square with the floor's middle at (100, 150), so the screen can stand it
 * exactly on a block. Needs playwright's Chromium (CHROME= to point at another).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const sharp = require('sharp');
const OUT = new URL('../assets/road/', import.meta.url).pathname;

const C = Math.cos(Math.PI / 6);
const px = (x, y, z) => [100 + (x - y) * C, 150 + (x + y) * 0.5 - z];

// Each colour is three: lit from above, the left face, the right face.
const INK = {
  pink: ['#ff86c6', '#f22f92', '#b50a69'], white: ['#ffffff', '#f0f1f8', '#c6c9dd'], gold: ['#ffe88c', '#ffc62f', '#de8a04'],
  violet: ['#c2a8ff', '#8f62fa', '#5a30c6'], night: ['#565669', '#2e2e3b', '#17171f'], teal: ['#9bf5e6', '#2dd4bf', '#0f9485'],
  wood: ['#ffc58a', '#f0954a', '#b8601f'], glass: ['#bfeaff', '#54b9f7', '#1f78d6'], fire: ['#ffe36b', '#ff9f1c', '#f2541b'],
};
let pale = false;
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (c) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
const paint = (h) => {
  if (!pale) return h;
  const [r, g, b] = rgb(h);
  const v = 158 + ((r * 0.3 + g * 0.59 + b * 0.11) / 255) * 92;
  return hex([v, v, v + 5]);
};
const mix = (parts) => hex([0, 1, 2].map((i) => parts.reduce((s, [h, w]) => s + rgb(h)[i] * w, 0)));

let out = [];
let ids = 0;
const P = (pts) => `M${pts.map((p) => p.map((n) => n.toFixed(2)).join(' ')).join('L')}Z`;
/** A face, with a hair of its own colour round it so neighbours meet and corners soften. */
const face = (pts, fill, soft = 0.7) => out.push(`<path d="${P(pts)}" fill="${paint(fill)}" stroke="${paint(fill)}" stroke-width="${soft}" stroke-linejoin="round"/>`);

// ── Flat shapes, as points ────────────────────────────────────────────────
const arc = (cx, cy, r, a, b, n = 14) => Array.from({ length: n + 1 }, (_, i) => { const t = a + ((b - a) * i) / n; return [cx + r * Math.cos(t), cy + r * Math.sin(t)]; });
const circle = (cx, cy, r) => arc(cx, cy, r, 0, Math.PI * 2, 64).slice(0, -1);
const rr = (x, y, w, h, r) => [
  ...arc(x + w - r, y + r, r, -Math.PI / 2, 0), ...arc(x + w - r, y + h - r, r, 0, Math.PI / 2),
  ...arc(x + r, y + h - r, r, Math.PI / 2, Math.PI), ...arc(x + r, y + r, r, Math.PI, Math.PI * 1.5),
];
const star = (cx, cy, R, r) => Array.from({ length: 10 }, (_, i) => { const a = Math.PI / 2 + (i * Math.PI) / 5; const q = i % 2 ? r : R; return [cx + q * Math.cos(a), cy + q * Math.sin(a)]; });

/** Pushes a flat shape through space. Axis z stands it on the floor; x and y lay its face on a wall. */
const AT = { z: (u, v, d) => [u, v, d], y: (u, v, d) => [u, d, v], x: (u, v, d) => [d, u, v] };
function solid(shape, axis, from, to, [top, left, right], front) {
  const at = AT[axis];
  const area = shape.reduce((s, [a, b], i) => { const [c, d] = shape[(i + 1) % shape.length]; return s + a * d - c * b; }, 0);
  const walls = [];
  shape.forEach((a, i) => {
    const b = shape[(i + 1) % shape.length];
    let n = [b[1] - a[1], a[0] - b[0]];
    const len = Math.hypot(...n) || 1;
    n = n.map((v) => (v / len) * Math.sign(area));
    const [nx, ny, nz] = at(n[0], n[1], 0);
    if (nx + ny + nz * 1.0 <= 0.001) return;
    const w = [Math.max(0, nz) ** 2, Math.max(0, ny) ** 2, Math.max(0, nx) ** 2];
    const sum = w[0] + w[1] + w[2] || 1;
    const q = [at(...a, from), at(...b, from), at(...b, to), at(...a, to)];
    walls.push([q.reduce((s, p) => s + p[0] + p[1] + p[2], 0), q.map((p) => px(...p)), mix([[top, w[0] / sum], [left, w[1] / sum], [right, w[2] / sum]])]);
  });
  walls.sort((a, b) => a[0] - b[0]).forEach(([, pts, fill]) => face(pts, fill, 0.5));
  face(shape.map(([u, v]) => px(...at(u, v, to))), front ?? { z: top, y: left, x: right }[axis]);
}
/** A flat mark on a wall or a lid. */
const mark = (shape, axis, at, fill) => face(shape.map(([u, v]) => px(...AT[axis](u, v, at))), fill, 0.2);
/** Lines on the left wall (y = at), drawn in the wall's own plane: u along, v up. */
const lines = (at, d, stroke, width) => out.push(`<path transform="matrix(${C} .5 0 -1 ${100 - at * C} ${150 + at * 0.5})" d="${d}" fill="none" stroke="${paint(stroke)}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`);

/** A turned shape round an upright axis: [[z, radius], ...]. */
function turned(x, y, profile, [top, left, right], lid = top) {
  const id = `g${ids++}`;
  out.push(`<linearGradient id="${id}"><stop offset=".04" stop-color="${paint(left)}"/><stop offset=".22" stop-color="${paint(top)}"/><stop offset=".4" stop-color="${paint(left)}"/><stop offset=".62" stop-color="${paint(left)}"/><stop offset=".84" stop-color="${paint(right)}"/></linearGradient>`);
  const [cx] = px(x, y, 0);
  const ring = (z, r, fill) => out.push(`<ellipse cx="${cx}" cy="${px(x, y, z)[1]}" rx="${r * 1.2247}" ry="${r * 0.7071}" fill="${fill}"/>`);
  for (let i = 0; i < profile.length - 1; i++) {
    const [z0, r0] = profile[i];
    const [z1, r1] = profile[i + 1];
    const n = Math.max(1, Math.ceil(Math.abs(z1 - z0) / 0.25));
    for (let k = 0; k <= n; k++) ring(z0 + ((z1 - z0) * k) / n, r0 + ((r1 - r0) * k) / n, `url(#${id})`);
  }
  const [z, r] = profile.at(-1);
  if (r > 0.6 && lid) ring(z, r, paint(lid));
}
const shade = (rx) => out.push(`<ellipse cx="100" cy="151" rx="${rx}" ry="${rx * 0.56}" fill="${pale ? '#8e8e9c' : '#3a0424'}" opacity="${pale ? 0.16 : 0.3}" filter="url(#soft)"/>`);
const box = (x, y, z, w, d, h, ink, r = 2) => solid(rr(x, y, w, d, r), 'z', z, z + h, ink);

function rupee(u, v, s, at, ink, w) {
  lines(at, `M${u - 5 * s} ${v + 8 * s}H${u + 5.5 * s}M${u - 5 * s} ${v + 3.6 * s}H${u + 5.5 * s}M${u - 5 * s} ${v + 8 * s}H${u - 1} C${u + 5.4 * s} ${v + 8 * s} ${u + 5.4 * s} ${v - 0.8 * s} ${u - 1} ${v - 0.8 * s}H${u - 5 * s}L${u + 3.4 * s} ${v - 9 * s}`, ink, w);
}

// ── The pictures ──────────────────────────────────────────────────────────
const ART = {
  rocket() {
    shade(40);
    for (const [x, y, r] of [[-15, 9, 9], [9, -15, 8], [16, 6, 10], [4, 17, 11], [-8, 22, 7], [22, -6, 7]]) turned(x, y, [[0, r], [r * 0.45, r * 0.98], [r * 0.85, r * 0.7], [r * 1.1, r * 0.3], [r * 1.16, 0]], INK.white, null);
    turned(0, 0, [[4, 2], [9, 6], [16, 7.5], [20, 7]], INK.fire);
    const fin = (axis, s) => solid([[s * 9, 46], [s * 24, 26], [s * 24, 14], [s * 9, 24]], axis, -2.5, 2.5, INK.pink);
    fin('y', -1); fin('x', -1);
    turned(0, 0, [[19, 8], [22, 10]], INK.night);
    turned(0, 0, [[22, 11], [34, 14.5], [48, 15.5], [62, 14], [74, 10.5]], INK.white, null);
    turned(0, 0, [[74, 10.6], [82, 7], [90, 2.6], [93, 0]], INK.pink, null);
    fin('y', 1); fin('x', 1);
    const [wx, wy] = px(9.5, 9.5, 52);
    for (const [r, c] of [[9.4, INK.pink[2]], [8.6, INK.pink[1]], [6, INK.glass[2]], [5.2, INK.glass[1]]]) out.push(`<ellipse cx="${wx}" cy="${wy}" rx="${r}" ry="${r}" fill="${paint(c)}"/>`);
    out.push(`<path d="M${wx - 3} ${wy + 0.5}a3.4 3.4 0 0 1 3.4-3.6" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/>`);
  },
  deal() {
    shade(42);
    // The agreement, sealed and signed.
    solid(rr(-25, 2, 50, 66, 4), 'y', -12, -5, INK.violet);
    solid(rr(-22, 2, 44, 62, 3), 'y', -5, -1, INK.white, '#ffffff');
    mark(rr(-16, 50, 21, 5.4, 2.6), 'y', -1, INK.violet[1]);
    lines(-1, 'M-13.6 42H13.6M-13.6 35.5H13.6M-13.6 29H3', '#c9cbdc', 2.6);
    lines(-1, 'M-15 14c3 9 6 9 5 2s4 5 6 4 2-4 5-1', INK.night[1], 2.3);
    solid(circle(12, 17, 10), 'y', -1, 2.4, INK.pink);
    lines(2.5, 'M8 17l3-3.2 5.4 6.2', '#ffffff', 2.8);
    // The pen it was signed with, standing in its pot.
    turned(-12, 24, [[0, 9], [12, 9.6]], INK.night); turned(-12, 24, [[12, 7.4]], INK.night, INK.night[2]);
    turned(-12, 24, [[11, 3], [34, 3]], INK.gold); turned(-12, 24, [[34, 3.3], [41, 3.3], [44, 2]], INK.pink);
  },
  coin() {
    shade(42);
    const coin = (x, y, z) => { turned(x, y, [[z, 24], [z + 7, 24]], INK.gold); turned(x, y, [[z + 7, 18.6]], INK.gold, INK.gold[1]); };
    coin(0, 0, 0); coin(1.5, -1, 8);
    solid(circle(0, 40, 24.5), 'y', -5, 4, INK.gold);
    mark(circle(0, 40, 19.5), 'y', 4, INK.gold[2]);
    mark(circle(0.7, 39.4, 18.6), 'y', 4, '#ffd34f');
    rupee(0, 40, 1.18, 4, '#b86c00', 3.7);
  },
  plan() {
    shade(42);
    solid(rr(-25, 2, 50, 66, 6), 'y', -5, 3, INK.wood);
    solid(rr(-20, 7, 40, 53, 2.5), 'y', 3, 4.6, INK.white, '#ffffff');
    solid(rr(-11, 58, 22, 11, 3), 'y', 3, 8, INK.night);
    solid(rr(-5, 66, 10, 7, 3), 'y', 3, 7, INK.night);
    [[46, 0], [32, 0], [18, 1]].forEach(([v, open]) => {
      solid(rr(-16, v - 4.6, 9.6, 9.6, 2.4), 'y', 4.6, 5.8, open ? INK.white : INK.pink);
      if (!open) lines(5.8, `M-13.6 ${v + 0.2}l2 -2.2 3.4 4.2`, '#ffffff', 1.9);
      lines(4.7, `M-1 ${v + 2}H14M-1 ${v - 2.6}H8`, '#c9cbdc', 2.4);
    });
  },
  camera() {
    shade(46);
    box(-10, -13, 46, 22, 20, 8, INK.pink, 4);
    solid(rr(-31, 1, 62, 46, 8), 'y', -15, 11, INK.pink);
    solid(rr(-25, 38, 11, 5, 2), 'y', 11, 12.4, INK.gold);
    mark(rr(-30.6, 17, 61.2, 9, 1), 'y', 11.1, INK.pink[2]);
    solid(circle(3, 22, 18), 'y', 11, 17, INK.white);
    solid(circle(3, 22, 14.4), 'y', 17, 24, INK.night);
    mark(circle(3, 22, 11), 'y', 24, INK.violet[2]);
    mark(circle(3, 22, 7.4), 'y', 24, INK.violet[1]);
    mark(circle(-0.6, 26, 2.8), 'y', 24, '#ffffff');
    turned(21, -3, [[47, 4.6], [51, 4.6]], INK.white);
  },
  laptop() {
    shade(48);
    box(-30, -18, 0, 60, 42, 5, INK.white, 5);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 9; c++) mark(rr(-25 + c * 5.6, -9 + r * 5.6, 4.4, 4.4, 1), 'z', 5, INK.night[1]);
    mark(rr(-9, 10, 18, 10, 2), 'z', 5, INK.white[2]);
    solid(rr(-30, 6, 60, 42, 4), 'y', -21, -17, INK.night);
    mark(rr(-26.6, 9.6, 53.2, 35, 2), 'y', -17, INK.violet[1]);
    mark([...arc(-6, 9.6, 17, 0, Math.PI, 30)], 'y', -17, INK.violet[2]);
    mark([...arc(15, 9.6, 11, 0, Math.PI, 30)], 'y', -17, INK.pink[1]);
    solid(circle(0, 28, 10.5), 'y', -17, -14.5, INK.white, '#ffffff');
    mark([[-3.4, 22.4], [6, 28], [-3.4, 33.6]], 'y', -14.5, INK.pink[1]);
  },
  gift() {
    shade(44);
    box(-23, -23, 0, 46, 46, 34, INK.violet, 3);
    mark([[-6, 0], [6, 0], [6, 34], [-6, 34]], 'y', 23.1, INK.gold[1]);
    mark([[-6, 0], [6, 0], [6, 34], [-6, 34]], 'x', 23.1, INK.gold[2]);
    box(-26, -26, 34, 52, 52, 10, INK.violet, 3);
    mark([[-6, 34], [6, 34], [6, 44], [-6, 44]], 'y', 26.1, INK.gold[1]);
    mark([[-6, 34], [6, 34], [6, 44], [-6, 44]], 'x', 26.1, INK.gold[2]);
    mark(rr(-6, -26, 12, 52, 0.1), 'z', 44, INK.gold[0]);
    mark(rr(-26, -6, 52, 12, 0.1), 'z', 44, INK.gold[0]);
    const loop = (s) => {
      const outer = [[0, 45], [s * 8, 60], [s * 20, 64], [s * 25, 55], [s * 18, 46]];
      const curve = []; // rounded through the middle of each side
      outer.forEach((p, i) => { const n = outer[(i + 1) % outer.length]; const q = outer[(i + 2) % outer.length]; for (let t = 0; t < 1; t += 0.1) { const a = [(p[0] + n[0]) / 2, (p[1] + n[1]) / 2]; const b = [(n[0] + q[0]) / 2, (n[1] + q[1]) / 2]; curve.push([0, 1].map((d) => (1 - t) ** 2 * a[d] + 2 * t * (1 - t) * n[d] + t * t * b[d])); } });
      solid(curve, 'y', -5, 5, INK.gold);
      mark(curve.map(([u, v]) => [s * 14 + (u - s * 14) * 0.48, 55 + (v - 55) * 0.48]), 'y', 5.1, INK.gold[2]);
    };
    loop(-1); loop(1);
    solid(rr(-6, 44, 12, 11, 4), 'y', -6, 7, INK.gold);
  },
  money() {
    shade(48);
    const pile = (x, y, n) => { for (let i = 0; i < n; i++) { turned(x, y, [[i * 7.4, 14], [i * 7.4 + 6.4, 14]], INK.gold); } turned(x, y, [[n * 7.4 - 1, 10]], INK.gold, INK.gold[1]); };
    pile(-14, -16, 7); pile(16, -15, 5);
    for (let i = 0; i < 4; i++) box(-30, 4, i * 5, 46, 24, 4.2, INK.teal, 1.5);
    mark(rr(-26.5, 7.5, 39, 17, 1), 'z', 19.2, INK.teal[1]);
    mark(circle(-7, 16, 6), 'z', 19.3, INK.teal[0]);
    box(-13, 3.4, 0, 12, 25.2, 20, INK.white, 0.5);
    turned(26, 12, [[0, 12], [6.4, 12]], INK.gold); turned(26, 12, [[6.4, 8.4]], INK.gold, INK.gold[1]);
  },
  trophy() {
    shade(40);
    box(-19, -19, 0, 38, 38, 15, INK.violet, 4);
    solid(rr(-10, 3.6, 20, 8, 1.5), 'y', 19, 20, INK.gold);
    turned(0, 0, [[15, 12], [18, 11], [21, 6], [27, 4], [33, 5]], INK.gold);
    const handle = (s) => { for (const [ink, w, o] of [[INK.gold[2], 6.4, 0], [INK.gold[1], 4.2, 0.8]]) lines(0, `M${s * 14} ${69 + o}C${s * 37} ${74 + o} ${s * 35} ${43 + o} ${s * 9} ${43 + o}`, ink, w); };
    handle(-1); handle(1);
    turned(0, 0, [[32, 4], [36, 9], [42, 14], [52, 17.5], [64, 19], [73, 19.5]], INK.gold, null);
    turned(0, 0, [[73, 21], [77, 21]], INK.gold);
    turned(0, 0, [[77, 17.4]], INK.gold, INK.gold[2]);
    const [sx, sy] = px(12.5, 12.5, 56);
    out.push(`<path d="${P(star(0, 0, 9.6, 4.5).map(([u, v]) => [sx + u, sy - v]))}" fill="${paint(INK.pink[1])}" stroke="${paint(INK.pink[1])}" stroke-width="2.4" stroke-linejoin="round"/>`);
  },
  // Only on cards: the work being looked at, and a talk between the two sides.
  eyes() {
    shade(46);
    solid(rr(-30, 4, 46, 60, 7), 'y', -14, -7, INK.night);
    mark(rr(-26.5, 7.5, 39, 53, 4), 'y', -7, INK.violet[1]);
    mark([...arc(-14, 7.5, 12, 0, Math.PI, 30)], 'y', -7, INK.violet[2]);
    mark([...arc(3, 7.5, 9, 0, Math.PI, 30)], 'y', -7, INK.pink[1]);
    solid(circle(-7, 42, 9), 'y', -7, -5, INK.white, '#ffffff');
    mark([[-10, 37.4], [-2, 42], [-10, 46.6]], 'y', -5, INK.pink[1]);
    solid([[21, 14], [26, 19], [40, 5], [35, 0]], 'y', 7, 13, INK.gold);
    solid(circle(11, 29, 18), 'y', 6, 13, INK.pink);
    mark(circle(11, 29, 13), 'y', 13.1, INK.glass[1]);
    mark(circle(10.4, 29.8, 11.4), 'y', 13.1, INK.glass[0]);
    lines(13.2, 'M3 31a8.500 8.500 0 0 0 7 8', '#ffffff', 2.6);
  },
  chat() {
    shade(46);
    solid(rr(-8, 30, 42, 32, 10), 'y', -20, -10, INK.violet);
    solid([[-18, 14], [-24, 0], [-4, 12]], 'y', -2, 10, INK.pink);
    solid(rr(-30, 9, 50, 36, 11), 'y', -2, 10, INK.pink);
    for (const u of [-17, -5, 7]) solid(circle(u, 27, 3.8), 'y', 10, 11.5, INK.white, '#ffffff');
  },
};
const CARD_ONLY = ['eyes', 'chat'];

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const page = await browser.newPage({ viewport: { width: 200, height: 200 }, deviceScaleFactor: 4 });
for (const [name, draw] of Object.entries(ART)) {
  for (pale of [false, true]) {
    if (pale && CARD_ONLY.includes(name)) continue;
    out = [];
    draw();
    await page.setContent(`<style>*{margin:0;background:transparent}svg{display:block}</style><svg width="200" height="200" viewBox="0 0 200 200"><filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3"/></filter>${out.join('')}</svg>`);
    const shot = await page.screenshot({ omitBackground: true });
    if (!pale) {
      const tight = await sharp(shot).trim().toBuffer();
      const square = sharp(tight).resize(360, 360, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } });
      writeFileSync(`${OUT}${name}-card.webp`, await square.webp({ quality: 86, alphaQuality: 90 }).toBuffer());
    }
    if (!CARD_ONLY.includes(name)) writeFileSync(`${OUT}${name}${pale ? '-later' : ''}.webp`, await sharp(shot).resize(480).webp({ quality: 86, alphaQuality: 90 }).toBuffer());
  }
}
await browser.close();
console.log('drew', Object.keys(ART).join(', '));
