/** Stars so far and the last seven days: one white card with the star standing on it. */
import { View } from 'react-native';
import { Image } from 'expo-image';
import type { LevelUp } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { STAR_ART } from '@/lib/level-up-art';
import { Button, PressableScale, Txt, useCountUp } from '@/components/ui';
import { StarDays } from './star-days';

export function StarWeek({ levelUp, onOpen, onHistory }: { levelUp: LevelUp; onOpen: () => void; onHistory: () => void }) {
  const t = useTheme();
  const total = useCountUp(levelUp.stars.total);
  return (
    <View style={{ paddingTop: 46, marginTop: 34 }}>
      <PressableScale
        onPress={onOpen}
        hitSlop={{ top: 80 }}
        accessibilityRole="button"
        accessibilityLabel={`${levelUp.stars.total} stars, ${levelUp.stars.this_month} this month. How to get more.`}
      >
      <Image source={STAR_ART} contentFit="contain" accessible={false} style={{ position: 'absolute', alignSelf: 'center', top: -82, width: 92, height: 92, zIndex: 2 }} />
      <View style={{ backgroundColor: t.color.surfaceCard, borderRadius: 26, paddingTop: 22, paddingBottom: t.spacing.lg, paddingHorizontal: t.spacing.md, alignItems: 'center', ...t.shadows.card }}>
        <Txt variant="display" style={{ fontVariant: ['tabular-nums'] }}>{total.toLocaleString('en-IN')}</Txt>
        <Txt variant="footnote" tone="muted">
          {levelUp.stars.total === 1 ? 'star' : 'stars'} · {levelUp.stars.this_month} this month
        </Txt>
        <View style={{ alignSelf: 'stretch', marginTop: t.spacing.lg }}>
          <StarDays week={levelUp.week} />
        </View>
      </View>
      </PressableScale>
      <View style={{ paddingTop: 10 }}>
        <Button label="See every star" variant="ghost" size="md" onPress={onHistory} />
      </View>
    </View>
  );
}
