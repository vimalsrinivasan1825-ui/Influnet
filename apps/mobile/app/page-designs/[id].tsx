/**
 * Trying one look, live, with the creator's own photo and work. The page fills the
 * screen, as a brand would see it; only a close button, the button that uses it and
 * a full screen button float over the bottom of it. Full screen hides those too, and Back or the small X
 * brings them back.
 */
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Check, EyeOff, Maximize2, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { STAR_ART } from '@/lib/level-up-art';
import { usePrivateScreen } from '@/lib/private-screen';
import { useTheme } from '@/lib/theme';
import { designById } from '@/lib/page-designs/catalog';
import { useMyPage } from '@/lib/page-designs/use-my-page';
import { RoundButton } from '@/components/detail-screen';
import { DesignView } from '@/components/page-designs/design-view';
import { Button, EmptyState, ErrorState, Screen, Txt } from '@/components/ui';

export default function PageDesignScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const design = designById(id);
  const { page, person, on: active, offered, waiting, price, left, get, put, error, refresh } = useMyPage();
  const [full, setFull] = useState(false);
  const [saving, setSaving] = useState(false);

  const mine = !!design && !!offered(design.id);
  // Their own design is theirs to show around. Anything else stays on this screen.
  const covered = usePrivateScreen(!mine);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/page-designs'));

  // Android's Back leaves full screen first, then the page.
  useFocusEffect(useCallback(() => {
    if (!full) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setFull(false); return true; });
    return () => sub.remove();
  }, [full]));

  if (!design) return <Screen><EmptyState title="That look is not here" body="Pick another one from your public page." /></Screen>;
  const on = active === design.id;
  const cost = price(design.id);
  // For their topic, with something still to fill in: the list of looks says what.
  const almost = !!design && waiting(design.id);
  const label = on ? 'On your page' : !page ? 'One moment' : mine ? 'Use this look' : cost ? `Get it for ${cost} stars` : almost ? 'Finish your profile' : design.niche ? `For ${design.niche}` : 'Coming soon';
  const use = async (pay?: number) => {
    setSaving(true);
    const done = (pay == null || await get(design.id, pay)) && await put(design.id);
    setSaving(false);
    if (done) router.dismissTo('/page-designs');
  };
  const buy = (stars: number) => {
    // Without a photo the page keeps today's look, so that comes before any stars.
    if (!page?.photo) {
      Alert.alert('Add a profile photo first', 'A design is built around your photo. No stars were used.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Add photo', onPress: () => router.push('/edit-profile') },
      ]);
      return;
    }
    if (left < stars) {
      const short = stars - left;
      Alert.alert(`You need ${short} more ${short === 1 ? 'star' : 'stars'}`, `You have ${left}. You get stars for opening the app, filling in your profile and finishing projects.`, [
        { text: 'Not now', style: 'cancel' },
        { text: 'My stars', onPress: () => router.push('/level') },
      ]);
      return;
    }
    Alert.alert(`Get ${design.name} for ${stars} stars?`, `You have ${left}, so ${left - stars} stay with you. It is yours to keep, and it goes on your page now. Your level does not change.`, [
      { text: 'Not now', style: 'cancel' },
      { text: 'Get it', onPress: () => void use(stars) },
    ]);
  };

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
              label={label}
              icon={on ? <Check size={18} color={t.color.surfaceCard} /> : cost ? <Image source={STAR_ART} contentFit="contain" style={{ width: 20, height: 20 }} /> : undefined}
              loading={saving}
              disabled={on || saving || (!mine && !cost && !almost)}
              onPress={() => (almost ? router.dismissTo('/page-designs') : cost ? buy(cost) : void use())}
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
    </View>
  );
}
