/** Your public page: the look it has now, and every look it could have. All of them can be tried. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { Stack, useRouter } from 'expo-router';
import { Check } from 'lucide-react-native';
import { useLevelUp } from '@/lib/level-up';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { DESIGNS, designById, type PageDesign } from '@/lib/page-designs/catalog';
import type { StillBox } from '@/lib/page-designs/document';
import { useMyPage } from '@/lib/page-designs/use-my-page';
import { DesignStills } from '@/components/page-designs/design-view';
import { isMine, starsLeft, useDesigns } from '@/lib/page-designs/store';
import { StarPrice } from '@/components/page-designs/star-price';
import { TEST_NOTE } from '@/components/page-designs/get-design-sheet';
import { Button, Card, PressableScale, ScreenScroll, Txt } from '@/components/ui';

export default function PageDesignsScreen() {
  const t = useTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const userId = useSession((s) => s.session?.user.id);
  const username = useSession((s) => s.profile?.username);
  const total = useLevelUp((s) => s.levelUp?.stars.total ?? 0);
  const { owned, using, load } = useDesigns();
  useEffect(() => { if (userId) void load(userId); }, [userId, load]);

  const left = starsLeft(total, owned);
  const now = designById(using ?? undefined);
  const wide = (Math.min(width, 640) - t.spacing.screen * 2 - 14) / 2;
  // Each look, drawn with their own photo and work over an empty tile. The places
  // are measured, because a longer name or larger text moves the rows below it.
  const { person, error } = useMyPage();
  const tall = Math.round(wide / 0.68);
  const [at, setAt] = useState<Record<string, { x: number; y: number }>>({});
  const place = (id: string, x: number, y: number) => setAt((p) => (p[id]?.x === x && p[id]?.y === y ? p : { ...p, [id]: { x, y } }));
  const boxes = useMemo<StillBox[] | null>(() => (DESIGNS.every((d) => at[d.id]) ? DESIGNS.map((d) => ({ kind: d.id, ...at[d.id], w: wide, h: tall })) : null), [at, wide, tall]);
  const [stills, setStills] = useState<'wait' | 'ready' | 'failed'>('wait');
  const onState = useCallback((s: 'ready' | 'failed') => setStills(s), []);
  // After the screen has slid in, so the slide stays smooth.
  const [settled, setSettled] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setSettled(true), 450); return () => clearTimeout(timer); }, []);
  const bundled = stills === 'failed' || (!person && !!error);
  const open = (d: PageDesign) => router.push({ pathname: '/page-designs/[id]', params: { id: d.id } });

  return (
    <ScreenScroll>
      <Stack.Screen
        options={{
          title: 'Your public page',
          headerRight: () => (
            <Pressable onPress={() => router.push('/level/stars')} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${left} stars to spend. See your stars`} style={{ paddingHorizontal: 8, minHeight: 44, justifyContent: 'center' }}>
              <StarPrice stars={left} size={20} />
            </Pressable>
          ),
        }}
      />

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
            disabled={!now && !username}
            onPress={() => (now ? open(now) : router.push({ pathname: '/creator/public/[username]', params: { username: username! } }))}
          />
          {now ? null : <Button label="Edit sections" size="md" variant="secondary" style={{ flex: 1 }} onPress={() => router.push('/profile-design')} />}
        </View>
      </Card>

      <View style={{ marginTop: t.spacing.xl, gap: 4 }}>
        <Txt variant="title2" accessibilityRole="header">Try a new look</Txt>
        <Txt variant="body" tone="soft">See any of them with your own photo and work. Use your stars when you want one on your page.</Txt>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: t.spacing.xl, marginTop: t.spacing.lg }}>
        {DESIGNS.map((d) => {
          const on = d.id === using, mine = isMine(d, owned);
          return (
            <View key={d.id} onLayout={(e) => place(d.id, e.nativeEvent.layout.x, e.nativeEvent.layout.y)} style={{ width: wide }}>
            <PressableScale onPress={() => open(d)} accessibilityLabel={`${d.name}. ${d.about}. ${on ? 'On your page' : d.stars === 0 ? 'Free' : mine ? 'Yours' : `${d.stars} stars`}. Try it`}>
              <View style={[{ borderRadius: 22, backgroundColor: t.color.surfaceCard }, t.shadows.card, { height: tall }]}>
                {bundled ? <Image source={d.art} contentFit="cover" contentPosition="top" style={{ width: '100%', height: '100%', borderRadius: 22 }} />
                  : <View style={{ flex: 1, borderRadius: 22, backgroundColor: t.color.surfaceMuted, alignItems: 'center', justifyContent: 'center' }}>{stills === 'ready' ? null : <ActivityIndicator color={t.color.contentMuted} />}</View>}
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, gap: 6 }}>
                <Txt variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>{d.name}</Txt>
                {on ? <Txt variant="footnote" tone="brand">On your page</Txt> : d.stars === 0 ? <Txt variant="footnote" tone="soft">Free</Txt> : mine ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}><Check size={15} strokeWidth={3} color={t.color.content} /><Txt variant="footnote">Yours</Txt></View>
                ) : <StarPrice stars={d.stars} size={17} />}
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
        {using && at[using] ? <View pointerEvents="none" style={{ position: 'absolute', left: at[using].x, top: at[using].y, width: wide, height: tall, borderRadius: 22, borderWidth: 3, borderColor: t.color.brand }} /> : null}
      </View>
      {now ? <Button label="Go back to Classic" variant="ghost" onPress={() => useDesigns.getState().use(null)} style={{ marginTop: t.spacing.lg }} /> : null}
      <Txt variant="footnote" tone="muted" center style={{ marginTop: t.spacing.lg }}>{TEST_NOTE}</Txt>
    </ScreenScroll>
  );
}
