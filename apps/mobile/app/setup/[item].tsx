/**
 * One thing to fill in after the short signup: price, topics, city, bio, languages or
 * photo. Saving shows what it paid; from there they go on to the next one or home.
 */
import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, useWindowDimensions, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import type { ScrollView } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import {
  COLLAB_TYPES, guessPlace, LANGUAGES, MIN_BIO, NICHES, SETUP, SETUP_KEYS, isSetupKey, parseStartingPrice, placeArt, type SetupKey,
} from '@influnet/core';
import { endpoints } from '@/lib/api';
import { refreshSetup, useAppCards } from '@/lib/app-cards';
import { useInstagramFound } from '@/lib/instagram-found';
import { useLevelUp } from '@/lib/level-up';
import { PLACE_ART } from '@/lib/place-art';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { ART, FORMAT_ART, topicArt } from '@/lib/topic-art';
import { uploadImage } from '@/lib/upload';
import { invalidateFetchCache } from '@/lib/use-fetch';
import { PictureGrid } from '@/components/setup/picture-grid';
import { PlacePicker, type PlaceAnswer } from '@/components/setup/place-picker';
import { PriceDial } from '@/components/setup/price-dial';
import { RewardPopup, type Reward } from '@/components/setup/reward-popup';
import { RewardTag } from '@/components/setup/reward-tag';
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
/** Where the slider starts for someone with no price yet. */
const FIRST_PRICE = 5_000;
const TOPICS = NICHES.map((v) => ({ value: v, label: v, art: topicArt(v) }));
/** What they typed themselves: tidy, and the same as one of ours when it is one. */
function ownTopic(v: string) {
  const tidy = v.trim().replace(/\s+/g, ' ').slice(0, 30);
  return NICHES.find((n) => n.toLowerCase() === tidy.toLowerCase()) ?? tidy.charAt(0).toUpperCase() + tidy.slice(1);
}
const FORMATS = COLLAB_TYPES.map((v) => ({ value: v, label: v, art: FORMAT_ART[v] ?? ART.camera }));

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
  const [reward, setReward] = useState<Reward | null>(null);
  /** Topics first, then formats: two short choices instead of one long page. */
  const [formats, setFormats] = useState(false);
  /** They said the guessed city is not theirs. */
  const [notThere, setNotThere] = useState(false);
  /** The keyboard is up for the city or the price: the heading makes room. */
  const [typing, setTyping] = useState(false);
  const scroller = useRef<ScrollView>(null);
  const { height } = useWindowDimensions();
  const handle = useSession((s) => s.profile?.instagram_handle);
  const found = useInstagramFound(handle);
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
        name: text(p.name), price: typeof p.pricing_min === 'number' && p.pricing_min > 0 ? String(p.pricing_min) : String(FIRST_PRICE),
        negotiable: typeof p.price_negotiable === 'boolean' ? p.price_negotiable : true,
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
    place: !!a.state && (a.city.trim().length > 1 || !a.city),
    about: a.bio.trim().length >= MIN_BIO,
    languages: a.languages.length > 0 && !!a.gender,
    photo: !!a.photo,
  };
  const changes: Record<SetupKey, Record<string, unknown>> = {
    price: { pricing_min: price, price_negotiable: a.negotiable },
    work: { niche: a.niche, collab_types: a.collab },
    place: {},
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

  /** A guess is asked only while nothing is saved. Their Instagram bio, or the one it filled in here. */
  const guess = key === 'place' && !a.city && !a.state && !notThere ? guessPlace(found?.bio) ?? guessPlace(a.bio) : null;

  function earned(place: PlaceAnswer): Reward {
    if (key === 'place') {
      const art = placeArt(place);
      return { title: place.city || place.state, quote: art.line, caption: art.shows, art: PLACE_ART[art.key], stars };
    }
    const art = { price: ART.coin, work: topicArt(a!.niche[0] ?? ''), about: ART.chat, languages: ART.megaphone, photo: ART.camera }[key];
    const title = { price: 'Your price is set', work: 'Brands know what you make', about: 'That sounds like you', languages: 'Heard in every language', photo: 'Looking good' }[key];
    return { title, art, stars };
  }

  async function save(place: PlaceAnswer = { city: a!.city.trim(), state: a!.state }) {
    setBusy(true);
    setProblem(null);
    const done = earned(place);
    const res = await endpoints.updateProfile(key === 'place' ? { ...place, location: [...new Set([place.city, place.state])].filter(Boolean).join(', ') } : changes[key]);
    if (!res.ok) {
      setBusy(false);
      return setProblem(res.error ?? 'Could not save. Please try again.');
    }
    invalidateFetchCache('profile-public');
    invalidateFetchCache('profile-full');
    await Promise.all([refreshSetup(), loadProfile().catch(() => {})]);
    setBusy(false);
    // The card says it bigger, so the small pill over the screen does not.
    const { toast, clearToast } = useLevelUp.getState();
    if (toast) clearToast(toast.id);
    setReward(done);
  }

  const next = SETUP_KEYS.map((k) => setup?.items.find((i) => i.key === k)).find((i) => i && i.key !== key && !i.done && setup?.short);
  function goOn() {
    setReward(null);
    setFormats(false);
    setNotThere(false);
    if (next) router.setParams({ item: next.key });
  }
  const twoSteps = key === 'work' && !formats;

  const label = (s: string) => <Txt variant="footnote" tone="muted" style={{ fontWeight: '600' }}>{s}</Txt>;
  const chips = (all: readonly string[], chosen: string[], onPick: (v: string) => void) => (
    <ChipWrap>{all.map((v) => <Chip key={v} label={v} selected={chosen.includes(v)} onPress={() => onPick(v)} />)}</ChipWrap>
  );

  const heading = typing ? null : (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Txt variant="title1" accessibilityRole="header">{key === 'work' && formats ? 'How do you make it?' : guess ? 'Is this your place?' : SETUP[key].title}</Txt>
            <Txt variant="callout" tone="soft">{key === 'work' ? (formats ? 'Pick every format you do.' : 'Pick what you post about most.') : guess ? 'We read it in your bio.' : SETUP[key].why}</Txt>
          </View>
          {stars > 0 ? <RewardTag stars={stars} /> : null}
        </View>
  );

  return (
    <KeyboardAvoider style={{ backgroundColor: t.color.surfaceCard }}>
      <Stack.Screen options={{ title: SETUP[key].short }} />
      {key === 'price' ? (
        // One page: nothing here scrolls, so the ruler is the only thing that moves.
        <View style={{ flex: 1, paddingHorizontal: t.spacing.screen, paddingTop: t.spacing.sm, paddingBottom: t.spacing.md, gap: 12 }}>
          {heading}
          <PriceDial value={Number(a.price) || 0} onChange={(v) => set({ price: v ? String(v) : '' })} onTyping={setTyping} />
          {typing ? null : (
          <View style={{ flexDirection: 'row', gap: 12 }}>
            {([[true, 'Open to offers', 'You can talk it over'], [false, 'Fixed price', 'It stays as it is']] as const).map(([v, title, hint]) => (
              <Pressable
                key={title}
                onPress={() => set({ negotiable: v })}
                accessibilityRole="radio"
                accessibilityState={{ checked: a.negotiable === v }}
                style={{ flex: 1, minHeight: 66, borderRadius: 22, paddingHorizontal: 14, paddingVertical: 10, gap: 2, justifyContent: 'center', borderWidth: 2.5, borderColor: a.negotiable === v ? t.color.brand : 'transparent', backgroundColor: a.negotiable === v ? t.color.brandSoft : '#F3F3F5' }}
              >
                <Txt variant="bodyStrong" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{title}</Txt>
                <Txt variant="caption" tone="soft">{hint}</Txt>
              </Pressable>
            ))}
          </View>
          )}
          {problem ? <Txt variant="footnote" tone="danger">{problem}</Txt> : null}
        </View>
      ) : (
      <ScreenScroll scroller={scroller} contentContainerStyle={{ flexGrow: 1, paddingTop: t.spacing.md, gap: t.spacing.lg }}>
        {heading}

        {key === 'work' ? (
          <PictureGrid
            key={formats ? 'formats' : 'topics'}
            options={formats ? FORMATS : [...TOPICS, ...a.niche.filter((v) => !NICHES.includes(v)).map((v) => ({ value: v, label: v, art: ART.badge }))]}
            chosen={formats ? a.collab : a.niche}
            onToggle={(v) => set(formats ? { collab: toggle(a.collab, v) } : { niche: toggle(a.niche, v) })}
            onAdd={formats ? undefined : (v) => { const own = ownTopic(v); if (!a.niche.some((x) => x.toLowerCase() === own.toLowerCase())) set({ niche: [...a.niche, own] }); }}
            onAdding={() => setTimeout(() => scroller.current?.scrollToEnd({ animated: true }), 350)}
          />
        ) : key === 'place' ? (
          <PlacePicker guess={guess} city={a.city} state={a.state} onChange={(p) => set(p)} height={height} typing={typing} onTyping={setTyping} onNotThere={() => setNotThere(true)} />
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
      )}
      <StickyFooter>
        {guess ? (
          <View style={{ gap: 8 }}>
            <Button variant="brand" label={`Yes, I am in ${guess.city || guess.state}`} onPress={() => void save({ city: guess.city, state: guess.state })} disabled={busy} loading={busy} />
            <Button variant="secondary" label="No, somewhere else" onPress={() => setNotThere(true)} disabled={busy} />
          </View>
        ) : twoSteps ? (
          <Button variant="brand" label={a.niche.length ? `Continue with ${a.niche.length}` : 'Pick at least one'} disabled={!a.niche.length} onPress={() => { setFormats(true); scroller.current?.scrollTo({ y: 0, animated: false }); }} />
        ) : (
          <View style={{ gap: 4 }}>
            <Button variant="brand" label="Save" onPress={() => void save()} disabled={!ready[key] || busy} loading={busy} />
            {key === 'work' ? <Button variant="ghost" size="md" label="Back to topics" onPress={() => setFormats(false)} disabled={busy} /> : null}
          </View>
        )}
      </StickyFooter>
      {reward ? (
        <RewardPopup
          reward={reward}
          next={next ? `Next: ${SETUP[next.key].short.toLowerCase()}${next.stars ? `, +${next.stars}` : ''}` : null}
          onNext={goOn}
          onHome={() => router.dismissTo('/home')}
        />
      ) : null}
    </KeyboardAvoider>
  );
}
