/**
 * The full-screen moment: meeting your level, reaching a new one, earning a badge.
 *
 * A plain view over the app, not a Modal. iOS shows one Modal at a time and drops
 * the second without a word, and Home may already have one up (the verified
 * moment, an announcement). As a view this waits underneath and is still there
 * when that closes.
 */
import { useEffect } from 'react';
import { BackHandler, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, FadeIn, FadeInDown, FadeOut, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { badgeInfo, levelByNumber, levelCount, levelCountUp, levelProgress, type Celebration, type LevelUp } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { Button, Txt } from '@/components/ui';
import { LevelBar } from './level-bar';
import { StarCount } from './level-card';
import { Medal } from './medal';
import { PaperBurst, Rays } from './rays';

export function CelebrationView({ item, levelUp, onShare, onClose }: {
  item: Celebration;
  levelUp: LevelUp;
  /** Null when there is no public link to share yet. */
  onShare: (() => void) | null;
  onClose: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const still = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const medal = Math.min(width * 0.62, height * 0.32);
  const stage = medal * 1.75;

  const level = item.kind === 'badge' ? null : levelByNumber(item.level);
  const badge = item.kind === 'badge' ? badgeInfo(item.badges[0]) : null;
  const tint = (level ?? badge)?.tint ?? ['#FFFFFF', t.color.brand];
  const more = item.kind === 'badge' ? item.badges.length - 1 : 0;

  // The medal arrives from far away, turning, and lands with a thud.
  const land = useSharedValue(still ? 1 : 0);
  const thud = useSharedValue(1);
  useEffect(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const ring = setTimeout(() => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success), still ? 0 : 420);
    if (!still) {
      land.value = withDelay(120, withSpring(1, { damping: 11, stiffness: 120 }));
      thud.value = withDelay(480, withSequence(withTiming(1.06, { duration: 90 }), withTiming(1, { duration: 260, easing: Easing.out(Easing.cubic) })));
    }
    return () => clearTimeout(ring);
  }, [land, thud, still]);
  const landing = useAnimatedStyle(() => ({
    opacity: Math.min(1, land.value * 2),
    transform: [{ perspective: 900 }, { scale: (0.2 + land.value * 0.8) * thud.value }, { rotateY: `${(1 - land.value) * -540}deg` }],
  }));

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);

  if (!level && !badge) return null;
  const rise = (i: number) => (still ? undefined : FadeInDown.delay(520 + i * 90).duration(420));
  const progress = level ? levelProgress(level.level, levelUp.followers) : null;

  const eyebrow = item.kind === 'welcome' ? 'Your level' : item.kind === 'level' ? 'Level up!' : more ? 'New badges unlocked!' : 'New badge unlocked!';
  const title = level ? level.you : badge!.name;
  const body = level ? level.line : badge!.earned;

  return (
    <Animated.View
      entering={FadeIn.duration(220)}
      exiting={FadeOut.duration(200)}
      accessibilityViewIsModal
      style={[StyleSheet.absoluteFill, { backgroundColor: t.color.surfaceCard, zIndex: 50 }]}
    >
      <View style={[StyleSheet.absoluteFill, { backgroundColor: tint[0] }]} />
      <ScrollView
        bounces={false}
        contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingTop: insets.top + 12, paddingHorizontal: t.spacing['2xl'], paddingBottom: t.spacing.lg }}
      >
        <View style={{ width: stage, height: stage * 0.86, alignItems: 'center', justifyContent: 'center' }}>
          <Rays size={stage} color={tint[1]} />
          <Animated.View style={landing}>
            <Medal level={level?.key} badge={badge?.key} size={medal} alive spins />
          </Animated.View>
        </View>

        <Animated.View entering={rise(0)}>
          <Txt variant="title3" center style={{ color: t.color.contentSoft }}>{eyebrow}</Txt>
        </Animated.View>
        <Animated.View entering={rise(1)} style={{ marginTop: 4 }}>
          <Txt variant="display" center accessibilityRole="header">{title}</Txt>
        </Animated.View>
        <Animated.View entering={rise(2)} style={{ marginTop: 8, maxWidth: 300 }}>
          <Txt variant="body" tone="soft" center>{body}</Txt>
        </Animated.View>

        {level && progress ? (
          <Animated.View entering={rise(3)} style={{ alignSelf: 'stretch', marginTop: t.spacing['2xl'], backgroundColor: 'rgba(255,255,255,0.8)', borderRadius: t.radii.lg, padding: t.spacing.lg, gap: t.spacing.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Txt variant="bodyStrong">{levelCount(levelUp.followers)} followers</Txt>
              <StarCount total={levelUp.stars.total} />
            </View>
            <LevelBar fraction={progress.fraction} colors={[tint[1], (progress.next ?? level).tint[1]]} delay={900} />
            {progress.next ? (
              <Txt variant="footnote" tone="soft">{levelCountUp(progress.toGo)} more to {progress.next.name}</Txt>
            ) : null}
            {item.badges.length && item.kind === 'welcome' ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                {item.badges.slice(0, 6).map((k) => <Medal key={k} badge={k} size={36} />)}
                <Txt variant="footnote" tone="soft" style={{ flex: 1, marginLeft: 4 }}>
                  {item.badges.length === 1 ? 'and your first badge' : `and ${item.badges.length} badges already`}
                </Txt>
              </View>
            ) : null}
          </Animated.View>
        ) : null}

        {more > 0 && item.kind === 'badge' ? (
          <Animated.View entering={rise(3)} style={{ flexDirection: 'row', gap: t.spacing.md, marginTop: t.spacing['2xl'] }}>
            {item.badges.slice(1).map((k) => (
              <View key={k} style={{ alignItems: 'center', gap: 4, width: 82 }}>
                <Medal badge={k} size={56} />
                <Txt variant="footnote" center tone="soft">{badgeInfo(k)?.name}</Txt>
              </View>
            ))}
          </Animated.View>
        ) : null}
      </ScrollView>

      <Animated.View entering={rise(4)} style={{ paddingHorizontal: t.spacing['2xl'], paddingBottom: insets.bottom + 12, gap: 4 }}>
        {onShare ? <Button label="Share my badge" onPress={onShare} /> : null}
        <Button label={item.kind === 'welcome' ? "Let's go" : 'Done'} variant={onShare ? 'ghost' : 'primary'} onPress={onClose} />
      </Animated.View>

      <PaperBurst colors={[tint[1], '#FF2E88', '#111114', '#FFC93C', tint[1]]} top={insets.top + stage * 0.45} />
    </Animated.View>
  );
}
