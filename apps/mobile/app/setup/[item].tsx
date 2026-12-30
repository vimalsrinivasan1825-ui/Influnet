/**
 * One thing to fill in after the short signup: price, topics, city, bio,
 * languages or photo. Saving pays its stars and moves to the next one that is
 * still empty, so someone in the mood finishes all of them.
 */
import { useEffect, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import {
  COLLAB_TYPES, INDIAN_STATES, LANGUAGES, MIN_BIO, NICHES, SETUP, SETUP_KEYS, isSetupKey, parseStartingPrice, type SetupKey,
} from '@influnet/core';
import { endpoints } from '@/lib/api';
import { refreshSetup, useAppCards } from '@/lib/app-cards';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { uploadImage } from '@/lib/upload';
import { invalidateFetchCache } from '@/lib/use-fetch';
import { CityField } from '@/components/city-field';
import { StarPrice } from '@/components/page-designs/star-price';
import { Avatar, Button, Chip, ChipWrap, ErrorState, Field, KeyboardAvoider, ScreenScroll, SkeletonCard, StickyFooter, Txt } from '@/components/ui';

const GENDERS = { male: 'Male', female: 'Female', 'non-binary': 'Non-binary', 'prefer-not-to-say': 'Prefer not to say' };

interface Answers {
  name: string;
  price: string;
  negotiable: boolean | null;
  niche: string[];
  collab: string[];
  city: string;
  state: string;
  bio: string;
  languages: string[];
  gender: string;
  photo: string;
}
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const text = (v: unknown) => (typeof v === 'string' ? v : '');

export default function SetupScreen() {
  const t = useTheme();
  const router = useRouter();
  const { item } = useLocalSearchParams<{ item: string }>();
  const key: SetupKey = isSetupKey(item) ? item : 'price';
  const setup = useAppCards((s) => s.setup);
  const loadProfile = useSession((s) => s.loadProfile);
  const [a, setA] = useState<Answers | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tries, setTries] = useState(0);
  const set = (part: Partial<Answers>) => setA((x) => (x ? { ...x, ...part } : x));

  useEffect(() => {
    let live = true;
    void (async () => {
      setError(null);
      const res = await endpoints.getProfile<{ profile: Record<string, unknown> }>();
      if (!live) return;
      const p = res.data?.profile;
      if (!res.ok || !p) return setError(res.error ?? 'Could not load your profile.');
      setA({
        name: text(p.name), price: typeof p.pricing_min === 'number' && p.pricing_min > 0 ? String(p.pricing_min) : '',
        negotiable: typeof p.price_negotiable === 'boolean' ? p.price_negotiable : null,
        niche: list(p.niche), collab: list(p.collab_types), city: text(p.city), state: text(p.state), bio: text(p.bio),
        languages: list(p.languages), gender: text(p.gender), photo: text(p.avatar_url),
      });
    })();
    return () => { live = false; };
  }, [tries]);

  if (error) return <ScreenScroll><ErrorState message={error} onRetry={() => setTries((n) => n + 1)} /></ScreenScroll>;
  if (!a) return <ScreenScroll><SkeletonCard /></ScreenScroll>;

  const price = parseStartingPrice(a.price);
  const ready: Record<SetupKey, boolean> = {
    price: price !== null && a.negotiable !== null,
    work: a.niche.length > 0 && a.collab.length > 0,
    place: a.city.trim().length > 1 && !!a.state,
    about: a.bio.trim().length >= MIN_BIO,
    languages: a.languages.length > 0 && !!a.gender,
    photo: !!a.photo,
  };
  const changes: Record<SetupKey, Record<string, unknown>> = {
    price: { pricing_min: price, price_negotiable: a.negotiable },
    work: { niche: a.niche, collab_types: a.collab },
    place: { city: a.city.trim(), state: a.state, location: [a.city.trim(), a.state].filter(Boolean).join(', ') },
    about: { bio: a.bio.trim() },
    languages: { languages: a.languages, gender: a.gender },
    photo: { avatar_url: a.photo },
  };
  const stars = setup?.items.find((i) => i.key === key && !i.done)?.stars ?? 0;
  const toggle = (all: string[], v: string) => (all.includes(v) ? all.filter((x) => x !== v) : [...all, v]);

  async function pickPhoto() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return Alert.alert('Photo access needed', 'Allow photo access in Settings to add your picture.');
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.85 });
    const asset = res.canceled ? null : res.assets[0];
    if (!asset) return;
    setBusy(true);
    try {
      const { url } = await uploadImage({ uri: asset.uri, fileName: asset.fileName, mimeType: asset.mimeType }, 'profile');
      set({ photo: url });
    } catch (err) {
      Alert.alert('Upload failed', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    setProblem(null);
    const res = await endpoints.updateProfile(changes[key]);
    if (!res.ok) {
      setBusy(false);
      return setProblem(res.error ?? 'Could not save. Please try again.');
    }
    invalidateFetchCache('profile-public');
    invalidateFetchCache('profile-full');
    await Promise.all([refreshSetup(), loadProfile().catch(() => {})]);
    setBusy(false);
    const now = useAppCards.getState().setup;
    const next = SETUP_KEYS.find((k) => k !== key && now?.short && now.items.some((i) => i.key === k && !i.done));
    if (next) router.setParams({ item: next });
    else if (router.canGoBack()) router.back();
    else router.replace('/home');
  }

  const label = (s: string) => <Txt variant="footnote" tone="muted" style={{ fontWeight: '600' }}>{s}</Txt>;
  const chips = (all: readonly string[], chosen: string[], onPick: (v: string) => void) => (
    <ChipWrap>{all.map((v) => <Chip key={v} label={v} selected={chosen.includes(v)} onPress={() => onPick(v)} />)}</ChipWrap>
  );

  return (
    <KeyboardAvoider style={{ backgroundColor: t.color.surfaceCard }}>
      <Stack.Screen options={{ title: SETUP[key].short }} />
      <ScreenScroll contentContainerStyle={{ paddingTop: t.spacing.lg, gap: t.spacing.xl }}>
        <View style={{ gap: 6 }}>
          <Txt variant="title1" accessibilityRole="header">{SETUP[key].title}</Txt>
          <Txt variant="body" tone="soft">{SETUP[key].why}</Txt>
          {stars > 0 ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Txt variant="footnote" tone="soft">You get</Txt><StarPrice stars={stars} /></View> : null}
        </View>

        {key === 'price' ? (
          <>
            <Field label="Your starting price (₹)" value={a.price} onChangeText={(v) => set({ price: v.replace(/[^0-9]/g, '').slice(0, 8) })} placeholder="5000" keyboardType="number-pad" hint="The least you charge for one collaboration." />
            <View style={{ gap: 8 }}>
              {label('Open to negotiation?')}
              <ChipWrap>
                <Chip label="Yes" selected={a.negotiable === true} onPress={() => set({ negotiable: true })} />
                <Chip label="No, fixed price" selected={a.negotiable === false} onPress={() => set({ negotiable: false })} />
              </ChipWrap>
            </View>
          </>
        ) : key === 'work' ? (
          <>
            <View style={{ gap: 8 }}>{label('Topics')}{chips(NICHES, a.niche, (v) => set({ niche: toggle(a.niche, v) }))}</View>
            <View style={{ gap: 8 }}>{label('Formats')}{chips(COLLAB_TYPES, a.collab, (v) => set({ collab: toggle(a.collab, v) }))}</View>
          </>
        ) : key === 'place' ? (
          <>
            <CityField label="City" value={a.city} onChangeText={(city) => set({ city })} placeholder="Bengaluru" />
            <View style={{ gap: 8 }}>{label('State')}{chips(INDIAN_STATES, [a.state], (state) => set({ state }))}</View>
          </>
        ) : key === 'about' ? (
          <Field label="Your bio" value={a.bio} onChangeText={(bio) => set({ bio })} multiline placeholder="Food and travel creator from Chennai. I make recipe reels and honest restaurant reviews." hint={`At least ${MIN_BIO} characters. This is the first thing brands read.`} />
        ) : key === 'languages' ? (
          <>
            <View style={{ gap: 8 }}>{label('Languages')}{chips(LANGUAGES, a.languages, (v) => set({ languages: toggle(a.languages, v) }))}</View>
            <View style={{ gap: 8 }}>
              {label('Gender')}
              <ChipWrap>{Object.entries(GENDERS).map(([v, l]) => <Chip key={v} label={l} selected={a.gender === v} onPress={() => set({ gender: v })} />)}</ChipWrap>
            </View>
          </>
        ) : (
          <View style={{ alignItems: 'center', gap: 14 }}>
            <Pressable onPress={() => void pickPhoto()} disabled={busy} accessibilityRole="button" accessibilityLabel="Choose a photo">
              <Avatar uri={a.photo || undefined} name={a.name} size={132} />
            </Pressable>
            <Button label={a.photo ? 'Choose another' : 'Choose a photo'} variant="secondary" size="md" onPress={() => void pickPhoto()} disabled={busy} />
          </View>
        )}
        {problem ? <Txt variant="footnote" tone="danger">{problem}</Txt> : null}
      </ScreenScroll>
      <StickyFooter>
        <Button variant="brand" label="Save" onPress={() => void save()} disabled={!ready[key] || busy} loading={busy} />
      </StickyFooter>
    </KeyboardAvoider>
  );
}
