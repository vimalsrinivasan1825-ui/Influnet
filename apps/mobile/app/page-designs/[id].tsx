/** Trying one look, live, with the creator's own photo and work. Only they can see it. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { EyeOff, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { endpoints } from '@/lib/api';
import { PROFILE_CACHE_KEY } from '@/lib/home-data';
import { useLevelUp } from '@/lib/level-up';
import { usePrivateScreen } from '@/lib/private-screen';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { useFetch } from '@/lib/use-fetch';
import { usePortfolio } from '@/lib/use-portfolio';
import { designById } from '@/lib/page-designs/catalog';
import { exampleCreator } from '@/lib/page-designs/document';
import { personFromHome, type HomeForDesign } from '@/lib/page-designs/from-home';
import { isMine, starsLeft, useDesigns } from '@/lib/page-designs/store';
import { RoundButton } from '@/components/detail-screen';
import { DesignView } from '@/components/page-designs/design-view';
import { GetDesignSheet } from '@/components/page-designs/get-design-sheet';
import { StarPrice } from '@/components/page-designs/star-price';
import { Button, EmptyState, ErrorState, Screen, SegmentedControl, StickyFooter, Txt, type SheetRef } from '@/components/ui';

export default function PageDesignScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const design = designById(id);
  const userId = useSession((s) => s.session?.user.id);
  const username = useSession((s) => s.profile?.username);
  const levelUp = useLevelUp((s) => s.levelUp);
  const { owned, using, load, unlock, use } = useDesigns();
  useEffect(() => { if (userId) void load(userId); }, [userId, load]);
  const { data: home, error, refresh } = useFetch<HomeForDesign>(() => endpoints.home<HomeForDesign>(), { cacheKey: PROFILE_CACHE_KEY });
  const work = usePortfolio();
  const [who, setWho] = useState<'me' | 'example'>('me');
  const sheet = useRef<SheetRef>(null);

  const mine = !!design && isMine(design, owned);
  // Their own design is theirs to show around. Anything else stays on this screen.
  const covered = usePrivateScreen(!mine);
  const me = useMemo(() => (home && !work.loading ? personFromHome(home, levelUp, work.items) : null), [home, levelUp, work.items, work.loading]);
  const person = useMemo(() => (who === 'example' ? exampleCreator() : me), [who, me]);
  const left = starsLeft(levelUp?.stars.total ?? 0, owned);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/page-designs'));

  if (!design) return <Screen><EmptyState title="That look is not here" body="Pick another one from your public page." /></Screen>;
  const on = using === design.id;

  return (
    <View style={{ flex: 1, backgroundColor: t.color.surfaceCard }}>
      <Stack.Screen options={{ headerShown: false, fullScreenGestureEnabled: false }} />
      <View style={{ paddingTop: insets.top + 6, paddingBottom: 8, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <RoundButton label="Close" onPress={back}><X size={21} color={t.color.content} /></RoundButton>
        <View style={{ flex: 1 }}>
          <SegmentedControl segments={[{ value: 'me', label: 'My page' }, { value: 'example', label: 'Example' }]} value={who} onChange={setWho} />
        </View>
        <StarPrice stars={left} size={20} />
      </View>

      <View style={{ flex: 1, overflow: 'hidden', backgroundColor: t.color.surface }}>
        {person ? (
          <DesignView key={who} kind={design.id} person={person} markedFor={mine ? null : username || 'influnet'} />
        ) : error ? (
          <ErrorState message={error} onRetry={refresh} />
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={t.color.brand} /></View>
        )}
        {covered ? (
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: t.color.surfaceCard, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            <EyeOff size={30} color={t.color.contentMuted} />
            <Txt variant="bodyStrong">Preview hidden</Txt>
          </View>
        ) : null}
      </View>

      <StickyFooter>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
          <View style={{ flex: 1 }}>
            <Txt variant="title3" numberOfLines={1}>{design.name}</Txt>
            <Txt variant="footnote" tone="muted" numberOfLines={2}>{on ? 'On your page' : mine ? (design.stars ? 'Yours for good' : 'Free to use') : 'Only you can see this preview'}</Txt>
          </View>
          <Button
            inline
            label={on ? 'On your page' : mine ? 'Use this look' : `Get it, ${design.stars} stars`}
            disabled={on}
            onPress={() => (mine ? use(design.id) : sheet.current?.expand())}
          />
        </View>
      </StickyFooter>
      <GetDesignSheet
        ref={sheet}
        design={design}
        have={left}
        owned={mine}
        onGet={() => unlock(design.id)}
        onUse={() => { use(design.id); sheet.current?.close(); router.dismissTo('/page-designs'); }}
        onClose={() => sheet.current?.close()}
      />
    </View>
  );
}
