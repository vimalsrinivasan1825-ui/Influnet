/**
 * The gold ring about a Pro member's own photo, with a light that keeps going
 * round it. `size` is the whole thing, ring included, so turning Pro on or off
 * never moves what stands beside the photo.
 */
import { useEffect, useId, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import { useEntitlements } from '@/lib/use-entitlements';

const TURN_MS = 3200;

export function ProRing({ size, idle, paused = false, children }: {
  size: number;
  /** A plain ring in this colour while not on Pro. */
  idle?: string;
  /** Out of sight for now: the light stops. */
  paused?: boolean;
  /** Drawn in the space the ring leaves. */
  children: (inner: number) => ReactNode;
}) {
  const { isPro } = useEntitlements();
  const line = size >= 56 ? 3 : 2.5;
  const gap = size >= 56 ? 2.5 : 1.5;

  if (!isPro) {
    if (!idle) return <>{children(size)}</>;
    return <View style={{ borderRadius: size / 2, borderWidth: line - 0.5, borderColor: idle }}>{children(size - (line - 0.5) * 2)}</View>;
  }
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', boxShadow: '0px 0px 10px rgba(240,178,41,0.75)' }}>
      {children(size - (line + gap) * 2)}
      <Ring size={size} line={line} paused={paused} />
    </View>
  );
}

function Ring({ size, line, paused }: { size: number; line: number; paused: boolean }) {
  const still = useReducedMotion();
  const id = useId().replace(/\W/g, '');
  const turn = useSharedValue(0);
  useEffect(() => {
    if (still || paused) return;
    turn.value = 0;
    turn.value = withRepeat(withTiming(1, { duration: TURN_MS, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(turn);
  }, [still, paused, turn]);
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 360}deg` }] }));

  const c = size / 2;
  const r = c - line / 2;
  const round = 2 * Math.PI * r;
  /** One bright stretch, softer at its ends: three arcs, one over the other. */
  const arc = (share: number, opacity: number) => (
    <Circle cx={c} cy={c} r={r} fill="none" stroke="#fff" strokeOpacity={opacity} strokeWidth={line} strokeLinecap="round" strokeDasharray={[round * share, round * (1 - share)]} strokeDashoffset={(round * share) / 2} />
  );
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width={size} height={size}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#FFE48F" />
            <Stop offset="0.45" stopColor="#F2B21F" />
            <Stop offset="0.75" stopColor="#C98308" />
            <Stop offset="1" stopColor="#FFD768" />
          </LinearGradient>
        </Defs>
        <Circle cx={c} cy={c} r={r} fill="none" stroke={`url(#${id})`} strokeWidth={line} />
      </Svg>
      <Animated.View style={[StyleSheet.absoluteFill, spin]}>
        <Svg width={size} height={size}>
          {arc(0.24, 0.3)}
          {arc(0.15, 0.45)}
          {arc(0.06, 0.95)}
        </Svg>
      </Animated.View>
    </View>
  );
}
