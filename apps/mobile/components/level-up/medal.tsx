/**
 * A Level Up medal or badge: the picture, slowly turning in the light, with a few
 * glints that come and go. With `spins`, a tap turns it once all the way round.
 *
 * `alive` is for the one medal a screen is about. Everything in a list or a grid
 * stays still, both because twenty moving things is noise and because a phone has
 * to draw them.
 */
import { useEffect } from 'react';
import { Pressable, View, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import Svg, { Path } from 'react-native-svg';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import type { BadgeKey } from '@influnet/core';
import { BADGE_ART, BADGE_ART_LOCKED, LEVEL_ART, LEVEL_ART_LOCKED } from '@/lib/level-up-art';

/** Where the glints sit, as shares of the picture, and when each one comes. */
const GLINTS = [
  { x: 0.2, y: 0.24, size: 0.15, delay: 300 },
  { x: 0.78, y: 0.16, size: 0.11, delay: 1500 },
  { x: 0.72, y: 0.7, size: 0.13, delay: 2600 },
];

function Glint({ x, y, size, delay, box }: (typeof GLINTS)[number] & { box: number }) {
  const v = useSharedValue(0);
  useEffect(() => {
    v.value = withDelay(
      delay,
      withRepeat(
        withSequence(
          withTiming(1, { duration: 420, easing: Easing.out(Easing.quad) }),
          withTiming(0, { duration: 620, easing: Easing.in(Easing.quad) }),
          withDelay(2400, withTiming(0, { duration: 1 })),
        ),
        -1,
      ),
    );
    return () => cancelAnimation(v);
  }, [v, delay]);
  const style = useAnimatedStyle(() => ({
    opacity: v.value,
    transform: [{ scale: 0.3 + v.value * 0.7 }, { rotate: `${v.value * 45}deg` }],
  }));
  const s = box * size;
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: box * x - s / 2, top: box * y - s / 2, width: s, height: s }, style]}>
      <Svg width={s} height={s} viewBox="0 0 24 24">
        <Path d="M12 0C12.9 7.2 15.9 11.1 24 12 15.9 12.9 12.9 16.8 12 24 11.1 16.8 8.1 12.9 0 12 8.1 11.1 11.1 7.2 12 0Z" fill="#fff" />
      </Svg>
    </Animated.View>
  );
}

export function Medal({
  level,
  badge,
  size,
  locked,
  alive,
  spins,
  style,
}: {
  /** A LEVELS key. Give this or `badge`. */
  level?: string;
  badge?: BadgeKey;
  size: number;
  locked?: boolean;
  alive?: boolean;
  /** Leave off inside something that is itself a button. */
  spins?: boolean;
  style?: ViewStyle;
}) {
  const still = useReducedMotion();
  const sway = useSharedValue(0);
  const spin = useSharedValue(0);
  const moving = !!alive && !locked && !still;

  useEffect(() => {
    if (!moving) return;
    sway.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 2200, easing: Easing.inOut(Easing.sin) }),
        withTiming(-1, { duration: 2200, easing: Easing.inOut(Easing.sin) }),
      ),
      -1,
      true,
    );
    return () => cancelAnimation(sway);
  }, [moving, sway]);

  const turning = useAnimatedStyle(() => ({
    transform: [
      { perspective: 700 },
      { translateY: sway.value * size * 0.018 },
      { rotateY: `${sway.value * 11 + spin.value * 360}deg` },
    ],
  }));

  const source = badge
    ? (locked ? BADGE_ART_LOCKED : BADGE_ART)[badge]
    : level
      ? (locked ? LEVEL_ART_LOCKED : LEVEL_ART)[level]
      : undefined;
  if (!source) return null;
  const picture = <Image source={source} contentFit="contain" accessible={false} style={{ width: size, height: size }} />;

  if (!moving) return <View style={[{ width: size, height: size }, style]}>{picture}</View>;
  const medal = (
    <Animated.View style={turning}>
      {picture}
      {GLINTS.map((g) => (
        <Glint key={g.delay} {...g} box={size} />
      ))}
    </Animated.View>
  );
  if (!spins) return <View style={[{ width: size, height: size }, style]}>{medal}</View>;
  return (
    <Pressable
      accessible={false}
      importantForAccessibility="no"
      onPress={() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft);
        spin.value = 0;
        spin.value = withTiming(1, { duration: 900, easing: Easing.out(Easing.cubic) }, () => {
          spin.value = 0;
        });
      }}
      style={[{ width: size, height: size }, style]}
    >
      {medal}
    </Pressable>
  );
}
