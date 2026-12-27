/**
 * A soft ring that swells and fades behind a control, to say "tap this one".
 * Sits absolutely behind its sibling, so it never moves the layout. Holds still
 * for anyone who has asked their phone to reduce motion.
 */
import { useEffect } from 'react';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

export function AttentionPulse({ color, radius }: { color: string; radius: number }) {
  const still = useReducedMotion();
  const p = useSharedValue(0);
  useEffect(() => {
    if (still) return;
    p.value = withRepeat(withTiming(1, { duration: 1400, easing: Easing.out(Easing.quad) }), -1);
    return () => cancelAnimation(p);
  }, [still, p]);
  const style = useAnimatedStyle(() => ({
    opacity: still ? 0.2 : 0.45 * (1 - p.value),
    transform: [{ scale: still ? 1.3 : 1 + p.value * 0.8 }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: radius, backgroundColor: color }, style]}
    />
  );
}
