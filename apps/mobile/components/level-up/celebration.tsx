/**
 * The full-screen moment: meeting your level, reaching a new one, earning a badge.
 *
 * A plain view over the app, not a Modal. iOS shows one Modal at a time and drops
 * the second without a word, and Home may already have one up (the verified
 * moment, an announcement). As a view this waits underneath and is still there
 * when that closes.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { badgeInfo, earnedDay, levelByNumber, levelCount, levelCountUp, levelDay, levelProgress, type Celebration, type LevelUp } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { Button, EdgeFade, Txt } from '@/components/ui';
import { LevelBar } from './level-bar';
import { StarCount } from './level-card';
import { Medal } from './medal';
import { PaperBurst, Rays } from './rays';

const FADE_OUT_MS = 180;

export function CelebrationView({ item, levelUp, onShare, onClose: closed }: {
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
  // The medal gets what the words and the buttons leave, up to its full size, so a
  // short phone shows a smaller medal instead of a card cut off by the button.
  const [frameH, setFrameH] = useState(0);
  const [wordsH, setWordsH] = useState(0);
  const [footerH, setFooterH] = useState(0);
  const full = Math.min(width * 0.62, height * 0.32);
  const left = (frameH || height) - insets.top - 12 - footerH - wordsH - t.spacing.lg;
  const medal = wordsH && footerH ? Math.max(Math.min(96, full), Math.min(full, left / (1.75 * 0.86))) : full;
  const stage = medal * 1.75;

  // Faded by hand, then unmounted. `exiting` would leave Reanimated holding the
  // removed views while their children still animate, and 4.5.0 has a known iOS
  // crash there (reanimated#9820, fixed in 4.5.3).
  const shown = useSharedValue(still ? 1 : 0);
  const leaving = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!still) shown.value = withTiming(1, { duration: 220 });
    return () => {
      if (leaving.current) clearTimeout(leaving.current);
    };
  }, [shown, still]);
  const onClose = useCallback(() => {
    if (leaving.current) return;
    shown.value = withTiming(0, { duration: FADE_OUT_MS });
    leaving.current = setTimeout(closed, FADE_OUT_MS + 20);
  }, [closed, shown]);
  const fade = useAnimatedStyle(() => ({ opacity: shown.value }));

  const level = item.kind === 'badge' ? null : levelByNumber(item.level);
  const badge = item.kind === 'badge' ? badgeInfo(item.badges[0]) : null;
  const tint = (level ?? badge)?.tint ?? ['#FFFFFF', t.color.brand];
  const more = item.kind === 'badge' ? item.badges.length - 1 : 0;

  // The medal arrives from far away, turning, and settles without a bounce.
  const land = useSharedValue(still ? 1 : 0);
  useEffect(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const ring = setTimeout(() => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success), still ? 0 : 420);
    if (!still) {
      land.value = withDelay(120, withTiming(1, { duration: 900, easing: Easing.bezier(0.22, 1, 0.36, 1) }));
    }
    return () => clearTimeout(ring);
  }, [land, still]);
  const landing = useAnimatedStyle(() => ({
    opacity: Math.min(1, land.value * 2),
    transform: [{ perspective: 900 }, { scale: 0.2 + land.value * 0.8 }, { rotateY: `${(1 - land.value) * -540}deg` }],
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
  const day = level ? levelDay(levelUp, level.level) : earnedDay(levelUp.badges.find((b) => b.key === badge!.key)?.earned_at);

  return (
    <Animated.View
      accessibilityViewIsModal
      onLayout={(e) => setFrameH(e.nativeEvent.layout.height)}
      style={[StyleSheet.absoluteFill, { backgroundColor: t.color.surfaceCard, zIndex: 50 }, fade]}
    >
      <View style={[StyleSheet.absoluteFill, { backgroundColor: tint[0] }]} />
      <View style={{ flex: 1 }}>
      <ScrollView
        bounces={false}
        contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingTop: insets.top + 12, paddingHorizontal: t.spacing['2xl'], paddingBottom: t.spacing.lg }}
      >
        <View style={{ width: stage, height: stage * 0.86, alignItems: 'center', justifyContent: 'center' }}>
          <Rays size={stage} color={tint[1]} />
          {/* A layer of its own, or iOS cuts the rays behind it: see medal.tsx. */}
          <View collapsable={false}>
            <Animated.View style={landing}>
              <Medal level={level?.key} badge={badge?.key} size={medal} alive spins />
            </Animated.View>
          </View>
        </View>

        <View onLayout={(e) => setWordsH(Math.ceil(e.nativeEvent.layout.height))} style={{ alignSelf: 'stretch', alignItems: 'center' }}>
        <Animated.View entering={rise(0)}>
          <Txt variant="title3" center style={{ color: t.color.contentSoft }}>{eyebrow}</Txt>
        </Animated.View>
        <Animated.View entering={rise(1)} style={{ marginTop: 4 }}>
          <Txt variant="display" center accessibilityRole="header">{title}</Txt>
        </Animated.View>
        <Animated.View entering={rise(2)} style={{ marginTop: 8, maxWidth: 300 }}>
          <Txt variant="body" tone="soft" center>{body}</Txt>
          {day ? <Txt variant="footnote" tone="muted" center style={{ marginTop: 6 }}>{level ? 'Reached' : 'Earned'} {day}</Txt> : null}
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
        </View>
      </ScrollView>
      <EdgeFade color={tint[0]} />
      </View>

      <Animated.View entering={rise(4)} onLayout={(e) => setFooterH(Math.ceil(e.nativeEvent.layout.height))} style={{ paddingHorizontal: t.spacing['2xl'], paddingBottom: insets.bottom + 12, gap: 4 }}>
        {onShare ? <Button label="Share my badge" onPress={onShare} /> : null}
        <Button label={item.kind === 'welcome' ? "Let's go" : 'Done'} variant={onShare ? 'ghost' : 'primary'} onPress={onClose} />
      </Animated.View>

      <PaperBurst colors={[tint[1], '#FF2E88', '#111114', '#FFC93C', tint[1]]} top={insets.top + stage * 0.45} />
    </Animated.View>
  );
}
