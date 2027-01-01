/**
 * Looks side by side, two to a row, each filled with the creator's own photo and work.
 * One web view draws all of them (see DesignStills). `plain` shows the pictures that
 * come with the app instead, for a list too long to draw on a phone.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Image } from 'expo-image';
import { Check } from 'lucide-react-native';
import type { DesignKind, DesignPerson } from '@influnet/core/page-designs';
import { useTheme } from '@/lib/theme';
import type { PageDesign } from '@/lib/page-designs/catalog';
import type { StillBox } from '@/lib/page-designs/document';
import { DesignStills } from '@/components/page-designs/design-view';
import { StarPrice } from '@/components/page-designs/star-price';
import { PressableScale, Txt } from '@/components/ui';

const GAP = 14;

export function DesignGrid({ designs, width, person, plain = false, on, says, cost, onOpen }: {
  designs: PageDesign[];
  /** Of the whole grid. */
  width: number;
  person: DesignPerson | null;
  plain?: boolean;
  /** The one on their page now. */
  on: DesignKind | null;
  says: (d: PageDesign) => { text: string; strong?: boolean };
  cost: (d: PageDesign) => number | null;
  onOpen: (d: PageDesign) => void;
}) {
  const t = useTheme();
  const wide = (width - GAP) / 2;
  const tall = Math.round(wide / 0.68);
  // The places are measured, because a longer name or larger text moves the rows below it.
  const [at, setAt] = useState<Record<string, { x: number; y: number }>>({});
  const place = (id: string, x: number, y: number) => setAt((p) => (p[id]?.x === x && p[id]?.y === y ? p : { ...p, [id]: { x, y } }));
  const boxes = useMemo<StillBox[] | null>(() => (designs.every((d) => at[d.id]) ? designs.map((d) => ({ kind: d.id, ...at[d.id], w: wide, h: tall })) : null), [designs, at, wide, tall]);
  const [stills, setStills] = useState<'wait' | 'ready' | 'failed'>('wait');
  const onState = useCallback((s: 'ready' | 'failed') => setStills(s), []);
  // After the screen has slid in, so the slide stays smooth.
  const [settled, setSettled] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setSettled(true), 450); return () => clearTimeout(timer); }, []);
  const bundled = plain || stills === 'failed';

  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: GAP, rowGap: t.spacing.xl, marginTop: t.spacing.lg }}>
      {designs.map((d) => {
        const used = d.id === on, price = cost(d), say = says(d);
        const text = used ? 'On your page' : say.text;
        return (
          <View key={d.id} onLayout={(e) => place(d.id, e.nativeEvent.layout.x, e.nativeEvent.layout.y)} style={{ width: wide }}>
            <PressableScale onPress={() => onOpen(d)} accessibilityLabel={`${d.name}. ${d.niche ? `For ${d.niche}. ` : ''}${d.about}. ${text}. Try it`}>
              <View style={[{ borderRadius: 22, backgroundColor: t.color.surfaceCard }, t.shadows.card, { height: tall }]}>
                {bundled ? <Image source={d.art} contentFit="cover" contentPosition="top" style={{ width: '100%', height: '100%', borderRadius: 22 }} />
                  : <View style={{ flex: 1, borderRadius: 22, backgroundColor: t.color.surfaceMuted, alignItems: 'center', justifyContent: 'center' }}>{stills === 'ready' ? null : <ActivityIndicator color={t.color.contentMuted} />}</View>}
              </View>
              {d.niche ? <Txt variant="footnote" tone="soft" numberOfLines={1} style={{ marginTop: 10 }}>{d.niche}</Txt> : null}
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: d.niche ? 0 : 10, gap: 6 }}>
                <Txt variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>{d.name}</Txt>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                  {used ? <Check size={15} strokeWidth={3} color={t.color.brand} /> : null}
                  {price && !used ? <StarPrice stars={price} size={16} /> : <Txt variant="footnote" tone={used ? 'brand' : say.strong ? 'soft' : 'muted'}>{text}</Txt>}
                </View>
              </View>
              <Txt variant="footnote" tone="muted" numberOfLines={2}>{d.about}</Txt>
            </PressableScale>
          </View>
        );
      })}
      {settled && boxes && person && !bundled ? (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: stills === 'ready' ? 1 : 0 }}>
          <DesignStills boxes={boxes} person={person} radius={22} onState={onState} />
        </View>
      ) : null}
      {on && at[on] ? <View pointerEvents="none" style={{ position: 'absolute', left: at[on].x, top: at[on].y, width: wide, height: tall, borderRadius: 22, borderWidth: 3, borderColor: t.color.brand }} /> : null}
    </View>
  );
}
