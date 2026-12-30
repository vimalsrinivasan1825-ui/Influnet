import { describe, expect, it } from 'vitest';

/** The light round Home's search bar keeps one pace (apps/mobile/lib/pill-path.ts). */
const FILE = '../../../mobile/lib/pill-path';

describe('the way round a pill', () => {
  it.each([[288, 56], [358, 56], [56, 56]])('is closed, always goes forward and never jumps, at %i wide', async (w, h) => {
    const { pillPath } = (await import(/* @vite-ignore */ FILE)) as any;
    const { at, x, y } = pillPath(w, h);
    expect([at[0], at[at.length - 1]]).toEqual([0, expect.closeTo(1, 6)]);
    expect(x[x.length - 1]).toBeCloseTo(x[0], 6);
    expect(y[y.length - 1]).toBeCloseTo(y[0], 6);
    const round = 2 * (w - h) + Math.PI * h;
    for (let i = 1; i < at.length; i++) {
      expect(at[i]).toBeGreaterThanOrEqual(at[i - 1]);
      expect(Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1])).toBeCloseTo((at[i] - at[i - 1]) * round, 0);
    }
    expect([Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)].map(Math.round)).toEqual([0, w, 0, h]);
  });
});
