/** Pick a reel idea and the day to post. Also used to change either later. */
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { dayLabel, indiaDay, REEL_IDEAS, type FirstCollab, type ReelIdeaKey } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import type { CollabAction } from '@/lib/first-collab';
import { Button, Chip, ChipRail, Txt } from '@/components/ui';

export function PlanStep({ c, step, busy, onDone }: { c: FirstCollab; step: (b: CollabAction) => Promise<boolean>; busy: boolean; onDone?: () => void }) {
  const t = useTheme();
  const today = indiaDay();
  const [idea, setIdea] = useState<ReelIdeaKey | null>(c.idea);
  const [day, setDay] = useState<string | null>(c.post_on && c.post_on >= today ? c.post_on : null);
  const days = Array.from({ length: 14 }, (_, i) => indiaDay(i));
  return (
    <View style={{ gap: t.spacing.lg }}>
      <Txt variant="title2" accessibilityRole="header">Pick a reel idea</Txt>
      <View style={{ gap: 12 }}>
        {REEL_IDEAS.map((i) => {
          const on = idea === i.key;
          return (
            <Pressable
              key={i.key}
              onPress={() => setIdea(i.key)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 22, padding: 16, backgroundColor: t.color.surfaceCard, borderWidth: 2, borderColor: on ? t.color.brand : 'transparent' }, t.shadows.card]}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Txt variant="bodyStrong">{i.title}</Txt>
                <Txt variant="footnote" tone="muted">{i.body}</Txt>
              </View>
              <View style={{ width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', borderWidth: on ? 0 : 2, borderColor: t.color.hairlineStrong, backgroundColor: on ? t.color.brand : 'transparent' }}>
                {on ? <Check size={15} color={t.color.white} strokeWidth={3} /> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
      <Txt variant="title2" accessibilityRole="header">When will you post it?</Txt>
      <View style={{ marginHorizontal: -t.spacing.screen }}>
        <ChipRail>
          {days.map((d, i) => (
            <Chip key={d} label={i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : dayLabel(d)} selected={day === d} onPress={() => setDay(d)} />
          ))}
        </ChipRail>
      </View>
      <Button
        variant="brand"
        label={!idea ? 'Pick an idea' : !day ? 'Pick a day' : 'Save my plan'}
        disabled={!idea || !day}
        loading={busy}
        onPress={async () => { if (await step({ action: 'plan', idea, post_on: day })) onDone?.(); }}
      />
    </View>
  );
}
