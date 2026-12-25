/**
 * "You're at Level 3": the card that meets a creator when they open the app.
 * Once a day, on Home only (openCardDue in @influnet/core). Without a level it
 * invites them to find theirs. X, a tap outside, a swipe down or Back closes it.
 */
import { useCallback, useEffect } from 'react';
import { BackHandler, Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { X } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn, FadeOut, runOnJS, SlideInDown, SlideOutDown, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { levelByNumber, levelCount, levelCountUp, levelProgress, type LevelUp } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { levelCardShown, useLevelUp } from '@/lib/level-up';
import { Button, Txt } from '@/components/ui';
import { LevelBar } from './level-bar';
import { StarCount } from './level-card';
import { Medal } from './medal';
import { TintGround } from './tint-ground';

export function OpenCard({ levelUp, onClose }: { levelUp: LevelUp; onClose: () => void }) {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const still = useReducedMotion();
  const toast = useLevelUp((s) => s.toast);
  const clearToast = useLevelUp((s) => s.clearToast);
  const drag = useSharedValue(0);
  const here = levelByNumber(levelUp.level);
  const { next, fraction, toGo } = here ? levelProgress(here.level, levelUp.followers) : { next: null, fraction: 0, toGo: 0 };

  useEffect(() => {
    levelCardShown();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, []);

  const leave = useCallback(() => {
    // The card has already said it, so the "+1 star" pill does not repeat it.
    if (toast) clearToast(toast.id);
    onClose();
  }, [toast, clearToast, onClose]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      leave();
      return true;
    });
    return () => sub.remove();
  }, [leave]);

  const pan = Gesture.Pan()
    .activeOffsetY(12)
    .onUpdate((e) => {
      drag.value = Math.max(0, e.translationY);
    })
    .onEnd((e) => {
      if (e.translationY > 90 || e.velocityY > 800) runOnJS(leave)();
      else drag.value = still ? withTiming(0) : withSpring(0, { damping: 18, stiffness: 220 });
    });
  const moved = useAnimatedStyle(() => ({ transform: [{ translateY: drag.value }] }));

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Animated.View entering={FadeIn.duration(220)} exiting={FadeOut.duration(180)} style={StyleSheet.absoluteFill}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={leave} style={{ flex: 1, backgroundColor: 'rgba(12,12,18,0.45)' }} />
      </Animated.View>
      <Animated.View
        entering={still ? FadeIn : SlideInDown.springify().damping(17).stiffness(170)}
        exiting={still ? FadeOut : SlideOutDown.duration(220)}
        style={{ position: 'absolute', left: 14, right: 14, bottom: insets.bottom + 14 }}
      >
        <GestureDetector gesture={pan}>
          <Animated.View style={moved}>
            {/* The medal stands on the card's edge, so it sits outside the clip. */}
            <View pointerEvents="none" style={{ alignItems: 'center', height: 104, zIndex: 2 }}>
              <Medal level={here?.key ?? 'debut'} size={176} locked={!here} alive />
            </View>
            <View style={{ borderRadius: 34, overflow: 'hidden', backgroundColor: t.color.surfaceCard }}>
              <View style={{ paddingTop: 84, paddingHorizontal: t.spacing.xl, paddingBottom: t.spacing.lg, alignItems: 'center' }}>
                <TintGround tint={here?.tint ?? [t.color.surfaceMuted, t.color.hairlineStrong]} curve={22} />
                <Txt variant="footnote" tone="soft" style={{ fontWeight: '700' }}>{here ? `You're at Level ${here.level}` : 'No level yet'}</Txt>
                <Txt variant="display" center numberOfLines={1} adjustsFontSizeToFit>{here?.name ?? 'Find out your level'}</Txt>
                <Txt variant="body" tone="soft" center style={{ marginTop: 2, marginBottom: t.spacing.sm }}>
                  {here?.line ?? 'Verify an account and your followers there decide your level.'}
                </Txt>
              </View>
              <View style={{ padding: t.spacing.xl, paddingTop: t.spacing.md, gap: t.spacing.lg }}>
                {here ? (
                  <View style={{ gap: 9 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <Txt variant="bodyStrong">{levelCount(levelUp.followers)} followers</Txt>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        {toast ? <Txt variant="footnote" tone="muted">+{toast.points} {toast.points === 1 ? 'star' : 'stars'}</Txt> : null}
                        <StarCount total={levelUp.stars.total} />
                      </View>
                    </View>
                    <LevelBar fraction={fraction} colors={[here.tint[1], (next ?? here).tint[1]]} delay={500} />
                    {next ? (
                      <Txt variant="footnote" tone="soft">
                        <Txt variant="footnote" style={{ fontWeight: '800' }}>{levelCountUp(toGo)} more</Txt> to {next.name}
                      </Txt>
                    ) : null}
                  </View>
                ) : null}
                <Button
                  label={here ? 'See my level' : 'Verify an account'}
                  onPress={() => {
                    leave();
                    router.push((here ? '/level' : '/social-accounts') as never);
                  }}
                />
              </View>
              <Pressable
                onPress={leave}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Close"
                style={{ position: 'absolute', top: 14, right: 14, width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.85)' }}
              >
                <X size={18} strokeWidth={2.4} color={t.color.content} />
              </Pressable>
            </View>
          </Animated.View>
        </GestureDetector>
      </Animated.View>
    </View>
  );
}
