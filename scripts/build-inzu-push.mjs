// Draws the wide pictures a phone shows under a reminder, from docs/design/inzu/*.webp.
// Run: node scripts/build-inzu-push.mjs   (one flat file per feeling, no words in them)
import { mkdirSync } from 'node:fs';
import sharp from 'sharp';

const POSES = ['camera', 'chat', 'cheer', 'hello', 'link', 'mail', 'megaphone', 'oops', 'peek', 'point', 'proud', 'search', 'sleep', 'waiting'];
const W = 1024, H = 512, OUT = 'apps/web/public/inzu';
const wall = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs>
    <radialGradient id="g" cx="50%" cy="42%" r="75%"><stop offset="0" stop-color="#FFF3F8"/><stop offset=".55" stop-color="#FFD3E4"/><stop offset="1" stop-color="#FFA9CB"/></radialGradient>
    <radialGradient id="s"><stop offset="0" stop-color="#C2185B" stop-opacity=".38"/><stop offset="1" stop-color="#C2185B" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#g)"/>
  <ellipse cx="${W / 2}" cy="472" rx="190" ry="26" fill="url(#s)"/>
</svg>`);

/** Most originals still stand on flat green (docs/design/inzu/README.md): make it see-through and take its tint off the edge. */
async function cutOut(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) {
    const other = Math.max(data[i], data[i + 2]);
    const green = data[i + 1] - other;
    if (green <= 0) continue;
    data[i + 3] = Math.round(data[i + 3] * (1 - Math.min(1, green / 150)));
    data[i + 1] = other;
  }
  return sharp(data, { raw: info }).png().toBuffer();
}

mkdirSync(OUT, { recursive: true });
for (const pose of POSES) {
  const inzu = await sharp(await cutOut(`docs/design/inzu/${pose}.webp`)).trim().resize({ width: 620, height: 436, fit: 'inside' }).toBuffer({ resolveWithObject: true });
  await sharp(wall)
    .composite([{ input: inzu.data, left: Math.round((W - inzu.info.width) / 2), top: 474 - inzu.info.height }])
    .jpeg({ quality: 84, mozjpeg: true }).toFile(`${OUT}/${pose}.jpg`);
}
console.log(`${POSES.length} pictures in ${OUT}`);
