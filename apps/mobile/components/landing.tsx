/**
 * The parts of a "you did it" moment: something lands with weight, one clean burst
 * goes out from under it, and the words follow.
 *
 * Everything reads ONE clock, in milliseconds, so nothing starts, mounts or draws
 * itself again half way through. The clock is React Native's own Animated with the
 * native driver, on purpose: it moves a view directly on the UI thread. Reanimated on
 * Android makes a new layout tree for every frame (ANDROID_SYNCHRONOUSLY_UPDATE_UI_PROPS
 * is off in the installed builds and cannot be changed by an app update), which is what
 * made the first version of the verified moment lag.
 *
 * Only `transform` and `opacity`, plain coloured views, no Svg and no soft shadows on
 * anything that moves: Android blurs a shadow again for every frame it grows in.
 */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, View, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';

export type Clock = Animated.Value;

/** `f` over `ms` from `at`, written down as points: the native driver cannot call a function. */
export function track(clock: Clock, at: number, ms: number, f: (p: number) => number, steps = Math.ceil(ms / 16)) {
  const points = Array.from({ length: steps + 1 }, (_, i) => i / steps);
  return clock.interpolate({ inputRange: points.map((p) => at + p * ms), outputRange: points.map(f), extrapolate: 'clamp' });
}

const mix = (a: number, b: number, p: number) => a + (b - a) * p;
export const out = (p: number) => 1 - (1 - p) ** 3;
/** 0 to 1, a little past it, and back. */
export const spring = (p: number) => (p >= 1 ? 1 : 1 - Math.exp(-6.5 * p) * Math.cos(p * Math.PI * 2.6));

/** Down, squash, one small hop, rest. `ms` is counted from the start of the fall. */
export const FALL = 460;
const PRESS = 110;
const HOP = 330;
const SETTLE = 260;
/** When it touches down the second time, and when it is still. */
export const TOUCH = FALL + PRESS + HOP;
export const RESTED = TOUCH + SETTLE;

const dip = (p: number, by: number, back: number) => (p < 0.4 ? mix(1 + back, 1 - by, out(p / 0.4)) : mix(1 - by, 1 + back, 1 - Math.cos(((p - 0.4) / 0.6) * Math.PI * 0.5)));

/** Height above the ground, in `far` for the fall and in `size` for the hop. */
function heightAt(ms: number, far: number, size: number) {
  if (ms < FALL) return far * (1 - (ms / FALL) ** 2);
  const u = (ms - FALL - PRESS) / HOP;
  return u > 0 && u < 1 ? size * 0.17 * 4 * u * (1 - u) : 0;
}

function tallAt(ms: number) {
  if (ms < FALL) return 1 + 0.06 * (ms / FALL) ** 2;
  if (ms < FALL + PRESS) return dip((ms - FALL) / PRESS, 0.13, 0.06);
  if (ms < TOUCH) return 1 + 0.06 * Math.abs(1 - (2 * (ms - FALL - PRESS)) / HOP);
  const p = (ms - TOUCH) / SETTLE;
  return p >= 1 ? 1 : 1 + 0.132 * Math.exp(-4.5 * p) * Math.cos(p * Math.PI * 3 + Math.PI * 0.35) * (1 - p);
}

/** The fall itself, for something `size` wide that starts `far` above its place. */
export function fall(clock: Clock, size: number, far: number) {
  const over = (f: (ms: number) => number) => track(clock, 0, RESTED, (p) => f(p * RESTED));
  return {
    // Its foot stays on the ground while it is squashed.
    y: over((ms) => -heightAt(ms, far, size) + ((1 - tallAt(ms)) * size) / 2),
    scaleY: over(tallAt),
    scaleX: over((ms) => 1 + (1 - tallAt(ms)) * 0.7),
    tilt: over((ms) => (ms < FALL ? -9 * (1 - (ms / FALL) ** 2) : 0)).interpolate({ inputRange: [-9, 0], outputRange: ['-9deg', '0deg'] }),
    /** 1 on the ground, less the higher it is: for the shadow under it. */
    near: over((ms) => 1 - Math.min(1, heightAt(ms, far, size) / (size * 0.6))),
  };
}

const PIECES = 16;

