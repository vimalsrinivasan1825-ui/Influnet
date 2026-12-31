/** Wide enough for the sharpest phones; a 1080 px JPEG is about 150 to 300 KB. */
const MAX_WIDTH = 1080;
const MAX_BYTES = 1024 * 1024;

export function fitWidth(width: number, height: number, max = MAX_WIDTH) {
  const scale = Math.min(1, max / width);
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/** Shrinks a picked picture to a JPEG in the browser, before it is uploaded. */
export async function shrinkForBroadcast(file: Blob, maxWidth = MAX_WIDTH): Promise<Blob> {
  const picture = await createImageBitmap(file).catch(() => {
    throw new Error('Could not read this picture. Choose a JPG, PNG or WebP.');
  });
  const { width, height } = fitWidth(picture.width, picture.height, maxWidth);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  // JPEG has no transparency; without this, clear areas turn black.
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(picture, 0, 0, width, height);
  picture.close();
  for (const quality of [0.86, 0.75, 0.6]) {
    const out = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', quality));
    if (out && out.size <= MAX_BYTES) return out;
  }
  throw new Error('This picture is too large. Try a smaller one.');
}

/** Shrinks a picture that stands on a page by itself. Clear areas stay clear. */
export async function shrinkKeepingClear(file: Blob, maxWidth = 720): Promise<Blob> {
  const picture = await createImageBitmap(file).catch(() => {
    throw new Error('Could not read this picture. Choose a JPG, PNG or WebP.');
  });
  const { width, height } = fitWidth(picture.width, picture.height, maxWidth);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')!.drawImage(picture, 0, 0, width, height);
  picture.close();
  // A browser that cannot write WebP gives a PNG, which keeps clear areas too.
  const out = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp', 0.88));
  if (out && out.size <= MAX_BYTES) return out;
  throw new Error('This picture is too large. Try a smaller one.');
}
