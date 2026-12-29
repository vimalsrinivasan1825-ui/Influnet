/**
 * The launch screen — mobile v3 (docs/design/mobile-v3: `splash`).
 *
 * Frame 0 is the OS splash: the real mark, 124pt, dead centre on white, so the
 * hand-off from native is invisible. Then, on one clock of about 2.2 seconds:
 *
 *   0.1–0.7s  rings ripple out of the mark and two nodes shoot left and right
 *   0.6–1.4s  the pink panel pours down, a white curved base rises, and the
 *             mark settles onto the seam inside a white tile
 *   1.0–1.8s  the illustration drops in, the dot grid falls, sparkles pop
 *   1.3–2.1s  the wordmark wipes in, then the tagline and the Tecstellar credit
 *
 * The finished splash is held about 5.5s, or until the user taps. If the app is
 * still loading after the animation, a thin progress bar and status line appear at the
 * bottom.
 *
 * Leaving, nothing fades. The pink goes up and the white goes down, with Home
 * already there behind them, while the logo shrinks and flies to its place at the
 * top right of Home. On any other first screen it leaves with the pink.
 * Reduce Motion shows the finished frame and a plain fade.
 */
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  type SharedValue,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Ellipse, Path, Rect } from 'react-native-svg';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePathname } from 'expo-router';
import { useTheme } from '@/lib/theme';
import { homeLogoSpot } from '@/lib/home-hero';
import { introOver } from '@/lib/intro';
import { Txt } from '@/components/ui';
import { LOGO_SOURCE } from './logo';
import { Wordmark, WORDMARK_EM } from './wordmark';
import { TecstellarCredit } from './tecstellar-credit';

const PINK = '#FF068E';
const INK = '#111114';
const NATIVE_MARK = 124; // app.json → expo-splash-screen imageWidth
const ILLUS = require('../../assets/onboarding/v3/illus-collab.png');
const STAR = 'M12 0c.9 7.2 4 10.6 12 12-8 1.4-11.1 4.8-12 12-.9-7.2-4-10.6-12-12 8-1.4 11.1-4.8 12-12z';

/** Animation length. */
const TOTAL = 2250;
/** How long the finished splash is held before it hands over, unless tapped. */
const HOLD = 5500;
/** Hand over regardless of loading. */
const MAX_HOLD = 14000;
/** The pink, the white and the logo are in place by here, so it may leave. */
const SETTLED = 1520;
/** Leaving: the screens part, then the logo lands. */
const LEAVE = 1000;

const easeOut = Easing.bezier(0.2, 0.9, 0.25, 1).factory();
/** Quick away, soft landing. */
const land = Easing.bezier(0.6, 0, 0.15, 1).factory();
const easeInOut = Easing.bezier(0.75, 0, 0.2, 1).factory();

/** 0→1 progress of `clock` (ms) between start and start+dur, eased. */
function seg(clock: number, start: number, dur: number, ease: (n: number) => number) {
  'worklet';
  return ease(Math.min(1, Math.max(0, (clock - start) / dur)));
}

function Sparkle({ clock, x, y, size, at, opacity = 1 }: { clock: SharedValue<number>; x: number; y: number; size: number; at: number; opacity?: number }) {
  const style = useAnimatedStyle(() => {
    const p = seg(clock.value, at, 450, Easing.out(Easing.back(2.2)));
    const tw = clock.value > at + 450 ? 0.85 + 0.15 * Math.cos((clock.value - at) / 420) : 1;
    return { opacity, transform: [{ scale: p * tw }, { rotate: `${clock.value > at + 450 ? Math.sin((clock.value - at) / 420) * 14 : 0}deg` }] };
  });
  return (
    <Animated.View style={[{ position: 'absolute', left: x, top: y, width: size, height: size }, style]}>
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path d={STAR} fill="#fff" />
      </Svg>
    </Animated.View>
  );
}

function DotGrid({ clock, x, y, k }: { clock: SharedValue<number>; x: number; y: number; k: number }) {
  const dots = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) dots.push({ r, c, i: r * 4 + c });
  return (
    <View style={{ position: 'absolute', left: x, top: y, width: 44 * k, height: 44 * k }}>
      {dots.map((d) => (
        <FallingDot key={d.i} clock={clock} d={d} k={k} />
      ))}
    </View>
  );
}
function FallingDot({ clock, d, k }: { clock: SharedValue<number>; d: { r: number; c: number; i: number }; k: number }) {
  const style = useAnimatedStyle(() => {
    const p = seg(clock.value, 1150 + d.i * 28, 520, Easing.bezier(0.3, 1.4, 0.5, 1).factory());
    return { opacity: Math.min(1, p * 2) * (0.35 + ((d.r + d.c) % 3) * 0.2), transform: [{ translateY: (1 - p) * -70 * k }] };
  });
  const s = 4.4 * k;
  return <Animated.View style={[{ position: 'absolute', left: (6 + d.c * 11) * k - s / 2, top: (6 + d.r * 11) * k - s / 2, width: s, height: s, borderRadius: s / 2, backgroundColor: '#fff' }, style]} />;
}

