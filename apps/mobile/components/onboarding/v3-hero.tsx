/**
 * Mobile v3 onboarding building blocks (docs/design/mobile-v3, screens
 * intro1-3, role, auth).
 *
 * A tinted hero that fades into the page colour, a soft white glow, three
 * accent sparkles, and the cut-out illustration rising into place. The tint is
 * the role accent (pink creator, purple business) mixed into the page colour,
 * so the same component works in light and dark.
 *
 * Drawn with react-native-svg + Reanimated, both already in the binary, so the
 * whole thing ships over the air.
 */
import { useEffect, type ReactNode } from 'react';
import { View, useWindowDimensions } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import Svg, { Defs, G, LinearGradient, Mask, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { Image } from 'expo-image';
import { useTheme } from '@/lib/theme';

export const CREATOR_PINK = '#FF2E88';
export const BUSINESS_PURPLE = '#7B4DFF';

/** Mix `fg` into `bg` at `pct` (0–1). Both #rrggbb. */
export function mix(fg: string, bg: string, pct: number) {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const a = p(fg);
  const b = p(bg);
  const c = a.map((v, i) => Math.round(v * pct + b[i] * (1 - pct)));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** Prototype page colour: #fff light, #0B0B10 dark. */
export function useV3() {
  const t = useTheme();
  const dark = t.scheme === 'dark';
  return {
    t,
    dark,
    bg: dark ? '#0B0B10' : '#FFFFFF',
    surface: dark ? '#15151D' : '#F6F6F9',
    card: dark ? '#17171F' : '#FFFFFF',
    line: dark ? '#24242E' : '#EEEEF3',
    ink: dark ? '#F4F4F8' : '#0C0C12',
    ink2: dark ? '#A9A9BC' : '#5A5A6E',
    ink3: dark ? '#6E6E84' : '#9C9CB0',
    onInk: dark ? '#0B0B10' : '#FFFFFF',
  };
}

const STAR = 'M12 0c.9 7.2 4 10.6 12 12-8 1.4-11.1 4.8-12 12-.9-7.2-4-10.6-12-12 8-1.4 11.1-4.8 12-12z';

function Sparkle({ x, y, size, delay, opacity, color }: { x: number; y: number; size: number; delay: number; opacity: number; color: string }) {
  const reduced = useReducedMotion();
  const s = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (!reduced) s.value = withDelay(delay, withSpring(1, { damping: 9, stiffness: 160 }));
  }, [reduced, delay, s]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return (
    <Animated.View style={[{ position: 'absolute', left: x, top: y, width: size, height: size, opacity }, style]}>
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path d={STAR} fill={color} />
      </Svg>
    </Animated.View>
  );
}

/** Rises and fades in once, like `obin` in the prototype. */
export function Rise({ children, delay = 100, dy = 18, style, noScale }: { children: ReactNode; delay?: number; dy?: number; style?: object; noScale?: boolean }) {
  const reduced = useReducedMotion();
  const p = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (!reduced) p.value = withDelay(delay, withTiming(1, { duration: 700, easing: Easing.bezier(0.2, 0.8, 0.2, 1) }));
  }, [reduced, delay, p]);
  const a = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateY: (1 - p.value) * dy }, { scale: 1 }] }));
  return <Animated.View style={[a, style]}>{children}</Animated.View>;
}

/** Pops in with a bounce, like `tilein`. */
export function Pop({ children, delay = 450, style }: { children: ReactNode; delay?: number; style?: object }) {
  const reduced = useReducedMotion();
  const p = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (!reduced) p.value = withDelay(delay, withSpring(1, { damping: 11, stiffness: 150 }));
  }, [reduced, delay, p]);
  const a = useAnimatedStyle(() => ({ opacity: Math.min(1, p.value * 1.4), transform: [{ translateY: (1 - p.value) * 10 }, { scale: 0.8 + 0.2 * p.value }] }));
  return <Animated.View style={[a, style]}>{children}</Animated.View>;
}

