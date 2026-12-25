/** The top of Home for a creator: how many days in a row, every star so far, and the week. */
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { starStreak } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { useLevelUp } from '@/lib/level-up';
import { PressableScale, Txt } from '@/components/ui';
import { StarCount } from './level-card';
import { StarDays } from './star-days';

export function StreakCard() {
  const t = useTheme();
  const router = useRouter();
  const l = useLevelUp((s) => s.levelUp);
  if (!l) return null;
  const days = starStreak(l.week);
  const title = days >= l.week.length ? 'A full week in a row' : days > 1 ? `${days} days in a row` : days === 1 ? 'Day 1 of your streak' : 'Start your streak';
  return (
    <PressableScale
      onPress={() => router.push('/level?show=stars' as never)}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${l.stars.total} stars. How to get more.`}
    >
      <View style={[{ backgroundColor: t.color.surfaceCard, borderRadius: t.radii.xl, padding: 18, gap: 14 }, t.shadows.card]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
          <View style={{ flex: 1, gap: 1 }}>
            <Txt variant="title2" numberOfLines={1}>{title}</Txt>
            <Txt variant="footnote" tone="muted">
              {l.stars.opened_today ? "Today's star is collected." : 'Open the app daily for a star.'}
            </Txt>
          </View>
          <StarCount total={l.stars.total} />
        </View>
        <StarDays week={l.week} />
      </View>
    </PressableScale>
  );
}
