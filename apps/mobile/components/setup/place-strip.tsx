/**
 * India's landmarks in a row. The one for the place being typed slides to the middle
 * and stands up; its neighbours wait small at the sides. Swiping it chooses nothing:
 * a landmark is tapped, or the city is typed.
 */
import { memo, useEffect, useMemo } from 'react';
import { Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import Animated, { cancelAnimation, Easing, interpolate, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { PLACE_ORDER, placeArt, STATE_ART, type StateName } from '@influnet/core';
import { PLACE_ART } from '@/lib/place-art';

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

export function PlaceStrip({ state, city, size, onPick }: { state: string | null; city: string; size: number; onPick: (s: StateName) => void }) {
  const still = useReducedMotion();
  const target = useMemo(() => {
    const i = PLACE_ORDER.indexOf(state as StateName);
    return i < 0 ? PLACE_ORDER.indexOf('Delhi') : i;
  }, [state]);
  const at = useSharedValue(target);
  useEffect(() => {
    // Long trips take longer, but never long: the next letter may send it back.
    const far = Math.abs(at.value - target);
    at.value = still ? target : withTiming(target, { duration: Math.min(900, 380 + far * 45), easing: Easing.out(Easing.cubic) });
    return () => cancelAnimation(at);
  }, [target, still, at]);
  return (
    <View style={{ height: size, alignItems: 'center', overflow: 'hidden' }}>
      {PLACE_ORDER.map((name, i) => {
        const art = i === target && state ? placeArt({ city, state: name }) : STATE_ART[name];
        return <One key={name} i={i} at={at} size={size} source={PLACE_ART[art.key] as number} name={name} onPick={onPick} />;
      })}
    </View>
  );
}