export function Hero({
  accent,
  height,
  art,
  artTop,
  artHeight,
  artAspect,
  glowTop = 150,
  fadeArt,
}: {
  accent: string;
  height: number;
  art: number;
  artTop: number;
  artHeight: number;
  /** width / height of the artwork file */
  artAspect: number;
  glowTop?: number;
  /** Melt the bottom of the artwork into the page colour. */
  fadeArt?: boolean;
}) {
  const v = useV3();
  const { width } = useWindowDimensions();
  const w = Math.min(width, artHeight * artAspect, 340);
  const c0 = mix(accent, v.bg, 0.26);
  const c1 = mix(accent, v.bg, 0.14);
  const c2 = mix(accent, v.bg, 0.05);
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height }}>
      <Svg width={width} height={height}>
        <Defs>
          <LinearGradient id="hero" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={c0} />
            <Stop offset="0.52" stopColor={c1} />
            <Stop offset="0.8" stopColor={c2} />
            <Stop offset="1" stopColor={v.bg} />
          </LinearGradient>
          <RadialGradient id="glow" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={v.dark ? accent : '#FFFFFF'} stopOpacity={v.dark ? 0.3 : 0.85} />
            <Stop offset="0.66" stopColor={v.dark ? accent : '#FFFFFF'} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x={0} y={0} width={width} height={height} fill="url(#hero)" />
        <Rect x={width / 2 - 180} y={glowTop} width={360} height={360} fill="url(#glow)" />
      </Svg>
      {/* Only the ones inside the picture's area: on a short phone the lower ones would land on the words. */}
      {[
        { x: 34, y: 150, size: 16, delay: 500, opacity: 0.55 },
        { x: width - 50, y: 128, size: 12, delay: 600, opacity: 0.45 },
        { x: width - 40, y: 330, size: 14, delay: 700, opacity: 0.5 },
      ]
        .filter((p) => p.y + p.size + 30 <= height)
        .map((p) => (
          <Sparkle key={p.y} {...p} color={accent} />
        ))}
      <Rise delay={100} style={{ position: 'absolute', top: artTop, left: (width - w) / 2, width: w, height: artHeight }}>
        <Image source={art} style={{ width: w, height: artHeight }} contentFit="contain" />
      </Rise>
      {fadeArt ? (
        // The hero's own gradient and glow, laid back over just the last ~16% of
        // the picture through a soft alpha ramp. It melts the cut edge into the
        // page and matches the background exactly, so there is no visible band.
        <Svg width={width} height={height} style={{ position: 'absolute', top: 0, left: 0 }}>
          <Defs>
            <LinearGradient id="h2" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={c0} />
              <Stop offset="0.52" stopColor={c1} />
              <Stop offset="0.8" stopColor={c2} />
              <Stop offset="1" stopColor={v.bg} />
            </LinearGradient>
            <RadialGradient id="g2" cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={v.dark ? accent : '#FFFFFF'} stopOpacity={v.dark ? 0.3 : 0.85} />
              <Stop offset="0.66" stopColor={v.dark ? accent : '#FFFFFF'} stopOpacity={0} />
            </RadialGradient>
            <LinearGradient id="ramp" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#000" />
              <Stop offset="0.5" stopColor="#737373" />
              <Stop offset="0.81" stopColor="#D1D1D1" />
              <Stop offset="1" stopColor="#FFF" />
            </LinearGradient>
            <Mask id="edge" x={0} y={0} width={width} height={height}>
              <Rect x={0} y={artTop + artHeight * 0.84} width={width} height={artHeight * 0.16 + 2} fill="url(#ramp)" />
            </Mask>
          </Defs>
          <G mask="url(#edge)">
            <Rect x={0} y={0} width={width} height={height} fill="url(#h2)" />
            <Rect x={width / 2 - 180} y={glowTop} width={360} height={360} fill="url(#g2)" />
          </G>
        </Svg>
      ) : null}
    </View>
  );
}

/** The logo tile that sits on the seam between hero and copy. */
export function SeamTile({ top, children }: { top: number; children: ReactNode }) {
  const v = useV3();
  const { width } = useWindowDimensions();
  return (
    <Pop
      style={{
        position: 'absolute',
        left: width / 2 - 46,
        top,
        width: 92,
        height: 92,
        borderRadius: 30,
        backgroundColor: v.card,
        borderWidth: 1,
        borderColor: v.line,
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: '#14091E',
        shadowOpacity: 0.12,
        shadowRadius: 18,
        shadowOffset: { width: 0, height: 12 },
        elevation: 6,
        zIndex: 4,
      }}
    >
      {children}
    </Pop>
  );
}
