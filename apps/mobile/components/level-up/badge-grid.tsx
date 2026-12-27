/** The six badges, earned in colour and the rest in grey. */
import { Pressable, View } from 'react-native';
import { BADGES, badgeProgress, earnedDay, type BadgeInfo, type LevelUp } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { Txt } from '@/components/ui';
import { Medal } from './medal';

export function BadgeGrid({ levelUp, onOpen }: { levelUp: LevelUp; onOpen: (b: BadgeInfo) => void }) {
  const t = useTheme();
  const held = new Map(levelUp.badges.map((b) => [b.key, earnedDay(b.earned_at)]));
  // Held first: the grid opens on what they have, not on what they lack.
  const order = [...BADGES].sort((a, b) => Number(held.has(b.key)) - Number(held.has(a.key)));
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: t.spacing.xl }}>
      {order.map((b) => {
        const has = held.has(b.key);
        const p = badgeProgress(b.key, levelUp.progress);
        return (
          <Pressable
            key={b.key}
            onPress={() => onOpen(b)}
            accessibilityRole="button"
            accessibilityLabel={`${b.name}, ${has ? `earned ${held.get(b.key) ?? ''}` : `not earned yet, ${p.label}`}`}
            style={({ pressed }) => ({ width: '33.333%', alignItems: 'center', gap: 6, paddingHorizontal: 4, transform: [{ scale: pressed ? 0.95 : 1 }] })}
          >
            <Medal badge={b.key} size={84} locked={!has} />
            <Txt variant="footnote" center numberOfLines={2} tone={has ? 'default' : 'muted'} style={{ fontWeight: '700' }}>
              {b.name}
            </Txt>
            {has ? (
              <Txt variant="caption" tone="muted" center numberOfLines={1}>{held.get(b.key)}</Txt>
            ) : (
              <View style={{ width: 44, height: 4, borderRadius: 2, backgroundColor: t.color.hairline, overflow: 'hidden' }}>
                <View style={{ width: `${(p.done / p.of) * 100}%`, height: 4, borderRadius: 2, backgroundColor: t.color.content }} />
              </View>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}
