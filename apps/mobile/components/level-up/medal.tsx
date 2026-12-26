/**
 * A Level Up medal or badge: the picture, slowly turning in the light, with a few
 * glints that come and go. With `spins`, a tap turns it once all the way round.
 * With `reveals` it starts grey and turns over into its colours.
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
import { BADGE_ART, BADGE_ART_LOCKED, LEVEL_ART, LEVEL_ART_LOCKED, STAR_ART } from '@/lib/level-up-art';

/** When a `reveals` medal is edge-on and its colours take over, in ms. */
export const REVEAL_AT = 1000;
const REVEAL_TURN = 1000;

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
  star,
  size,
  locked,
  alive,
  spins,
  reveals,
  style,
}: {
  /** A LEVELS key. Give this or `badge`. */
  level?: string;
  badge?: BadgeKey;
  /** The gold star instead of a medal. It has no grey twin. */
  star?: boolean;
  size: number;
  locked?: boolean;
  alive?: boolean;
  /** Leave off inside something that is itself a button. */
  spins?: boolean;
  /** Not earned yet, but shown as it will look. Needs `alive`; not with `locked`. */
  reveals?: boolean;
  style?: ViewStyle;
}) {
  const still = useReducedMotion();
  const sway = useSharedValue(0);
  const spin = useSharedValue(0);
  const moving = !!alive && !locked && !still;
  const grey = useSharedValue(reveals && !still ? 1 : 0);

  useEffect(() => {
    if (!reveals || !moving) return;
    // Half way through the first half turn it is edge-on and nobody can see the
    // swap: with this easing that is 0.397 of the way through the turn.
    const start = REVEAL_AT - REVEAL_TURN * 0.397;
    spin.value = withDelay(start, withTiming(1, { duration: REVEAL_TURN, easing: Easing.inOut(Easing.cubic) }, (done) => {
      if (done) spin.value = 0;
    }));
    grey.value = withDelay(REVEAL_AT, withTiming(0, { duration: 1 }));
    return () => {
      cancelAnimation(spin);
      cancelAnimation(grey);
    };
  }, [reveals, moving, spin, grey]);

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

  const greyed = useAnimatedStyle(() => ({ opacity: grey.value }));
  const coloured = useAnimatedStyle(() => ({ opacity: 1 - grey.value }));

  const art = (off: boolean) =>
    star ? STAR_ART : badge ? (off ? BADGE_ART_LOCKED : BADGE_ART)[badge] : level ? (off ? LEVEL_ART_LOCKED : LEVEL_ART)[level] : undefined;
  const source = art(!!locked);
  if (!source) return null;
  const picture = <Image source={source} contentFit="contain" accessible={false} style={{ width: size, height: size }} />;

  if (!moving) return <View style={[{ width: size, height: size }, style]}>{picture}</View>;
  const medal = (
    <Animated.View style={turning}>
      {reveals ? (
        <>
          <Animated.View style={coloured}>{picture}</Animated.View>
          <Animated.View style={[{ position: 'absolute' }, greyed]}>
            <Image source={art(true)} contentFit="contain" accessible={false} style={{ width: size, height: size }} />
          </Animated.View>
        </>
      ) : picture}
      {GLINTS.map((g) => (
        <Glint key={g.delay} {...g} delay={g.delay + (reveals ? REVEAL_AT : 0)} box={size} />
      ))}
    </Animated.View>
  );
  // `collapsable={false}` keeps this box as a layer of its own. Without it React
  // Native drops the box, the turning medal lands next to the card's other layers,
  // and iOS cuts them all in two along the medal's axis: half the medal, the bar
  // and the text go missing. Anything with a `rotateY` needs the same box.
  if (!spins) return <View collapsable={false} style={[{ width: size, height: size }, style]}>{medal}</View>;
  return (
    <Pressable
      collapsable={false}
      accessible={false}
      importantForAccessibility="no"
      onPress={() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft);
        spin.value = 0;
        // `done` is not optional. Writing to `spin` cancels the animation it holds,
        // and cancelling calls this again: without the check it calls itself until
        // the stack runs out, and that closes the app.
        spin.value = withTiming(1, { duration: 900, easing: Easing.out(Easing.cubic) }, (done) => {
          if (done) spin.value = 0;
        });
      }}
      style={[{ width: size, height: size }, style]}
    >
      {medal}
    </Pressable>
  );
}
