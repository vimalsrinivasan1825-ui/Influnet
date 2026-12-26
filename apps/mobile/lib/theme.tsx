/**
 * Theme access for the whole app.
 *
 * The web dashboard re-tints itself per role by swapping CSS custom properties
 * on a wrapper class (.theme-creator etc). React Native has no cascade, so the
 * equivalent is a context: the shell picks an accent from the signed-in role
 * and every primitive reads `useTheme()` instead of hard-coding a brand colour.
 *
 * Styling is plain StyleSheet rather than NativeWind. Role accents have to
 * change at runtime, which is exactly the case where utility classes fight you
 * — and it keeps the bundle free of a Babel/Metro transform that has to track
 * every RN release.
 */
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { Platform, useColorScheme, useWindowDimensions, type ViewStyle } from 'react-native';
import {
  accentForRole,
  accents,
  palette,
  radii,
  shadows,
  spacing,
  typography,
  type BrandAccent,
} from '@influnet/tokens';

/** Widened from the `as const` literals so a dark palette can satisfy it. */
export type Palette = { [K in keyof typeof palette]: string };

export interface Theme {
  color: Palette & BrandAccent;
  scheme: 'light' | 'dark';
  spacing: typeof spacing;
  radii: typeof radii;
  typography: typeof typography;
  shadows: Record<keyof typeof shadows, ViewStyle>;
  /** 1 on the phone the app is drawn for (390 wide) and up, less on a narrower one. `Txt` applies it. */
  textScale: number;
}

/**
 * Dark ground for the screens that follow the phone's appearance — the intro,
 * the creator/business choice and log in (SchemeThemeProvider). The rest of
 * the app is designed light-only and stays on `palette`.
 *
 * Note `white` stays white: it means "text on a filled pink/ink surface",
 * which is white in both schemes.
 */
const darkPalette: Palette = {
  ...palette,
  surface: '#111114',
  surfaceCard: '#1c1c21',
  surfaceMuted: '#232329',
  hairline: 'rgba(255,255,255,0.08)',
  hairlineStrong: 'rgba(255,255,255,0.16)',
  content: '#f4f4f6',
  contentSoft: '#c9c9d1',
  contentMuted: '#9a9aa4',
  okSoft: 'rgba(52,199,123,0.14)',
  dangerSoft: 'rgba(220,38,38,0.16)',
  warnSoft: 'rgba(245,181,68,0.14)',
};

function buildTheme(accent: BrandAccent, scheme: 'light' | 'dark' = 'light'): Theme {
  return {
    color: { ...(scheme === 'dark' ? darkPalette : palette), ...accent },
    scheme,
    spacing,
    radii,
    typography,
    shadows,
    textScale: 1,
  };
}

/** The width every screen is drawn at. */
const DESIGN_WIDTH = 390;

const textScaleFor = (width: number) => Math.min(1, Math.max(0.82, width / DESIGN_WIDTH));

export const defaultTheme = buildTheme(accents.brand);

/**
 * Status colours inside the signed-in app. The app is white, ink and pink only,
 * so "good" is ink, "needs you" is pink, and the words carry the meaning. Red is
 * kept for errors and destructive actions. Signed-out screens keep the shared
 * palette.
 */
export const appStatus = {
  ok: palette.content,
  okSoft: '#ededf0',
  warn: accents.brand.brand,
  warnSoft: accents.brand.brandSoft,
  info: palette.content,
  infoSoft: '#ededf0',
} as const;

/**
 * Three soft shadows and a hair-thin edge, so a card looks lifted off the page.
 * `rgb` is the colour it casts: ink under a white card, the card's own colour
 * under a coloured one. Android draws `boxShadow` from version 9; older phones
 * keep the plain elevation.
 */
export function liftShadow(rgb = '17,17,20', strength = 1): ViewStyle {
  if (Platform.OS === 'android' && Number(Platform.Version) < 28) return shadows.card;
  const at = (alpha: number) => `rgba(${rgb},${(alpha * strength).toFixed(3)})`;
  return {
    boxShadow: `0px 0px 0px 1px ${at(0.035)}, 0px 2px 4px ${at(0.04)}, 0px 10px 22px -6px ${at(0.1)}, 0px 28px 44px -16px ${at(0.2)}`,
  };
}

/**
 * The same lift for something small: a picture tile, a topic. Tighter, because a
 * card's wide falloff under a 76pt tile runs into the label below it.
 */
export function tileShadow(): ViewStyle {
  if (Platform.OS === 'android' && Number(Platform.Version) < 28) return shadows.thumb;
  return {
    boxShadow:
      '0px 0px 0px 1px rgba(17,17,20,0.035), 0px 2px 4px rgba(17,17,20,0.05), 0px 8px 16px -6px rgba(17,17,20,0.16)',
  };
}

/** Signed-in screens only: the entry screens keep the shared, flatter shadows. */
const appShadows: Theme['shadows'] = { ...shadows, card: liftShadow(), raised: liftShadow('17,17,20', 1.15) };

const ThemeContext = createContext<Theme>(defaultTheme);

export function ThemeProvider({ role, children }: { role?: string | null; children: ReactNode }) {
  const textScale = textScaleFor(useWindowDimensions().width);
  const theme = useMemo(() => {
    const base = { ...buildTheme(accentForRole(role)), textScale };
    return role ? { ...base, shadows: appShadows, color: { ...base.color, ...appStatus } } : base;
  }, [role, textScale]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

/**
 * Re-themes its subtree to the phone's light/dark setting. Only wraps the
 * signed-out entry screens.
 *
 * Until a native build ships with app.json `userInterfaceStyle: "automatic"`,
 * iOS/Android report 'light' to a binary built with "light", so this is a
 * no-op on today's installs and switches on by itself after the next build.
 */
export function SchemeThemeProvider({ children }: { children: ReactNode }) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const parent = useContext(ThemeContext);
  const theme = useMemo(
    () => ({ ...buildTheme(
      {
        brand: parent.color.brand,
        brand2: parent.color.brand2,
        brandStrong: parent.color.brandStrong,
        brandSoft: scheme === 'dark' ? 'rgba(217,11,124,0.18)' : parent.color.brandSoft,
        brandRing: parent.color.brandRing,
      },
      scheme,
    ), textScale: parent.textScale }),
    [scheme, parent],
  );
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  return useContext(ThemeContext);
}
