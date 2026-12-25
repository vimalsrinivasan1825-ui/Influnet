/** Stars so far and the last seven days: a white card held in a grey one. */
import { View } from 'react-native';
import { Image } from 'expo-image';
import { Check } from 'lucide-react-native';
import Animated, { useReducedMotion, ZoomIn } from 'react-native-reanimated';
import type { LevelUp } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { STAR_ART } from '@/lib/level-up-art';
import { Button, PressableScale, Txt, useCountUp } from '@/components/ui';

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function StarWeek({ levelUp, onOpen, onHistory }: { levelUp: LevelUp; onOpen: () => void; onHistory: () => void }) {
  const t = useTheme();
  const still = useReducedMotion();
  const total = useCountUp(levelUp.stars.total);
  const last = levelUp.week.length - 1;
  return (
    <View style={{ borderRadius: 34, backgroundColor: t.color.surface, padding: 10, paddingTop: 46, marginTop: 34 }}>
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
        <View style={{ flexDirection: 'row', alignSelf: 'stretch', justifyContent: 'space-between', marginTop: t.spacing.lg }}>
          {levelUp.week.map((d, i) => (
            <View
              key={d.day}
              accessibilityLabel={`${i === last ? 'Today' : DAY[new Date(`${d.day}T00:00:00Z`).getUTCDay()]}: ${d.opened ? 'star collected' : 'missed'}`}
              style={{ flex: 1, alignItems: 'center', gap: 6 }}
            >
              <Animated.View
                entering={still || !d.opened ? undefined : ZoomIn.delay(200 + i * 60).duration(260)}
                style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: d.opened ? t.color.content : t.color.surface }}
              >
                {d.opened ? <Check size={16} strokeWidth={3} color={t.color.white} /> : null}
              </Animated.View>
              <Txt variant="caption" tone={i === last ? 'default' : 'muted'} style={i === last ? { fontWeight: '800' } : undefined}>
                {DAY[new Date(`${d.day}T00:00:00Z`).getUTCDay()]}
              </Txt>
            </View>
          ))}
        </View>
      </View>
      </PressableScale>
      <View style={{ paddingTop: 10 }}>
        <Button label="See every star" variant="ghost" size="md" onPress={onHistory} />
      </View>
    </View>
  );
}