/** One burst: fat dashes and dots, straight out, gone in half a second. */
export function Burst({ clock, at, size, colors }: { clock: Clock; at: number; size: number; colors: string[] }) {
  const pieces = useMemo(() => {
    // Three kinds at three distances, so it reads as thrown and not as a clock face.
    const one = (dash: boolean, reach: number, ms: number) => {
      return {
        dash,
        y: track(clock, at, ms, (p) => -size * mix(0.4, reach, out(p))),
        // Nothing, full size at once, then away to nothing: no fading grey bits.
        scale: track(clock, at, ms, (p) => (p < 0.12 ? p / 0.12 : p < 0.45 ? 1 : (1 - (p - 0.45) / 0.55) ** 1.4)),
      };
    };
    const kinds = [one(true, 0.96, 560), one(false, 0.82, 520), one(true, 0.84, 500), one(false, 1.02, 640)];
    return Array.from({ length: PIECES }, (_, i) => ({ ...kinds[i % 4], turn: `${((i + 0.4) * 360) / PIECES}deg`, color: colors[i % colors.length] }));
  }, [clock, at, size, colors]);
  const w = size * 0.06;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', width: 0, height: 0 }}>
      {pieces.map(({ dash, turn, color, y, scale }) => {
        const h = dash ? w * 2.6 : w * 1.3;
        const wide = dash ? w : h;
        return <Animated.View key={turn} style={{ position: 'absolute', left: -wide / 2, top: -h / 2, width: wide, height: h, borderRadius: h, backgroundColor: color, transform: [{ rotate: turn }, { translateY: y }, { scale }] }} />;
      })}
    </View>
  );
}

/** A flat circle: one that springs out and stays, and one that runs on past it and is gone. */
export function Ground({ clock, at, size, color, wave }: { clock: Clock; at: number; size: number; color: string; wave: string }) {
  const v = useMemo(() => ({
    disc: track(clock, at, 560, spring),
    run: track(clock, at, 640, (p) => mix(0.5, 1.3, out(p))),
    fade: track(clock, at, 640, (p) => (p <= 0 ? 0 : 0.75 * (1 - p))),
  }), [clock, at]);
  const circle: ViewStyle = { position: 'absolute', width: size, height: size, borderRadius: size / 2 };
  return (
    <>
      <Animated.View pointerEvents="none" style={[circle, { backgroundColor: wave, opacity: v.fade, transform: [{ scale: v.run }] }]} />
      <Animated.View pointerEvents="none" style={[circle, { backgroundColor: color, transform: [{ scale: v.disc }] }]} />
    </>
  );
}

/** Comes up into place, with a small overshoot. */
export function useRise(clock: Clock, at: number, by = 26, from = 1) {
  return useMemo(() => ({
    opacity: track(clock, at, 160, (p) => p),
    transform: [{ translateY: track(clock, at, 460, (p) => by * (1 - spring(p))) }, { scale: track(clock, at, 460, (p) => mix(from, 1, spring(p))) }],
  }), [clock, at, by, from]);
}

/**
 * The clock of one moment. It waits for `ready` (the picture is decoded, the window is
 * up), runs once, and `skip` brings everything home quickly. `beats` are the vibrations.
 */
export function useMoment({ length, still, ready, beats, onRest }: {
  length: number;
  still: boolean;
  ready: boolean;
  beats: [at: number, hit: () => Promise<void>][];
  onRest?: () => void;
}) {
  const clock = useRef(new Animated.Value(still ? length : 0)).current;
  const began = useRef(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const last = useRef({ beats, onRest });
  last.current = { beats, onRest };

  const hush = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  }, []);

  useEffect(() => {
    if (!ready || began.current) return;
    began.current = Date.now();
    if (still) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      return;
    }
    timers.current = last.current.beats.map(([at, hit]) => setTimeout(() => void hit().catch(() => {}), at));
    Animated.timing(clock, { toValue: length, duration: length, easing: Easing.linear, useNativeDriver: true }).start(({ finished }) => {
      if (finished) last.current.onRest?.();
    });
  }, [ready, still, clock, length]);

  useEffect(() => () => {
    hush();
    clock.stopAnimation();
  }, [clock, hush]);

  /** True when it had something to skip. */
  const skip = useCallback(() => {
    const gone = Date.now() - began.current;
    if (still || (began.current && gone >= length)) return false;
    // Pressed before it began: it never will.
    began.current = Date.now() - length;
    hush();
    Animated.timing(clock, { toValue: length, duration: 240, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(({ finished }) => {
      if (finished) last.current.onRest?.();
    });
    return true;
  }, [clock, hush, length, still]);

  return { clock, skip };
}
