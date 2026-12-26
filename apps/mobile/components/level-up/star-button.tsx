/** The star at the top of Home: every star so far, ticked once today's is in. Opens the week. */
import { useEffect, useRef } from 'react';
import { Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { Check } from 'lucide-react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { starStreak } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { STAR_ART } from '@/lib/level-up-art';
import { openStreak, useLevelUp } from '@/lib/level-up';
import { Txt } from '@/components/ui';
import { streakTitle } from './streak-popup';

export function StarButton() {
  const t = useTheme();
  const still = useReducedMotion();
  const l = useLevelUp((s) => s.levelUp);
  const open = useLevelUp((s) => s.card);
  const pop = useSharedValue(1);
  const wasOpen = useRef(false);

  // The pop-up has just closed: its star lands here.
  useEffect(() => {
    if (wasOpen.current && !open && !still) {
      pop.value = withSequence(withTiming(1.35, { duration: 200, easing: Easing.out(Easing.cubic) }), withTiming(1, { duration: 320 }));
    }
    wasOpen.current = open;
  }, [open, still, pop]);
  const star = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));

  if (!l) return null;
  const done = l.stars.opened_today;
  return (
    <Pressable
      onPress={openStreak}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={`${l.stars.total} stars. ${streakTitle(starStreak(l.week), l.week.length)}. ${done ? "Today's star is collected." : "Today's star is not in yet."}`}
      style={({ pressed }) => ({
        height: 44, flexDirection: 'row', alignItems: 'center', gap: 7, paddingLeft: 9, paddingRight: 13, borderRadius: 22,
        backgroundColor: t.color.surfaceCard, borderWidth: 1, borderColor: t.color.hairline, opacity: pressed ? 0.6 : 1,
      })}
    >
      <View collapsable={false}>
        <Animated.View style={star}>
          <Image source={STAR_ART} contentFit="contain" accessible={false} style={{ width: 26, height: 26, opacity: done ? 1 : 0.45 }} />
          {done ? (
            <View style={{ position: 'absolute', right: -4, bottom: -3, width: 16, height: 16, borderRadius: 8, borderWidth: 1.5, borderColor: t.color.surfaceCard, backgroundColor: t.color.brand, alignItems: 'center', justifyContent: 'center' }}>
              <Check size={9} strokeWidth={4} color={t.color.white} />
            </View>
          ) : null}
        </Animated.View>
      </View>
      <Txt variant="bodyStrong" style={{ fontVariant: ['tabular-nums'] }}>{l.stars.total.toLocaleString('en-IN')}</Txt>
    </Pressable>
  );
}
