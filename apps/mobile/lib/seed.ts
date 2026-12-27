/**
 * Deterministic hashing for anything that has to pick a stable colour.
 *
 * FNV-1a, 32-bit. A real hash rather than summing char codes: sums collide
 * constantly on ids that share characters — which is exactly what a column of
 * UUIDs from one table does — and the result is six people in a list wearing
 * the same colour.
 *
 * `>>> 0` after each step keeps it unsigned. JS bitwise operators produce
 * SIGNED 32-bit integers, and a negative value here would index off the front
 * of whatever palette array it is used against.
 *
 * Shared so that a person's colour is the same everywhere it is derived, and
 * so there is one place to look when asking why something is the colour it is.
 */
export function hashSeed(seed: string | number): number {
  // A number id (bigint columns arrive as one) has no `.length`, so the loop
  // below would never run and every caller would get the same constant. Coerce.
  const s = typeof seed === 'string' ? seed : String(seed ?? '');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Pick from a palette by seed. Same seed, same entry, forever. */
export function pickBySeed<T>(palette: readonly T[], seed: string | number): T {
  return palette[hashSeed(seed) % palette.length];
}

/**
 * A person's own colour: a deep ground that always carries white initials.
 *
 * Eighteen hues, [hue, saturation, lightness, darker lightness]. Lightness is set
 * per hue because the eye is: a yellow has to be far darker than a blue before
 * white reads on it, and one shared value turned half the wheel the same maroon
 * (tests/unit/person-color.test.ts measures all 36).
 */
const PEOPLE = [
  [0, 58, 39, 26], [16, 68, 33, 22], [30, 72, 28, 19], [44, 70, 24, 16], [80, 55, 23, 15], [130, 45, 26, 17],
  [158, 62, 23, 15], [176, 65, 22, 15], [192, 68, 25, 17], [206, 66, 32, 21], [220, 58, 40, 26], [236, 46, 47, 32],
  [252, 44, 47, 31], [268, 46, 43, 29], [286, 48, 39, 26], [306, 50, 36, 24], [326, 58, 37, 25], [344, 62, 38, 26],
] as const;
export function personColor(seed: string): string {
  const n = hashSeed(seed);
  const [h, s, l, dark] = PEOPLE[n % PEOPLE.length];
  return `hsl(${h}, ${s}%, ${Math.floor(n / PEOPLE.length) % 2 ? dark : l}%)`;
}
