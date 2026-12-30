/**
 * India's landmarks in a row. The one for the place being typed slides to the middle
 * and stands up; its neighbours wait small at the sides. Swipe it and the one
 * left in the middle is chosen, with a tick for each one that passes.
 */
import { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import { Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, Easing, interpolate, runOnJS, useAnimatedReaction, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { PLACE_ORDER, placeArt, STATE_ART, type StateName } from '@influnet/core';
import { PLACE_ART } from '@/lib/place-art';
import { useTick } from '@/lib/use-tick';

const One = memo(function One({ i, at, size, source, name, onPick }: { i: number; at: SharedValue<number>; size: number; source: number; name: StateName; onPick: (s: StateName) => void }) {
  const step = size * 0.8;
  const style = useAnimatedStyle(() => {
    const off = i - at.value;
    const far = Math.abs(off);
    return {
      opacity: far > 3 ? 0 : interpolate(far, [0, 1, 2.6], [1, 0.45, 0], 'clamp'),
      zIndex: far < 0.5 ? 2 : 1,
      transform: [{ translateX: off * step }, { translateY: interpolate(far, [0, 1], [0, size * 0.12], 'clamp') }, { scale: interpolate(far, [0, 1, 2], [1, 0.56, 0.46], 'clamp') }],
    };
  });
  return (
    <Animated.View style={[{ position: 'absolute', width: size, height: size }, style]}>
      <Pressable onPress={() => onPick(name)} accessibilityRole="button" accessibilityLabel={`${name}, ${STATE_ART[name].shows}`}>
        <Image source={source} contentFit="contain" accessible={false} style={{ width: size, height: size }} />
      </Pressable>
    </Animated.View>
  );
});

export function PlaceStrip({ state, city, size, onPick, onPass }: {
  state: string | null;
  city: string;
  size: number;
  onPick: (s: StateName) => void;
  /** The one passing the middle while a finger moves the strip; null once it rests. */
  onPass: (s: StateName | null) => void;
}) {
  const still = useReducedMotion();
  const { tick, sound } = useTick();
  const target = useMemo(() => {
    const i = PLACE_ORDER.indexOf(state as StateName);
    return i < 0 ? PLACE_ORDER.indexOf('Delhi') : i;
  }, [state]);
  const at = useSharedValue(target);
  const from = useSharedValue(target);
  const byHand = useSharedValue(false);
  useEffect(() => {
    // Long trips take longer, but never long: the next letter may send it back.
    const far = Math.abs(at.value - target);
    if (far < 0.01) return;
    byHand.value = false;
    at.value = still ? target : withTiming(target, { duration: Math.min(900, 380 + far * 45), easing: Easing.out(Easing.cubic) });
    return () => cancelAnimation(at);
  }, [target, still, at, byHand]);

  // Kept in a ref so the 36 pictures do not redraw each time one passes.
  const now = useRef({ state, onPick, onPass });
  now.current = { state, onPick, onPass };
  const choose = useCallback((name: StateName) => now.current.onPick(name), []);
  const passed = useCallback((i: number, hand: boolean) => {
    tick();
    if (hand) now.current.onPass(PLACE_ORDER[i]);
  }, [tick]);
  const rested = useCallback((i: number) => {
    const { state: had, onPick: pick, onPass: pass } = now.current;
    pass(null);
    // Back where it started keeps the city they typed.
    if (PLACE_ORDER[i] !== had) pick(PLACE_ORDER[i]);
  }, []);
  useAnimatedReaction(() => Math.round(at.value), (i, before) => {
    if (before !== null && i !== before) runOnJS(passed)(i, byHand.value);
  });

  const step = size * 0.8;
  const end = PLACE_ORDER.length - 1;
  const pan = useMemo(() => Gesture.Pan()
    .activeOffsetX([-8, 8])
    .failOffsetY([-14, 14])
    .onStart(() => {
      cancelAnimation(at);
      from.value = at.value;
      byHand.value = true;
    })
    .onUpdate((e) => {
      at.value = Math.max(-0.35, Math.min(end + 0.35, from.value - e.translationX / step));
    })
    .onEnd((e) => {
      const to = Math.max(0, Math.min(end, Math.round(at.value - (e.velocityX * 0.22) / step)));
      const far = Math.abs(to - at.value);
      at.value = withTiming(to, { duration: Math.min(1100, 260 + far * 110), easing: Easing.out(Easing.cubic) }, (done) => {
        if (done) runOnJS(rested)(to);
      });
    }), [at, from, byHand, end, step, rested]);

  return (
    <GestureDetector gesture={pan}>
      <View style={{ height: size, alignItems: 'center', overflow: 'hidden' }}>
        {PLACE_ORDER.map((name, i) => {
          const art = i === target && state ? placeArt({ city, state: name }) : STATE_ART[name];
          return <One key={name} i={i} at={at} size={size} source={PLACE_ART[art.key] as number} name={name} onPick={choose} />;
        })}
        {sound}
      </View>
    </GestureDetector>
  );
}