export function BrandSplash({
  canExit,
  fontsReady,
  progress,
  status,
  onReady,
  onDone,
}: {
  canExit: boolean;
  fontsReady: boolean;
  progress: number;
  status: string;
  onReady: () => void;
  onDone: () => void;
}) {
  const reduced = useReducedMotion();
  const { width: W, height: H } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Also by height: a phone browser with its bars and a password prompt leaves little of it.
  const k = Math.min(1.15, W / 390, H / 690);
  const seam = Math.round(H * 0.57);
  const panelH = seam + 60;
  const MARK = 84 * k;
  const TILE = 112 * k;
  const illW = 330 * k;
  const illH = illW * (676 / 900);
  const roomForCredit = H - Math.max(insets.bottom, 16) - 60 > seam + 150 * k + 24;
  const wordSize = (52 * k) / WORDMARK_EM.height;
  const wordW = wordSize * WORDMARK_EM.width;

  const clock = useSharedValue(reduced ? TOTAL : 0);
  const fade = useSharedValue(1);
  /** ms into leaving. */
  const out = useSharedValue(0);
  const t = useTheme();
  const path = usePathname();
  const toHome = path === '/home';
  const flies = useSharedValue(false);
  const spot = homeLogoSpot(W, insets.top, t.spacing.screen);
  const exiting = useRef(false);
  const startedAt = useRef(Date.now());
  const [forceExit, setForceExit] = useState(false);
  const [late, setLate] = useState(false);

  useEffect(() => {
    if (!reduced) clock.value = withTiming(TOTAL + 8000, { duration: TOTAL + 8000, easing: Easing.linear });
    const a = setTimeout(() => setForceExit(true), MAX_HOLD);
    const b = setTimeout(() => setLate(true), TOTAL + 300);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
      cancelAnimation(clock);
    };
  }, [reduced, clock]);

  // However this goes away, Home gets its logo back.
  useEffect(() => introOver, []);

  // Hold the finished splash for HOLD ms; a tap hands over at once (as soon as
  // the app is ready, so nobody is dropped onto a half-loaded screen).
  const [skip, setSkip] = useState(false);
  useEffect(() => {
    if (!canExit && !forceExit) return;
    const go = () => {
      if (exiting.current) return;
      if (reduced) {
        exiting.current = true;
        introOver();
        fade.value = withTiming(0, { duration: 260, easing: Easing.out(Easing.quad) }, (ok) => {
          if (ok) runOnJS(onDone)();
        });
        return;
      }
      // Tapped early, or a slow phone: let the screen finish filling first.
      if (clock.value < SETTLED) {
        timer = setTimeout(go, SETTLED - clock.value + 20);
        return;
      }
      exiting.current = true;
      flies.value = toHome;
      out.value = withTiming(LEAVE, { duration: LEAVE, easing: Easing.linear }, (ok) => {
        if (ok) runOnJS(arrive)();
      });
    };
    // Home's own logo first, this one a moment later: the swap cannot blink.
    const arrive = () => {
      introOver();
      setTimeout(onDone, 50);
    };
    const wait = skip ? 0 : Math.max(0, (reduced ? 1500 : HOLD) - (Date.now() - startedAt.current));
    let timer = setTimeout(go, wait);
    return () => clearTimeout(timer);
  }, [canExit, forceExit, skip, reduced, fade, clock, out, flies, toHome, onDone]);

  // White until it leaves: by then the pink and the white cover everything.
  const root = useAnimatedStyle(() => ({ opacity: fade.value, backgroundColor: out.value > 0 ? 'transparent' : '#fff' }));

  // Ripples + flying nodes (frame 0 is just the mark).
  const ring = (at: number) =>
    // eslint-disable-next-line react-hooks/rules-of-hooks
    useAnimatedStyle(() => {
      const p = seg(clock.value, at, 650, Easing.out(Easing.quad));
      return { opacity: p === 0 || p === 1 ? 0 : 0.5 * (1 - p), transform: [{ scale: 0.55 + p * 1.5 }] };
    });
  const ring1 = ring(120);
  const ring2 = ring(330);
  const nodeL = useAnimatedStyle(() => {
    const p = seg(clock.value, 150, 560, Easing.out(Easing.cubic));
    return { opacity: p === 0 || p === 1 ? 0 : 1 - p * p, transform: [{ translateX: -p * W * 0.34 }, { scale: 1 - p * 0.5 }] };
  });
  const nodeR = useAnimatedStyle(() => {
    const p = seg(clock.value, 150, 560, Easing.out(Easing.cubic));
    return { opacity: p === 0 || p === 1 ? 0 : 1 - p * p, transform: [{ translateX: p * W * 0.34 }, { scale: 1 - p * 0.5 }] };
  });

  const panel = useAnimatedStyle(() => ({
    height: panelH * seg(clock.value, 600, 800, easeInOut),
    transform: [{ translateY: -(panelH + 20) * seg(out.value, 0, 760, easeInOut) }],
  }));
  const base = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - seg(clock.value, 620, 800, easeInOut) + seg(out.value, 0, 760, easeInOut)) * (H - seam + 140) }] }));
  /** The words stand on the white, so they go down with it. */
  const below = useAnimatedStyle(() => ({ transform: [{ translateY: seg(out.value, 0, 760, easeInOut) * (H - seam + 140) }] }));
  /** The logo's way out: up first, then across, so it travels in a curve. */
  const dx = spot.x - W / 2;
  const dy = spot.y - seam;
  const flight = (ms: number) => {
    'worklet';
    if (!flies.value) return { x: 0, y: -(panelH + TILE) * seg(ms, 0, 760, easeInOut), shrink: 0 };
    return { x: dx * seg(ms, 100, 880, land), y: dy * seg(ms, 40, 820, land), shrink: seg(ms, 40, 920, land) };
  };
  const logo = useAnimatedStyle(() => {
    const p = seg(clock.value, 600, 800, easeInOut);
    const at = flight(out.value);
    return {
      transform: [
        { translateX: at.x },
        { translateY: (1 - p) * (H / 2 - seam) + at.y },
        { scale: (1 + (NATIVE_MARK / MARK - 1) * (1 - p)) * (1 + (spot.mark / MARK - 1) * at.shrink) },
      ],
    };
  });
  const tile = useAnimatedStyle(() => {
    const p = seg(clock.value, 1000, 520, Easing.bezier(0.3, 1.5, 0.5, 1).factory());
    const at = flight(out.value);
    return {
      opacity: Math.min(1, p * 1.6),
      // A rounded square that ends as Home's round one.
      borderRadius: 32 * k + (TILE / 2 - 32 * k) * at.shrink,
      shadowOpacity: 0.35 * (1 - at.shrink),
      elevation: 8 * (1 - at.shrink),
      transform: [{ translateX: at.x }, { translateY: at.y }, { scale: (0.7 + 0.3 * p) * (1 + (spot.disc / TILE - 1) * at.shrink) }],
    };
  });
  const illus = useAnimatedStyle(() => {
    const p = seg(clock.value, 1100, 750, Easing.bezier(0.2, 0.9, 0.25, 1.15).factory());
    const float = clock.value > 1900 ? Math.sin((clock.value - 1900) / 800) * -3.5 : 0;
    return { opacity: Math.min(1, p * 1.5), transform: [{ translateY: (1 - p) * -26 + float }, { scale: 0.92 + 0.08 * p }, { rotate: `${(1 - p) * -3}deg` }] };
  });
  const word = useAnimatedStyle(() => {
    const p = seg(clock.value, 1300, 600, Easing.bezier(0.65, 0, 0.25, 1).factory());
    return { width: wordW * p, opacity: p > 0 ? 1 : 0 };
  });
  const tag = useAnimatedStyle(() => {
    const p = seg(clock.value, 1550, 500, Easing.out(Easing.quad));
    return { opacity: p, transform: [{ translateY: (1 - p) * 8 }] };
  });
  const credit = useAnimatedStyle(() => ({ opacity: seg(clock.value, 1750, 500, Easing.out(Easing.quad)) }));

  const logoTop = seam - MARK / 2;
  const ringSize = NATIVE_MARK * 0.9;

  return (
    <Animated.View
      onStartShouldSetResponder={() => true}
      onResponderRelease={() => setSkip(true)}
      accessibilityRole="button"
      accessibilityLabel="Tap to continue"
      style={[StyleSheet.absoluteFill, root]}
    >
      {/* Ripples and nodes sit under the mark, at the native splash's centre. */}
      {[ring1, ring2].map((s, i) => (
        <Animated.View key={i} style={[{ position: 'absolute', left: W / 2 - ringSize / 2, top: H / 2 - ringSize / 2, width: ringSize, height: ringSize, borderRadius: ringSize / 2, borderWidth: 2, borderColor: PINK }, s]} />
      ))}
      {[nodeL, nodeR].map((s, i) => (
        <Animated.View key={i} style={[{ position: 'absolute', left: W / 2 - 7, top: H / 2 - 7, width: 14, height: 14, borderRadius: 7, backgroundColor: PINK }, s]} />
      ))}

      {/* Pink panel pours down from the top. */}
      <Animated.View style={[{ position: 'absolute', left: 0, right: 0, top: 0, overflow: 'hidden', backgroundColor: PINK }, panel]}>
        <View style={{ position: 'absolute', left: -140 * k, top: -160 * k, width: 420 * k, height: 420 * k, borderRadius: 210 * k, backgroundColor: '#FF5BB0', opacity: 0.35 }} />
        <Animated.View style={[{ position: 'absolute', left: (W - illW) / 2, top: 84 * k + insets.top * 0.2, width: illW, height: illH }, illus]}>
          <Image source={ILLUS} style={{ width: illW, height: illH }} contentFit="contain" cachePolicy="memory-disk" transition={0} />
        </Animated.View>
        <DotGrid clock={clock} x={300 * k * (W / 390 > 1 ? 1 : 1)} y={60 * k} k={k} />
        <Sparkle clock={clock} x={40 * k} y={120 * k} size={22 * k} at={1400} />
        <Sparkle clock={clock} x={W - 58 * k} y={96 * k} size={16 * k} at={1480} opacity={0.85} />
        <Sparkle clock={clock} x={W - 38 * k} y={330 * k} size={20 * k} at={1560} />
        <Sparkle clock={clock} x={28 * k} y={350 * k} size={13 * k} at={1640} opacity={0.75} />
      </Animated.View>

      {/* White curved base rises over the panel's lower edge. */}
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, right: 0, top: seam, height: H - seam + 40, overflow: 'visible' }, base]}>
        <Svg width={W} height={H - seam + 40} style={{ position: 'absolute', top: 0 }}>
          <Ellipse cx={W / 2} cy={90} rx={W * 0.8} ry={90} fill="#fff" />
          <Rect x={0} y={90} width={W} height={H} fill="#fff" />
        </Svg>
      </Animated.View>

      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, below]}>
        {/* Wordmark wipes in left to right. */}
        <View style={{ position: 'absolute', left: 0, right: 0, top: seam + 82 * k, alignItems: 'center' }}>
          <View style={{ width: wordW, height: 52 * k, alignItems: 'flex-start' }}>
            <Animated.View style={[{ height: 52 * k, overflow: 'hidden' }, word]}>
              <View style={{ width: wordW }}>
                <Wordmark size={wordSize} color={INK} />
              </View>
            </Animated.View>
          </View>
        </View>

        {fontsReady ? (
          <>
            <Animated.View style={[{ position: 'absolute', left: 0, right: 0, top: seam + 150 * k, alignItems: 'center' }, tag]}>
              <Txt style={{ fontSize: 15, fontWeight: '500', color: '#5A5A6E', letterSpacing: -0.1 }}>Where brands and creators work together</Txt>
            </Animated.View>
            <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, credit]}>
              {roomForCredit ? <TecstellarCredit /> : null}
            </Animated.View>
            {late && !canExit ? (
              <View style={{ position: 'absolute', left: 0, right: 0, top: Math.max(seam + 150 * k + 24, H - Math.max(insets.bottom, 16) - 125), alignItems: 'center', gap: 6 }}>
                <View style={{ width: 120, height: 3, borderRadius: 2, backgroundColor: '#FFE6F3', overflow: 'hidden' }}>
                  <View style={{ width: `${Math.max(8, progress * 100)}%`, height: 3, backgroundColor: PINK }} />
                </View>
                <Txt style={{ fontSize: 12.5, color: '#8A8A95' }}>{status}</Txt>
              </View>
            ) : null}
          </>
        ) : null}
      </Animated.View>

      {/* Tile on the seam, then the mark settling into it. Last, so they fly over everything. */}
      <Animated.View
        style={[
          { position: 'absolute', left: W / 2 - TILE / 2, top: seam - TILE / 2, width: TILE, height: TILE, borderRadius: 32 * k, backgroundColor: '#fff', shadowColor: '#A00050', shadowOpacity: 0.35, shadowRadius: 22, shadowOffset: { width: 0, height: 14 }, elevation: 8 },
          tile,
        ]}
      />
      <Animated.View style={[{ position: 'absolute', left: W / 2 - MARK / 2, top: logoTop, width: MARK, height: MARK, elevation: 9 }, logo]}>
        <Image source={LOGO_SOURCE} style={{ width: MARK, height: MARK }} contentFit="contain" cachePolicy="memory-disk" transition={0} accessibilityLabel="influnet" onDisplay={onReady} onError={onReady} />
      </Animated.View>
    </Animated.View>
  );
}
