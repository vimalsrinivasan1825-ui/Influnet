/**
 * Right after the Instagram check at signup: the tick lands, one burst, "is yours".
 * The same landing as the verified moment (landing.tsx), smaller and in green, because
 * this proves the handle; the blue badge comes later, from the checks.
 *
 * NOT a `Modal`. A Modal is its own window above everything, the wizard's back arrow
 * and Continue button included, and on iOS it eats their taps. Drawn in the page, tall
 * enough to own the screen, those stay in reach the whole time and nothing has to be
 * waited for.
 */
import { useMemo } from 'react';
import { Animated, useWindowDimensions, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Check } from 'lucide-react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useTheme } from '@/lib/theme';
import { Txt } from '@/components/ui';
import { Burst, Ground, spring, track, useMoment, useRise } from './landing';

/** Grows out of the page, since a wizard step has no room to fall through. */
const POP = 60;
const HIT = POP + 130;
const TICK = HIT + 40;
const TITLE = HIT + 250;
const LINE = TITLE + 110;
const LENGTH = LINE + 460;
const SIZE = 104;
const BEATS: [number, () => Promise<void>][] = [[HIT, () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)]];

export function BioVerifyCelebration({ handle }: { handle: string }) {
  const t = useTheme();
  const still = useReducedMotion();
  const { height } = useWindowDimensions();
  const { clock } = useMoment({ length: LENGTH, still, ready: true, beats: BEATS });
  const burst = useMemo(() => [t.color.ok, '#FFC93C', '#2563EB', '#FF2E88'], [t.color.ok]);
  const grow = useMemo(() => ({
    disc: { transform: [{ scale: track(clock, POP, 560, spring) }] },
    tick: { opacity: track(clock, TICK, 90, (p) => p), transform: [{ scale: track(clock, TICK, 460, (p) => 0.3 + 0.7 * spring(p)) }] },
  }), [clock]);
  const title = useRise(clock, TITLE);
  const line = useRise(clock, LINE);

  return (
    <View style={{ minHeight: height * 0.58, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: SIZE * 1.6, height: SIZE * 1.6, alignItems: 'center', justifyContent: 'center' }}>
        <Ground clock={clock} at={HIT} size={SIZE * 1.6} color={t.color.okSoft} wave="#8FDDBB" />
        <Burst clock={clock} at={HIT} size={SIZE * 1.15} colors={burst} />
        <Animated.View style={[{ width: SIZE, height: SIZE, borderRadius: SIZE / 2, backgroundColor: t.color.ok, alignItems: 'center', justifyContent: 'center' }, grow.disc]}>
          <Animated.View style={grow.tick}>
            <Check size={54} color={t.color.white} strokeWidth={3.4} />
          </Animated.View>
        </Animated.View>
      </View>

      <Animated.View style={[{ marginTop: t.spacing['2xl'], paddingHorizontal: t.spacing['3xl'] }, title]}>
        <Txt variant="title1" center accessibilityRole="header">@{handle.replace(/^@/, '')} is yours</Txt>
      </Animated.View>
      <Animated.View style={[{ marginTop: 6, paddingHorizontal: t.spacing['3xl'] }, line]}>
        <Txt variant="body" tone="muted" center>Your link is on your Instagram. Tap Continue to go on.</Txt>
      </Animated.View>
    </View>
  );
}
