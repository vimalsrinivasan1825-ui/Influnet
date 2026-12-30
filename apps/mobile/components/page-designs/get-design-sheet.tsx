/** Paying for a design with stars: the price, what is left, and what to do when there are not enough. */
import { forwardRef, useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { earnRows } from '@influnet/core';
import { useLevelUp } from '@/lib/level-up';
import { STAR_ICON } from '@/lib/level-up-art';
import { useTheme } from '@/lib/theme';
import type { PageDesign } from '@/lib/page-designs/catalog';
import type { DesignPerson } from '@influnet/core/page-designs';
import { Button, ProgressBar, Sheet, Txt, type SheetRef } from '@/components/ui';
import { DesignStills } from './design-view';
import { StarPrice } from './star-price';

function Line({ label, stars, strong }: { label: string; stars: number; strong?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 11 }}>
      <Txt variant={strong ? 'bodyStrong' : 'body'}>{label}</Txt>
      <StarPrice stars={stars} />
    </View>
  );
}

export const TEST_NOTE = 'Test version: no stars are taken, and your real page does not change yet.';

export const GetDesignSheet = forwardRef<SheetRef, { design: PageDesign; person: DesignPerson | null; have: number; owned: boolean; onGet: () => void; onUse: () => void; onClose: () => void }>(
  function GetDesignSheet({ design, person, have, owned, onGet, onUse, onClose }, ref) {
    const t = useTheme();
    const router = useRouter();
    const [failed, setFailed] = useState(false);
    const onState = useCallback((s: 'ready' | 'failed') => setFailed(s === 'failed'), []);
    const box = useMemo(() => [{ kind: design.id, x: 0, y: 0, w: 150, h: 214 }], [design.id]);
    const levelUp = useLevelUp((s) => s.levelUp);
    const short = design.stars - have;
    const ways = levelUp ? earnRows(levelUp).filter((r) => !r.done).slice(0, 4) : [];
    const rule = { borderTopWidth: 1, borderTopColor: t.color.hairline };

    return (
      <Sheet ref={ref} onClose={onClose} title={owned ? `${design.name} is yours` : short > 0 ? `${short} more ${short === 1 ? 'star' : 'stars'} to go` : `Get ${design.name}`}>
        {owned ? (
          <>
            <View style={{ alignItems: 'center', paddingVertical: t.spacing.sm }}>
              <View style={{ width: 150, height: 214, borderRadius: 20, overflow: 'hidden', backgroundColor: t.color.surface }}>
                {failed || !person ? <Image source={design.art} contentFit="cover" contentPosition="top" style={{ width: 150, height: 214 }} /> : <DesignStills boxes={box} person={person} radius={20} onState={onState} />}
              </View>
            </View>
            <Txt variant="body" tone="soft" center>Keep it for good. Change your page whenever you like.</Txt>
            <Button label="Put it on my page" onPress={onUse} />
          </>
        ) : short > 0 ? (
          <>
            <Txt variant="body" tone="soft">{design.name} costs {design.stars} stars. You have {have}.</Txt>
            <ProgressBar progress={have / design.stars} />
            {ways.length ? <Txt variant="title3" style={{ marginTop: t.spacing.sm }}>Quickest ways to get there</Txt> : null}
            <View>
              {ways.map((w, i) => {
                const Icon = STAR_ICON[w.action];
                return (
                  <View key={w.title} style={[{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, paddingVertical: 11 }, i ? rule : null]}>
                    <Icon size={20} color={t.color.content} />
                    <View style={{ flex: 1 }}>
                      <Txt variant="body">{w.title}</Txt>
                      <Txt variant="footnote" tone="muted">{w.detail}</Txt>
                    </View>
                    <Txt variant="bodyStrong">{w.points}</Txt>
                  </View>
                );
              })}
            </View>
            <Button label="See all the ways" onPress={() => { onClose(); router.push('/level'); }} />
          </>
        ) : (
          <>
            <View>
              <Line label="You have" stars={have} />
              <View style={rule}><Line label={design.name} stars={design.stars} /></View>
              <View style={rule}><Line label="Left after this" stars={-short} strong /></View>
            </View>
            <Txt variant="footnote" tone="muted">It is yours for good. Your level and badges stay the same when you spend stars.</Txt>
            <Button label="Get it for" accessibilityLabel={`Get it for ${design.stars} stars`} icon={<StarPrice stars={design.stars} size={22} color={t.color.surfaceCard} />} iconPosition="right" onPress={onGet} />
          </>
        )}
        <Txt variant="footnote" tone="muted" center>{TEST_NOTE}</Txt>
      </Sheet>
    );
  },
);
