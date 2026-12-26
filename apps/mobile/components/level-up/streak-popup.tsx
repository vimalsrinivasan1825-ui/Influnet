/**
 * Today's star. Comes up from the bottom the first time the app is opened each
 * day, and whenever the star at the top of Home is tapped: the star pops out,
 * smaller ones fly off it, then the week fills in with today last.
 */
import { useCallback, useEffect } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import Animated, { cancelAnimation, Easing, interpolate, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withTiming, type SharedValue } from 'react-native-reanimated';
import { STAR_TINT, starStreak, type LevelUp } from '@influnet/core';
import { STAR_ART } from '@/lib/level-up-art';
import { streakShown, useLevelUp } from '@/lib/level-up';
import { greets, useToday } from '@/lib/today';
import { Appear, Button, Txt } from '@/components/ui';
import { StarCount } from './level-card';
import { MedalPopup } from './medal-popup';
import { Rays } from './rays';
import { StarDays } from './star-days';
import { TintGround } from './tint-ground';

const STAR = 150;
/** When the star pops: the card has almost finished rising by then. */
const POP_AT = 380;
const SPARKS = 9;

/** One small star thrown outwards. */
function Spark({ i, v }: { i: number; v: SharedValue<number> }) {
  const angle = (i / SPARKS) * Math.PI * 2 - Math.PI / 2;
  const reach = 104 + (i % 3) * 22;
  const size = 16 + (i % 3) * 6;
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(v.value, [0, 0.08, 0.6, 1], [0, 1, 1, 0]),
    transform: [
      { translateX: Math.cos(angle) * reach * v.value },
      { translateY: Math.sin(angle) * reach * v.value },
      { rotate: `${(i % 2 ? 1 : -1) * 200 * v.value}deg` },
      { scale: interpolate(v.value, [0, 0.35, 1], [0.3, 1, 0.7]) },
    ],
  }));
  return (
    <Animated.View style={[{ position: 'absolute', width: size, height: size }, style]}>
      <Image source={STAR_ART} contentFit="contain" accessible={false} style={{ width: size, height: size }} />
    </Animated.View>
  );
}

function PoppingStar({ earned }: { earned: boolean }) {
  const still = useReducedMotion() || !earned;
  const scale = useSharedValue(still ? 1 : 0);
  const turn = useSharedValue(0);
  const fly = useSharedValue(0);

  useEffect(() => {
    if (still) return;
    const out = Easing.out(Easing.cubic);
    scale.value = withDelay(POP_AT, withSequence(withTiming(1.22, { duration: 300, easing: out }), withTiming(1, { duration: 360, easing: Easing.inOut(Easing.quad) })));
    turn.value = withDelay(POP_AT, withTiming(1, { duration: 950, easing: out }));
    fly.value = withDelay(POP_AT + 170, withTiming(1, { duration: 1100, easing: out }));
    const buzz = setTimeout(() => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success), POP_AT + 170);
    return () => {
      clearTimeout(buzz);
      cancelAnimation(scale);
      cancelAnimation(turn);
      cancelAnimation(fly);
    };
  }, [still, scale, turn, fly]);

  const star = useAnimatedStyle(() => ({ transform: [{ perspective: 700 }, { scale: scale.value }, { rotateY: `${turn.value * 360}deg` }] }));

  return (
    <View pointerEvents="none" style={{ width: 176, height: 176, alignItems: 'center', justifyContent: 'center' }}>
      {earned ? <Rays size={290} color={STAR_TINT[1]} /> : null}
      {still ? null : Array.from({ length: SPARKS }, (_, i) => <Spark key={i} i={i} v={fly} />)}
      {/* A layer of its own, or iOS cuts the text beside it: see medal.tsx. */}
      <View collapsable={false}>
        <Animated.View style={star}>
          <Image source={STAR_ART} contentFit="contain" accessible={false} style={{ width: STAR, height: STAR, opacity: earned ? 1 : 0.4 }} />
        </Animated.View>
      </View>
    </View>
  );
}

export function streakTitle(days: number, weekLength: number): string {
  if (days >= weekLength && days > 1) return 'A full week streak';
  if (days > 1) return `${days} day streak`;
  return days === 1 ? 'Day 1 of your streak' : 'Start your streak';
}

export function StreakPopup({ levelUp, onClose }: { levelUp: LevelUp; onClose: () => void }) {
  const router = useRouter();
  const toast = useLevelUp((s) => s.toast);
  const clearToast = useLevelUp((s) => s.clearToast);
  const earned = levelUp.stars.opened_today;
  /** On opening the app, the list of what is waiting comes next (today-card.tsx). */
  const waiting = useToday((s) => (greets(s) ? s.items.length : 0));
  const passToday = useToday((s) => s.pass);

  useEffect(() => {
    if (earned) streakShown();
  }, [earned]);

  const leave = useCallback(() => {
    // The card has already said it, so the "+1 star" pill does not repeat it.
    if (toast) clearToast(toast.id);
    onClose();
  }, [toast, clearToast, onClose]);

  /** Closed rather than followed: the list does not come up behind it. */
  const dismiss = useCallback(() => {
    passToday();
    leave();
  }, [passToday, leave]);

  const go = (to: string) => {
    dismiss();
    router.push(to as never);
  };

  return (
    <MedalPopup
      onClose={dismiss}
      medal={<PoppingStar earned={earned} />}
      ground={<TintGround tint={STAR_TINT} curve={22} />}
      head={
        <Appear index={8} distance={10} style={{ alignItems: 'center' }}>
          <Txt variant="display" center numberOfLines={1} adjustsFontSizeToFit>{streakTitle(starStreak(levelUp.week), levelUp.week.length)}</Txt>
          <Txt variant="body" tone="soft" center style={{ marginTop: 2, marginBottom: 8 }}>
            {earned ? "Today's star is yours. Come back tomorrow for the next." : 'Open the app each day for a star.'}
          </Txt>
        </Appear>
      }
    >
      <StarDays week={levelUp.week} todayAt={POP_AT + 520} />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Txt variant="bodyStrong">All your stars</Txt>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {toast ? <Txt variant="footnote" tone="muted">+{toast.points} {toast.points === 1 ? 'star' : 'stars'}</Txt> : null}
          <StarCount total={levelUp.stars.total} />
        </View>
      </View>
      <View style={{ gap: 4 }}>
        {waiting ? <Button variant="brand" label={waiting === 1 ? 'See what needs you' : `See ${waiting} things that need you`} onPress={leave} /> : null}
        <Button label="How to get more stars" variant={waiting ? 'ghost' : 'primary'} size={waiting ? 'md' : undefined} onPress={() => go('/level?show=stars')} />
        {levelUp.level || waiting ? null : <Button label="Find out your level" variant="ghost" size="md" onPress={() => go('/social-accounts')} />}
      </View>
    </MedalPopup>
  );
}
