/**
 * The last seven days as marks, today on the right: a gold star for each day the
 * app was opened, an outline for a day that was missed, and for today its own
 * seal with a brushed tick once the star is in.
 */
import { View } from 'react-native';
import { Image } from 'expo-image';
import { Star } from 'lucide-react-native';
import Animated, { Easing, useReducedMotion, ZoomIn } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import type { LevelUp } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { STAR_ART } from '@/lib/level-up-art';
import { Txt } from '@/components/ui';

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const weekday = (day: string) => DAY[new Date(`${day}T00:00:00Z`).getUTCDay()];

/** A ten-petal seal: a circle whose radius swells and dips as it goes round. */
const SEAL = (() => {
  const points = Array.from({ length: 120 }, (_, i) => {
    const a = (i / 120) * Math.PI * 2;
    const r = 17.6 + 1.5 * Math.cos(a * 10);
    return `${(20 + r * Math.sin(a)).toFixed(2)} ${(20 - r * Math.cos(a)).toFixed(2)}`;
  });
  return `M${points.join('L')}Z`;
})();
/** Drawn like a brush stroke: thin where it starts, heavy at the turn, a long tapered tail. */
const TICK = 'M10.6 20.4C12.9 20.2 15 22 16.6 25C19.4 18.6 23.8 13.6 30 10.4C25.4 15.8 21.8 22 19.2 29.2C18.7 30.6 16.3 30.7 15.6 29.3C14.2 26 12.6 23.2 10.2 21.5C9.6 21 9.9 20.5 10.6 20.4Z';

export function TodayTick({ size = 38 }: { size?: number }) {
  const t = useTheme();
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40">
      <Path d={SEAL} fill={t.color.brand} />
      <Path d={TICK} fill={t.color.white} />
    </Svg>
  );
}

export function StarDays({ week, todayAt }: { week: LevelUp['week']; /** Hold today back this long, in ms, so it lands after the star has popped. */ todayAt?: number }) {
  const t = useTheme();
  const still = useReducedMotion();
  const last = week.length - 1;
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      {week.map((d, i) => {
        const today = i === last;
        return (
          <View
            key={d.day}
            accessible
            accessibilityLabel={`${today ? 'Today' : weekday(d.day)}: ${d.opened ? 'star collected' : today ? 'not collected yet' : 'missed'}`}
            style={{ flex: 1, alignItems: 'center', gap: 5 }}
          >
            <Animated.View
              // A new key when the star arrives, so today's tick appears as it is earned.
              key={d.opened ? 'in' : 'out'}
              entering={still || !d.opened ? undefined : ZoomIn.delay(today && todayAt ? todayAt : 120 + i * 50).duration(today && todayAt ? 420 : 320).easing(Easing.out(Easing.cubic))}
              style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center' }}
            >
              {!d.opened ? (
                <Star size={26} strokeWidth={1.6} color={t.color.hairlineStrong} />
              ) : today ? (
                <TodayTick />
              ) : (
                <Image source={STAR_ART} contentFit="contain" accessible={false} style={{ width: 32, height: 32 }} />
              )}
            </Animated.View>
            <Txt variant="caption" tone={today ? 'default' : 'muted'} style={today ? { fontWeight: '800' } : undefined}>
              {today ? 'Today' : weekday(d.day)}
            </Txt>
          </View>
        );
      })}
    </View>
  );
}
