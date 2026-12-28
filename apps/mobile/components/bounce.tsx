/** Hops up and down for ever: "there is more below". Still for anyone who asked for less motion. */
import { useEffect, type ReactNode } from 'react';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';

export function Bounce({ children }: { children: ReactNode }) {
  const still = useReducedMotion();
  const y = useSharedValue(0);
  useEffect(() => {
    if (still) return;
    y.value = withRepeat(withSequence(
      withTiming(6, { duration: 420, easing: Easing.inOut(Easing.quad) }),
      withTiming(-3, { duration: 420, easing: Easing.inOut(Easing.quad) }),
    ), -1, true);
    return () => cancelAnimation(y);
  }, [still, y]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}
