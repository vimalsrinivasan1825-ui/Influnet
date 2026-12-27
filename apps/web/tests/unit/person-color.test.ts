import { describe, expect, it } from 'vitest';
import { personColor } from '../../../mobile/lib/seed';

/** Contrast of white text on an hsl() colour. */
function onWhite(hsl: string): number {
  const [h, s, l] = hsl.match(/[\d.]+/g)!.map(Number);
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    const v = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 1.05 / (0.2126 * channel(0) + 0.7152 * channel(8) + 0.0722 * channel(4) + 0.05);
}

describe("a person's colour", () => {
  const colors = Array.from({ length: 4000 }, (_, i) => personColor(`user-${i}`));
  it('is the same every time', () => expect(personColor('abc')).toBe(personColor('abc')));
  it('comes from many, not a handful', () => expect(new Set(colors).size).toBe(36));
  it('always carries white initials', () => {
    for (const c of new Set(colors)) expect(onWhite(c), c).toBeGreaterThan(4.5);
  });
});
