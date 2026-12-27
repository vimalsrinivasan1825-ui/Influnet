/** All ten levels as cards you swipe through, opened on the creator's own. */
import { useRef } from 'react';
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { Check, Lock } from 'lucide-react-native';
import { LEVELS, levelDay, levelRange, type Level, type LevelUp } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { Txt } from '@/components/ui';
import { Medal } from './medal';

const GAP = 12;

export function LevelRail({ levelUp, onOpen }: { levelUp: LevelUp; onOpen: (l: Level) => void }) {
  const { level } = levelUp;
  const t = useTheme();
  const { width } = useWindowDimensions();
  const card = Math.min(260, width * 0.62);
  const rail = useRef<ScrollView>(null);
  const start = Math.max(0, (level ?? 1) - 1) * (card + GAP);

  return (
    <ScrollView
      ref={rail}
      horizontal
      showsHorizontalScrollIndicator={false}
      snapToInterval={card + GAP}
      decelerationRate="fast"
      // contentOffset is ignored on Android's first layout, so move it there too.
      contentOffset={{ x: start, y: 0 }}
      onContentSizeChange={() => rail.current?.scrollTo({ x: start, animated: false })}
      // The padding is room for the shadows, which a ScrollView cuts off.
      style={{ marginHorizontal: -t.spacing.screen, marginTop: -6, marginBottom: -36 }}
      contentContainerStyle={{ paddingHorizontal: t.spacing.screen, gap: GAP, paddingTop: 6, paddingBottom: 44 }}
    >
      {LEVELS.map((l) => {
        const reached = level != null && l.level <= level;
        const mine = l.level === level;
        const day = reached ? levelDay(levelUp, l.level) : null;
        return (
          <Pressable
            key={l.key}
            onPress={() => onOpen(l)}
            accessibilityRole="button"
            accessibilityLabel={`Level ${l.level}, ${l.name}, ${levelRange(l)} followers. ${mine ? 'You are here.' : reached ? 'Reached.' : 'Not reached yet.'}${day ? ` Since ${day}.` : ''}`}
            style={({ pressed }) => [{ width: card, height: card * 1.18, borderRadius: t.radii.xl, backgroundColor: t.color.surfaceCard, padding: t.spacing.lg, justifyContent: 'space-between', transform: [{ scale: pressed ? 0.97 : 1 }] }, t.shadows.card]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Txt variant="footnote" tone="soft" style={{ fontWeight: '700' }}>Level {l.level}</Txt>
              {mine ? (
                <View style={{ backgroundColor: t.color.content, borderRadius: t.radii.pill, paddingHorizontal: 10, paddingVertical: 3 }}>
                  <Txt variant="footnote" tone="inverse" style={{ fontWeight: '700' }}>You</Txt>
                </View>
              ) : reached ? (
                <Check size={18} color={t.color.content} strokeWidth={2.6} />
              ) : (
                <Lock size={16} color={t.color.contentMuted} />
              )}
            </View>
            <Medal level={l.key} size={card * 0.58} locked={!reached} style={{ alignSelf: 'center' }} />
            <View style={{ gap: 1 }}>
              <Txt variant="title2" tone={reached ? 'default' : 'soft'}>{l.name}</Txt>
              <Txt variant="footnote" tone="muted" numberOfLines={1}>{day ? `Reached ${day}` : levelRange(l)}</Txt>
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
