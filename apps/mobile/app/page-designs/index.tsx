/** Your public page: the look it has now, and every look it could have. All of them can be tried. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { Redirect, Stack, useRouter } from 'expo-router';
import { Check } from 'lucide-react-native';
import { useFeatureSeen } from '@/lib/feature-seen';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { DESIGNS, designById, type PageDesign } from '@/lib/page-designs/catalog';
import type { StillBox } from '@/lib/page-designs/document';
import { useMyPage } from '@/lib/page-designs/use-my-page';
import { DesignStills } from '@/components/page-designs/design-view';
import { StarPrice } from '@/components/page-designs/star-price';
import { Button, Card, ErrorState, PressableScale, Screen, ScreenScroll, Txt } from '@/components/ui';

export default function PageDesignsScreen() {
  useFeatureSeen('designs');
  const t = useTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const username = useSession((s) => s.profile?.username);
  const wide = (Math.min(width, 640) - t.spacing.screen * 2 - 14) / 2;
  // Each look, drawn with their own photo and work over an empty tile. The places
  // are measured, because a longer name or larger text moves the rows below it.
  const { page, person, on, offered, price, left, put, error, refresh } = useMyPage();
  const now = designById(on ?? undefined);
  const tall = Math.round(wide / 0.68);
  const [at, setAt] = useState<Record<string, { x: number; y: number }>>({});
  const place = (id: string, x: number, y: number) => setAt((p) => (p[id]?.x === x && p[id]?.y === y ? p : { ...p, [id]: { x, y } }));
  const boxes = useMemo<StillBox[] | null>(() => (DESIGNS.every((d) => at[d.id]) ? DESIGNS.map((d) => ({ kind: d.id, ...at[d.id], w: wide, h: tall })) : null), [at, wide, tall]);
  const [stills, setStills] = useState<'wait' | 'ready' | 'failed'>('wait');
  const onState = useCallback((s: 'ready' | 'failed') => setStills(s), []);
  // After the screen has slid in, so the slide stays smooth.
  const [settled, setSettled] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setSettled(true), 450); return () => clearTimeout(timer); }, []);
  const bundled = stills === 'failed' || (!!page && !person);
  const open = (d: PageDesign) => router.push({ pathname: '/page-designs/[id]', params: { id: d.id } });

  // Switched off since this screen was opened: the section editor is what they have.
  if (page && !page.enabled) return <Redirect href="/profile-design" />;
  if (!page && error) return <Screen><Stack.Screen options={{ title: 'Your public page' }} /><ErrorState message={error} onRetry={refresh} /></Screen>;
  const needs = !page ? null
    : !page.instagram_verified ? { say: 'Verify your Instagram to put a design on your page.', label: 'Verify Instagram', go: () => router.push('/verification') }
    : !page.photo ? { say: 'Add a profile photo to put a design on your page.', label: 'Add a photo', go: () => router.push('/edit-profile') }
    : null;

  return (
    <ScreenScroll>
      <Stack.Screen options={{ title: 'Your public page' }} />

      <Card style={{ gap: t.spacing.md }}>
        <View style={{ flexDirection: 'row', gap: t.spacing.md, alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <Txt variant="footnote" tone="muted">On your page now</Txt>
            <Txt variant="title3">{now?.name ?? 'Classic'}</Txt>
            {username ? <Txt variant="footnote" tone="soft" numberOfLines={1}>influnet.io/{username}</Txt> : null}
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: t.spacing.sm }}>
          <Button
            label="See it"
            size="md"
            variant="secondary"
            style={{ flex: 1 }}
            disabled={!username}
            onPress={() => router.push({ pathname: '/creator/public/[username]', params: { username: username! } })}
          />
          {now ? null : <Button label="Edit sections" size="md" variant="secondary" style={{ flex: 1 }} onPress={() => router.push('/profile-design')} />}
        </View>
      </Card>

      {needs ? (
        <Card style={{ gap: t.spacing.md, marginTop: t.spacing.md }}>
          <Txt variant="body">{needs.say}</Txt>
          <Button label={needs.label} size="md" onPress={needs.go} />
        </Card>
      ) : null}

      <View style={{ marginTop: t.spacing.xl, gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <Txt variant="title2" accessibilityRole="header" style={{ flexShrink: 1 }}>Try a new look</Txt>
          {page?.stars ? (
            <PressableScale onPress={() => router.push('/level/stars')} accessibilityRole="button" accessibilityLabel={`You have ${left} stars`}>
              <View style={{ paddingHorizontal: 12, minHeight: 36, justifyContent: 'center', borderRadius: 18, backgroundColor: t.color.surfaceCard }}><StarPrice stars={left} /></View>
            </PressableScale>
          ) : null}
        </View>
        <Txt variant="body" tone="soft">See any of them with your own photo and work, then put one on your page.</Txt>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: t.spacing.xl, marginTop: t.spacing.lg }}>
        {DESIGNS.map((d) => {
          const used = d.id === on, mine = offered(d.id), cost = price(d.id);
          const says = used ? 'On your page' : !page ? '' : cost ? `${cost} stars` : !mine ? 'Coming soon' : mine.stars === 0 ? 'Free' : 'Yours';
          return (
            <View key={d.id} onLayout={(e) => place(d.id, e.nativeEvent.layout.x, e.nativeEvent.layout.y)} style={{ width: wide }}>
            <PressableScale onPress={() => open(d)} accessibilityLabel={`${d.name}. ${d.about}. ${says}. Try it`}>
              <View style={[{ borderRadius: 22, backgroundColor: t.color.surfaceCard }, t.shadows.card, { height: tall }]}>
                {bundled ? <Image source={d.art} contentFit="cover" contentPosition="top" style={{ width: '100%', height: '100%', borderRadius: 22 }} />
                  : <View style={{ flex: 1, borderRadius: 22, backgroundColor: t.color.surfaceMuted, alignItems: 'center', justifyContent: 'center' }}>{stills === 'ready' ? null : <ActivityIndicator color={t.color.contentMuted} />}</View>}
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, gap: 6 }}>
                <Txt variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>{d.name}</Txt>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                  {used ? <Check size={15} strokeWidth={3} color={t.color.brand} /> : null}
                  {cost && !used ? <StarPrice stars={cost} size={16} /> : <Txt variant="footnote" tone={used ? 'brand' : mine ? 'soft' : 'muted'}>{says}</Txt>}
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
      {page?.active ? <Button label="Go back to Classic" variant="ghost" onPress={() => void put(null)} style={{ marginTop: t.spacing.lg }} /> : null}
    </ScreenScroll>
  );
}
