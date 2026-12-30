/**
 * Every network a creator can add, in one line that keeps moving to the left. In
 * colour once connected and grey until then, so the card shows what is missing
 * (owner, 2026-12-30). React Native's own Animated on purpose: its native driver
 * moves the view without a new layout tree each frame, so it costs a scroll nothing.
 */
import { useEffect, useRef } from 'react';
import { Animated, Easing, View } from 'react-native';
import { Image } from 'expo-image';
import { useIsFocused } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';
import { openNetworks } from '@influnet/core';
import { SOCIAL_ART } from '@/lib/home-art';

/** Connected ones first. */
export function networkOrder(connected: string[]) {
  const all = openNetworks(connected).map((n) => ({ key: n.key as string, label: n.label, on: connected.includes(n.key) })).filter((n) => SOCIAL_ART[n.key]);
  return [...all.filter((n) => n.on), ...all.filter((n) => !n.on)];
}

const GAP = 8;
/** Points a second. Slow enough to read each one. */
const PACE = 16;

/** `width` is what can be seen; the line runs past both ends of it. */
export function NetworkStrip({ connected, width, size, pad }: { connected: string[]; width: number; size: number; pad: number }) {
  const still = useReducedMotion();
  const focused = useIsFocused();
  const nets = networkOrder(connected);
  const loop = nets.length * (size + GAP);
  const x = useRef(new Animated.Value(0)).current;
  const moving = focused && !still;
  useEffect(() => {
    if (!moving) return;
    x.setValue(0);
    const run = Animated.loop(Animated.timing(x, { toValue: -loop, duration: (loop / PACE) * 1000, easing: Easing.linear, useNativeDriver: true }));
    run.start();
    return () => run.stop();
  }, [moving, loop, x]);
  const copies = still ? 1 : Math.ceil(width / loop) + 1;
  return (
    <View pointerEvents="none" style={{ width, height: size, overflow: 'hidden' }}>
      <Animated.View style={{ flexDirection: 'row', gap: GAP, paddingLeft: pad, transform: [{ translateX: x }] }}>
        {Array.from({ length: copies }, (_, c) => nets.map((n) => (
          <Image key={`${c}-${n.key}`} source={SOCIAL_ART[n.key][n.on ? 'on' : 'off']} contentFit="contain" accessible={false} style={{ width: size, height: size }} />
        )))}
      </Animated.View>
    </View>
  );
}
