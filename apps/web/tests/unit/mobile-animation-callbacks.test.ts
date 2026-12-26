/**
 * An animation callback that writes a shared value must check that it finished.
 *
 * Writing to a shared value cancels the animation on it, and Reanimated runs that
 * animation's callback on every cancel. A callback that writes the same value
 * without looking at `finished` therefore calls itself until the stack overflows
 * on the UI thread, and the whole app closes. That shipped once: tapping the badge
 * on the Level Up screen closed the app (2026-12-26).
 *
 * Right:  withTiming(1, cfg, (done) => { if (done) x.value = 0; })
 * Wrong:  withTiming(1, cfg, () => { x.value = 0; })
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const MOBILE = join(__dirname, '../../../mobile');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules' || name.startsWith('.')) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

/** The text of a call's arguments, from its opening bracket to the matching one. */
function callText(src: string, open: number): string {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '(') depth++;
    else if (src[i] === ')' && --depth === 0) return src.slice(open, i + 1);
  }
  return src.slice(open);
}

/** A callback that takes no `finished` argument and writes a shared value. */
function unguarded(src: string): string[] {
  const found: string[] = [];
  for (const m of src.matchAll(/\bwith(?:Timing|Spring|Decay|Sequence|Repeat|Delay)\(/g)) {
    const call = callText(src, m.index! + m[0].length - 1);
    if (/\(\s*\)\s*=>[\s\S]*\.value\s*=[^=]/.test(call)) found.push(call.slice(0, 120));
  }
  return found;
}

describe('mobile animation callbacks', () => {
  it('recognises the shape that closed the app, and the safe one', () => {
    expect(unguarded('x.value = withTiming(1, { duration: 9 }, () => { x.value = 0; });')).toHaveLength(1);
    expect(unguarded('x.value = withTiming(1, { duration: 9 }, (done) => { if (done) x.value = 0; });')).toHaveLength(0);
  });

  it('never write a shared value without checking that the animation finished', () => {
    const bad = ['app', 'components', 'lib'].flatMap((d) =>
      sources(join(MOBILE, d)).flatMap((f) => unguarded(readFileSync(f, 'utf8')).map((c) => `${relative(MOBILE, f)}: ${c}`)),
    );
    expect(bad).toEqual([]);
  });
});
