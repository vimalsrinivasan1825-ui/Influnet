/**
 * Influnet Pro as a gold bar with a slow shine. Profile, Settings, Home and
 * the side menu use it. Draws nothing where plans do not exist (paid plans off, or a brand).
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useRouter } from 'expo-router';
import { ChevronRight, Crown } from 'lucide-react-native';
import { useEntitlements } from '@/lib/use-entitlements';
import { HIDE_PRO_PURCHASE } from '@/lib/use-upgrade';
import { PressableScale, Txt } from '@/components/ui';

const INK = '#3A2500';

export function ProBar({ offerOnly = false, onOpen, paused = false }: {
  /** Only where Pro can be bought and is not yet. */
  offerOnly?: boolean;
  /** Also run when it is tapped. */
  onOpen?: () => void;
  /** Out of sight for now: no shine. */
  paused?: boolean;
}) {
  const router = useRouter();
  const { isPro, enabled, entitlements } = useEntitlements();
  const still = useReducedMotion();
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

  if (!enabled || !entitlements || entitlements.billingApplies === false) return null;
  if (offerOnly && (isPro || HIDE_PRO_PURCHASE)) return null;
  const line = isPro ? 'Everything is unlocked' : HIDE_PRO_PURCHASE ? 'You’re on the Free plan' : 'See what you get';

  return (
    <PressableScale onPress={() => {
        router.push('/billing');
        onOpen?.();
      }} accessibilityRole="button" accessibilityLabel={`Influnet Pro. ${line}.`}>
      <View style={{ borderRadius: 24, boxShadow: '0px 8px 20px -8px rgba(217,152,28,0.7)' }}>
        <View
          onLayout={(e) => {
            const { width: w, height: h } = e.nativeEvent.layout;
            setSize((p) => (p.w === w && p.h === h ? p : { w, h }));
          }}
          style={{ borderRadius: 24, overflow: 'hidden', backgroundColor: '#F5C64A', borderWidth: 1, borderColor: '#E0A62F', flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, paddingLeft: 14, paddingRight: 16 }}
        >
          <Svg width={size.w} height={size.h} style={{ position: 'absolute', left: 0, top: 0 }}>
            <Defs>
              <LinearGradient id="proBar" x1="0" y1="0" x2="1" y2="0.4">
                <Stop offset="0" stopColor="#FFE9A3" />
                <Stop offset="0.5" stopColor="#F5C64A" />
                <Stop offset="1" stopColor="#DFA02A" />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill="url(#proBar)" />
          </Svg>
          {still ? null : (
            <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: -10, bottom: -10, left: 0, width: size.w * 0.3 }, shine]}>
              <Svg width="100%" height="100%">
                <Defs>
                  <LinearGradient id="proShine" x1="0" y1="0" x2="1" y2="0">
                    <Stop offset="0" stopColor="#ffffff" stopOpacity={0} />
                    <Stop offset="0.5" stopColor="#ffffff" stopOpacity={0.85} />
                    <Stop offset="1" stopColor="#ffffff" stopOpacity={0} />
                  </LinearGradient>
                </Defs>
                <Rect x="0" y="0" width="100%" height="100%" fill="url(#proShine)" />
              </Svg>
            </Animated.View>
          )}
          <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: INK, alignItems: 'center', justifyContent: 'center' }}>
            <Crown size={21} color="#FFD866" />
          </View>
          <View style={{ flex: 1 }}>
            <Txt variant="title3" style={{ color: INK, fontWeight: '800' }}>Influnet Pro</Txt>
            <Txt variant="footnote" style={{ color: INK, fontWeight: '600' }}>{line}</Txt>
          </View>
          <ChevronRight size={20} color={INK} />
        </View>
      </View>
    </PressableScale>
  );
}
