/**
 * Pro's gold: the metal, a slow band of light across it, a frame made of it and
 * the PRO chip. Everything Pro in the app is drawn with these, so it is one gold.
 */
import { useEffect, useId, useState, type ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Crown } from 'lucide-react-native';
import { Txt } from '@/components/ui';

export const GOLD = { light: '#FFE9A3', mid: '#F5C64A', deep: '#DFA02A', edge: '#E0A62F', ink: '#3A2500' };

/** Gold with the light passing over it. Fills its parent, which must clip. */
export function GoldGround({ paused = false }: { /** Out of sight for now: no shine. */ paused?: boolean }) {
  const still = useReducedMotion();
  const id = useId().replace(/\W/g, '');
  const [size, setSize] = useState({ w: 0, h: 0 });
  const at = useSharedValue(-0.5);

  useEffect(() => {
    if (still || paused || size.w === 0) return;
    at.value = withRepeat(
      withSequence(
        withTiming(-0.5, { duration: 0 }),
        withDelay(900, withTiming(1.3, { duration: 1400, easing: Easing.inOut(Easing.ease) })),
        withDelay(1600, withTiming(1.3, { duration: 0 })),
      ),
      -1,
      false,
    );
    return () => cancelAnimation(at);
  }, [still, paused, size.w, at]);
  const shine = useAnimatedStyle(() => ({ transform: [{ translateX: at.value * size.w }, { skewX: '-16deg' }] }));

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: GOLD.mid }]}
      onLayout={(e) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        setSize((p) => (p.w === w && p.h === h ? p : { w, h }));
      }}
    >
      <Svg width={size.w} height={size.h}>
        <Defs>
          <LinearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="0.4">
            <Stop offset="0" stopColor={GOLD.light} />
            <Stop offset="0.5" stopColor={GOLD.mid} />
            <Stop offset="1" stopColor={GOLD.deep} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#g${id})`} />
      </Svg>
      {still || size.w === 0 ? null : (
        <Animated.View style={[{ position: 'absolute', top: -10, bottom: -10, left: 0, width: size.w * 0.3 }, shine]}>
          <Svg width="100%" height="100%">
            <Defs>
              <LinearGradient id={`s${id}`} x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor="#ffffff" stopOpacity={0} />
                <Stop offset="0.5" stopColor="#ffffff" stopOpacity={0.85} />
                <Stop offset="1" stopColor="#ffffff" stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill={`url(#s${id})`} />
          </Svg>
        </Animated.View>
      )}
    </View>
  );
}

/** A gold edge with the light running round it, about anything with round corners. */
export function GoldFrame({ on, radius, width = 2.5, paused, style, children }: {
  /** Off draws the children alone, so a caller needs no second branch. */
  on: boolean;
  /** Of what is inside. */
  radius: number;
  width?: number;
  paused?: boolean;
  style?: ViewStyle;
  children: ReactNode;
}) {
  if (!on) return <View style={style}>{children}</View>;
  return (
    <View style={[{ borderRadius: radius + width, boxShadow: '0px 10px 26px -10px rgba(217,152,28,0.75)' }, style]}>
      <View style={{ borderRadius: radius + width, overflow: 'hidden', padding: width }}>
        <GoldGround paused={paused} />
        {children}
      </View>
    </View>
  );
}

export function ProChip({ paused }: { paused?: boolean }) {
  return (
    <View accessible accessibilityLabel="Influnet Pro" style={{ height: 24, borderRadius: 12, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 7, paddingRight: 9 }}>
      <GoldGround paused={paused} />
      <View><Crown size={13} strokeWidth={2.4} color={GOLD.ink} /></View>
      <Txt variant="caption" style={{ color: GOLD.ink, fontWeight: '700' }}>Pro</Txt>
    </View>
  );
}
