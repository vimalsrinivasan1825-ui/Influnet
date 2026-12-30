/**
 * Trying one look, live, with the creator's own photo and work. The page fills the
 * screen, as a brand would see it; only a close button, the price and a full screen
 * button float over the bottom of it. Full screen hides those too, and Back or the small X
 * brings them back.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Pressable, View } from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Check, EyeOff, Maximize2, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePrivateScreen } from '@/lib/private-screen';
import { useLevelUp } from '@/lib/level-up';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { designById } from '@/lib/page-designs/catalog';
import { isMine, starsLeft, useDesigns } from '@/lib/page-designs/store';
import { useMyPage } from '@/lib/page-designs/use-my-page';
import { RoundButton } from '@/components/detail-screen';
import { DesignView } from '@/components/page-designs/design-view';
import { GetDesignSheet } from '@/components/page-designs/get-design-sheet';
import { StarPrice } from '@/components/page-designs/star-price';
import { Button, EmptyState, ErrorState, Screen, Txt, type SheetRef } from '@/components/ui';

export default function PageDesignScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const design = designById(id);
  const userId = useSession((s) => s.session?.user.id);
  const total = useLevelUp((s) => s.levelUp?.stars.total ?? 0);
  const { owned, using, load, unlock, use } = useDesigns();
  useEffect(() => { if (userId) void load(userId); }, [userId, load]);
  const { person, error, refresh } = useMyPage();
  const [full, setFull] = useState(false);
  const sheet = useRef<SheetRef>(null);

  const mine = !!design && isMine(design, owned);
  // Their own design is theirs to show around. Anything else stays on this screen.
  const covered = usePrivateScreen(!mine);
  const left = starsLeft(total, owned);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/page-designs'));

  // Android's Back leaves full screen first, then the page.
  useFocusEffect(useCallback(() => {
    if (!full) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setFull(false); return true; });
    return () => sub.remove();
  }, [full]));

  if (!design) return <Screen><EmptyState title="That look is not here" body="Pick another one from your public page." /></Screen>;
  const on = using === design.id;

  return (
    <View style={{ flex: 1, backgroundColor: t.color.surface }}>
      <Stack.Screen options={{ headerShown: false, fullScreenGestureEnabled: false }} />
      <StatusBar hidden={full} animated />
      {person ? (
        <DesignView kind={design.id} person={person} top={insets.top} />
      ) : error ? (
        <ErrorState message={error} onRetry={refresh} />
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={t.color.brand} /></View>
      )}

      {full ? (
        <Pressable
          onPress={() => setFull(false)}
          hitSlop={14}
          accessibilityRole="button"
          accessibilityLabel="Leave full screen"
          style={({ pressed }) => ({ position: 'absolute', top: insets.top + 8, right: 14, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.28)', opacity: pressed ? 0.5 : 0.7 })}
        >
          <X size={17} color="#fff" />
        </Pressable>
      ) : (
        <>
          <View pointerEvents="box-none" style={{ position: 'absolute', left: t.spacing.screen, right: t.spacing.screen, bottom: insets.bottom + 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <RoundButton label="Close" onPress={back}><X size={21} color={t.color.content} /></RoundButton>
            <Button
              inline
              variant="primary"
              label={on ? 'On your page' : mine ? 'Use this look' : 'Get it'}
              accessibilityLabel={on ? 'On your page' : mine ? 'Use this look' : `Get it for ${design.stars} stars`}
              icon={on ? <Check size={18} color={t.color.surfaceCard} /> : mine ? undefined : <StarPrice stars={design.stars} size={22} color={t.color.surfaceCard} />}
              iconPosition={on ? 'left' : 'right'}
              disabled={on}
              onPress={() => (mine ? use(design.id) : sheet.current?.expand())}
              style={{ alignSelf: 'center', flexShrink: 1, ...t.shadows.card, ...(on ? { opacity: 1 } : null) }}
            />
            {person ? <RoundButton label="See it in full screen" onPress={() => setFull(true)}><Maximize2 size={19} color={t.color.content} /></RoundButton> : <View style={{ width: 44 }} />}
          </View>
        </>
      )}

      {covered ? (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: t.color.surfaceCard, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
          <EyeOff size={30} color={t.color.contentMuted} />
          <Txt variant="bodyStrong">Preview hidden</Txt>
        </View>
      ) : null}

      <GetDesignSheet
        ref={sheet}
        design={design}
        person={person}
        have={left}
        owned={mine}
        onGet={() => unlock(design.id)}
        onUse={() => { use(design.id); sheet.current?.close(); router.dismissTo('/page-designs'); }}
        onClose={() => sheet.current?.close()}
      />
    </View>
  );
}
