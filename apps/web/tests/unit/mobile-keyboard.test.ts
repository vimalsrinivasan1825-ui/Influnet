/**
 * The keyboard must not cover the field being typed in.
 *
 * Pages: `ScreenScroll` and `KeyboardAvoider` handle it. Pop-ups: `Sheet` does.
 * Both work only if screens go through them, and `Sheet` only if the library is
 * not told that Android resizes the window: the app draws edge to edge, so it does
 * not, and every field in a sheet sat under the keyboard (fixed 2026-12-26).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const MOBILE = join(__dirname, '../../../mobile');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return name.endsWith('.tsx') ? [path] : [];
  });
}

const files = ['app', 'components'].flatMap((d) => sources(join(MOBILE, d))).map((path) => ({
  path: relative(MOBILE, path),
  src: readFileSync(path, 'utf8'),
}));
const sheet = files.find((f) => f.path === 'components/ui/sheet.tsx')!.src;

describe('mobile keyboard', () => {
  it('sheets lift themselves on Android', () => {
    expect(sheet).toContain('android_keyboardInputMode="adjustPan"');
    expect(sheet).not.toContain('android_keyboardInputMode="adjustResize"');
  });

  it('every sheet goes through the shared Sheet', () => {
    const own = files.filter((f) => f.path !== 'components/ui/sheet.tsx' && /<BottomSheet(Modal)?\b/.test(f.src));
    expect(own.map((f) => f.path)).toEqual([]);
  });

  it('no sheet is opened inside a keyboard avoider, which would lift it twice', () => {
    const inside = files.filter((f) =>
      [...f.src.matchAll(/<KeyboardAvoider\b[\s\S]*?<\/KeyboardAvoider>/g)].some((m) => /<(Sheet|ReportSheet)\b/.test(m[0])),
    );
    expect(inside.map((f) => f.path)).toEqual([]);
  });

  it('a page with a field and a bottom bar lifts both together', () => {
    // ScreenScroll lifts only itself. A StickyFooter beside it stays under the keyboard,
    // with its button or its own field, unless one avoider holds them both (2026-12-28).
    const split = files.filter((f) => {
      const page = f.src.replace(/<Sheet\b[\s\S]*?<\/Sheet>/g, '');
      return /<ScreenScroll\b/.test(page) && /<StickyFooter\b/.test(page) && /<Field\b/.test(page) && !/<KeyboardAvoider\b/.test(page);
    });
    expect(split.map((f) => f.path)).toEqual([]);
  });

  it('nothing goes back to a guessed keyboard offset', () => {
    const guessed = files.filter((f) => /<KeyboardAvoidingView\b|keyboardVerticalOffset=/.test(f.src));
    expect(guessed.map((f) => f.path)).toEqual([]);
  });
});
