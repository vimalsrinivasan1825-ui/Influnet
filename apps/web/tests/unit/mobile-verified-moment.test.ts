/**
 * The verified moment lagged on Android (owner, 2026-12-31): 41 views moved by
 * Reanimated at once, which there means a new layout tree every frame, 37 of them
 * created at the instant of landing, over blurred shadows and a full-screen Svg.
 * These are the rules that keep it smooth. See apps/mobile/components/landing.tsx.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(__dirname, '../../../mobile', path), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
const FILES = ['components/landing.tsx', 'components/verified-celebration.tsx', 'components/bio-verify-celebration.tsx'];

describe('the verified moment', () => {
  it.each(FILES)('%s moves views with the native driver only', (path) => {
    const src = read(path);
    expect(src).not.toMatch(/useSharedValue|useAnimatedStyle|with(Timing|Spring|Repeat)\(/);
    const runs = src.match(/Animated\.(timing|spring)\(/g)?.length ?? 0;
    expect(src.match(/useNativeDriver: true/g)?.length ?? 0).toBe(runs);
  });

  it.each(FILES)('%s draws no Svg background and no blurred shadow', (path) => {
    expect(read(path)).not.toMatch(/react-native-svg|tileShadow|boxShadow|elevation|shadowRadius/);
  });

  it('holds Home still behind it', () => {
    expect(read('components/verified-celebration.tsx')).toContain('usePopupOpen(visible)');
    expect(read('components/home-hero.tsx')).toMatch(/setActive\([^;]*usePopupBusy/);
    for (const path of ['components/side-menu.tsx', 'components/floating-tab-bar.tsx']) expect(read(path)).toContain('usePopupBusy((s) => s.open > 0)');
    expect(read('lib/home-reach.ts')).toMatch(/usePopupBusy\.getState\(\)\.open/);
  });
});
