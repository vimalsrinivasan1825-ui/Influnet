import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The navigator's `shift` and `fade` tab animations hold a tab at opacity 0 until
 * a native animation finishes, and an interrupted one leaves a blank page with
 * only the tab bar (Profile on iPhone, 2026-12-24). A tab's visibility must not
 * depend on any animation.
 */
const MOBILE = join(__dirname, '..', '..', '..', 'mobile');
const code = (file: string) =>
  readFileSync(join(MOBILE, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

describe('mobile tabs stay visible whatever happens to their animation', () => {
  it('uses no navigator animation', () => {
    const layout = code('app/(tabs)/_layout.tsx');
    expect(layout).toMatch(/animation:\s*'none'/);
    expect(layout).not.toMatch(/animation:\s*'(shift|fade)'|transitionSpec|sceneStyleInterpolator/);
  });

  it('slides without fading', () => {
    expect(code('components/tab-swipe.tsx')).not.toMatch(/opacity/);
  });
});
