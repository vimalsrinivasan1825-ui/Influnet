/**
 * A brand shows us it is real (migration 301): one registration paper, or any two other
 * things. Nothing is asked twice, and what they gave at signup already counts.
 * packages/core/src/business-proof.ts holds the rule and the words.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Camera, Check, ChevronRight, FileText, Globe, Hash, ImagePlus, MapPin, Store, type LucideIcon } from 'lucide-react-native';
import {
  BUSINESS_PAPERS, BUSINESS_PRIVACY, BUSINESS_RULE, BUSINESS_WAIT, businessStepText, paperLabel, PROOF_KINDS, PROOF_MAX_BYTES, PROOF_TEXT,
  type BusinessCheck, type BusinessPaper, type ProofKind,
} from '@influnet/core';
import { endpoints } from '@/lib/api';
import { shareOfficePlace } from '@/lib/office-place';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { ART } from '@/lib/topic-art';
import { uploadBusinessProof, type PickedImage } from '@/lib/upload';
import { useFetch } from '@/lib/use-fetch';
import { BUSINESS_CHECK_KEY } from '@/components/business-check-card';
import { Button, ErrorState, Field, KeyboardAvoider, OptionRow, ScreenScroll, Sheet, SkeletonCard, StickyFooter, Txt, type SheetRef } from '@/components/ui';

const ICON: Record<ProofKind, LucideIcon> = { paper: FileText, gst: Hash, online: Globe, place: MapPin, photo: Store };
const DONE_ART = { verified: ART.badge, sent: ART.calendar, fix: ART.search, rejected: ART.search, open: ART.briefcase };

/** What they gave, in a few words, or what the thing is. */
function saved(kind: ProofKind, c: BusinessCheck): string | null {
  const d = c.details;
  if (!c.done[kind]) return null;
  switch (kind) {
    case 'paper': return `${paperLabel(c.paper?.type)} added`;
    case 'gst': return d.gst_number ?? null;
    case 'online': return [d.instagram_handle && `@${d.instagram_handle.replace(/^@/, '')}`, d.website?.replace(/^https?:\/\/(www\.)?|\/$/g, '')].filter(Boolean).join(', ') || d.facebook_handle || d.linkedin_handle || null;
    case 'place': return 'Location added';
    case 'photo': return 'Photo added';
  }
}

export default function BusinessVerificationScreen() {
  const t = useTheme();
  const router = useRouter();
  const { onboarding } = useLocalSearchParams<{ onboarding?: string }>();
  const loadProfile = useSession((s) => s.loadProfile);
  const { data, error: failed, refresh } = useFetch(() => endpoints.getBusinessCheck<{ check: BusinessCheck }>(), { cacheKey: BUSINESS_CHECK_KEY });
  const [newer, setNewer] = useState<BusinessCheck | null>(null);
  // The answer to what was just saved is the newest there is, until the next look.
  useEffect(() => setNewer(null), [data]);
  const check = newer ?? data?.check ?? null;

  const sheet = useRef<SheetRef>(null);
  const [kind, setKind] = useState<ProofKind | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [gst, setGst] = useState('');
  const [instagram, setInstagram] = useState('');
  const [website, setWebsite] = useState('');
  const [link, setLink] = useState('');
  const [paper, setPaper] = useState<BusinessPaper | null>(null);

  const verified = check?.step === 'verified';
  useEffect(() => { if (verified) void loadProfile().catch(() => {}); }, [verified, loadProfile]);
  useFocusEffect(useCallback(() => () => setProblem(null), []));

  const leave = () => (onboarding === '1' || !router.canGoBack() ? router.replace('/') : router.back());

  async function run(what: string, job: () => Promise<string | null>, close = true) {
    if (busy) return;
    setBusy(what);
    setProblem(null);
    let wrong: string | null;
    try { wrong = await job(); } catch (e) { wrong = e instanceof Error ? e.message : 'Something went wrong. Please try again.'; }
    setBusy(null);
    setProblem(wrong);
    if (!wrong && close) sheet.current?.close();
  }
  async function save(body: { action: string; [k: string]: unknown }): Promise<string | null> {
    const res = await endpoints.businessCheck<{ check: BusinessCheck }>(body);
    if (!res.ok || !res.data) return res.error ?? 'Could not save this. Please try again.';
    setNewer(res.data.check);
    return null;
  }

  function open(k: ProofKind) {
    if (!check) return;
    setProblem(null);
    setKind(k);
    setGst(check.details.gst_number ?? '');
    setInstagram(check.details.instagram_handle ?? '');
    setWebsite(check.details.website ?? '');
    setLink(check.place?.map_location ?? '');
    setPaper(check.paper?.type ?? null);
    sheet.current?.expand();
  }

  async function pick(from: 'camera' | 'photos' | 'files'): Promise<PickedImage | string | null> {
    if (from === 'files') {
      const res = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'], copyToCacheDirectory: true });
      const a = res.canceled ? null : res.assets[0];
      if (!a) return null;
      if (a.size && a.size > PROOF_MAX_BYTES) return 'That file is over 10 MB. Send a photo of it instead.';
      return { uri: a.uri, fileName: a.name, mimeType: a.mimeType ?? (/\.pdf$/i.test(a.name) ? 'application/pdf' : 'image/jpeg') };
    }
    const camera = from === 'camera';
    const perm = await (camera ? ImagePicker.requestCameraPermissionsAsync() : ImagePicker.requestMediaLibraryPermissionsAsync());
    if (!perm.granted) return `Allow ${camera ? 'the camera' : 'photo access'} in your phone settings first.`;
    const options: ImagePicker.ImagePickerOptions = {
      mediaTypes: ['images'], quality: 0.8,
      // An iPhone may keep pictures as HEIC, which the storage does not take.
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    };
    const res = await (camera ? ImagePicker.launchCameraAsync(options) : ImagePicker.launchImageLibraryAsync(options));
    const a = res.canceled ? null : res.assets[0];
    if (!a) return null;
    if (a.fileSize && a.fileSize > PROOF_MAX_BYTES) return 'That photo is over 10 MB. Please choose a smaller one.';
    return { uri: a.uri, fileName: a.fileName, mimeType: a.mimeType };
  }

  const sendFile = (from: 'camera' | 'photos' | 'files') => {
    if (kind === 'paper' && !paper) return setProblem('Choose which paper it is first.');
    void run(from, async () => {
      const file = await pick(from);
      if (!file || typeof file === 'string') return file;
      const path = await uploadBusinessProof(file);
      return save({ action: 'file', kind, path, ...(kind === 'paper' ? { paper_type: paper } : {}) });
    }, false);
  };
  /** The place may have been saved by the page in the browser, so we look whether it is there. */
  async function sharePlace(): Promise<string | null> {
    const had = check?.place?.added_at;
    const wrong = await shareOfficePlace();
    if (wrong) return wrong;
    // The internet can need a moment after coming back to the app.
    for (let look = 0; look < 3; look++) {
      if (look) await new Promise((r) => setTimeout(r, 1200));
      const res = await endpoints.getBusinessCheck<{ check: BusinessCheck }>();
      if (!res.data) continue;
      setNewer(res.data.check);
      if (res.data.check.place && res.data.check.place.added_at !== had) return null;
    }
    return 'We did not get your location yet. Press the button again and, on the page that opens, press Share this location and allow it. Or paste a maps link.';
  }
  // Closes only when the file is really there, not when the picker was cancelled.
  const files = `${check?.paper?.added_at}${check?.photo?.added_at}`;
  const before = useRef(files);
  useEffect(() => {
    if (newer && before.current !== files) sheet.current?.close();
    before.current = files;
  }, [files, newer]);

  const title = <Stack.Screen options={{ title: 'Verify your business' }} />;
  if (failed && !check) return <ScreenScroll>{title}<ErrorState message={failed} onRetry={refresh} /></ScreenScroll>;
  if (!check) return <ScreenScroll>{title}<SkeletonCard /><SkeletonCard /></ScreenScroll>;

  const words = businessStepText(check);
  const fresh = check.step === 'open' && !check.enough;
  const locked = check.step === 'sent' || verified;
  const again = (k: ProofKind) => check.step === 'fix' && check.fix_kinds.includes(k);

  const row = (k: ProofKind) => {
    const Icon = ICON[k];
    const has = saved(k, check);
    const redo = again(k);
    return (
      <Pressable
        key={k}
        onPress={() => open(k)}
        disabled={locked}
        accessibilityRole="button"
        accessibilityLabel={`${PROOF_TEXT[k].label}. ${has ?? PROOF_TEXT[k].hint}`}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 22, backgroundColor: pressed ? t.color.surfaceMuted : t.color.surface, borderWidth: 1.5, borderColor: redo ? t.color.warn : 'transparent' })}
      >
        <View style={{ width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: has && !redo ? t.color.okSoft : t.color.surfaceCard }}>
          {has && !redo ? <Check size={21} strokeWidth={2.8} color={t.color.ok} /> : <Icon size={21} color={redo ? t.color.warn : t.color.content} />}
        </View>
        <View style={{ flex: 1, gap: 1 }}>
          <Txt variant="bodyStrong">{PROOF_TEXT[k].label}</Txt>
          <Txt variant="footnote" tone="soft" numberOfLines={2}>{redo ? 'Please send this again' : has ?? PROOF_TEXT[k].hint}</Txt>
        </View>
        {locked ? null : <ChevronRight size={19} color={t.color.contentMuted} />}
      </Pressable>
    );
  };
  const heading = (s: string) => <Txt variant="footnote" tone="muted" accessibilityRole="header" style={{ fontWeight: '700' }}>{s}</Txt>;
  const given = PROOF_KINDS.filter((k) => check.done[k]);

  const fileButtons = (pdf: boolean) => (
    <View style={{ gap: 10 }}>
      <Button label="Take a photo" variant="brand" icon={<Camera size={19} color={t.color.white} />} loading={busy === 'camera'} disabled={!!busy} onPress={() => sendFile('camera')} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label="Photos" variant="secondary" style={{ flex: 1 }} icon={<ImagePlus size={19} color={t.color.content} />} loading={busy === 'photos'} disabled={!!busy} onPress={() => sendFile('photos')} />
        {pdf ? <Button label="PDF" variant="secondary" style={{ flex: 1 }} icon={<FileText size={19} color={t.color.content} />} loading={busy === 'files'} disabled={!!busy} onPress={() => sendFile('files')} /> : null}
      </View>
    </View>
  );
  const oops = problem ? <Txt variant="footnote" tone="danger" accessibilityLiveRegion="polite">{problem}</Txt> : null;
  const saveButton = (body: () => { action: string; [k: string]: unknown }, off: boolean) => (
    <>{oops}<Button label="Save" variant="brand" loading={busy === 'save'} disabled={off || !!busy} onPress={() => void run('save', () => save(body()))} /></>
  );

  const form: Record<ProofKind, { body: ReactNode; footer?: ReactNode }> = {
    paper: {
      body: (
        <>
          <Txt variant="callout" tone="soft">Which paper do you have? A clear phone photo is enough.</Txt>
          <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
            {BUSINESS_PAPERS.map((p) => <OptionRow key={p.key} title={p.label} hint={p.hint} selected={paper === p.key} onPress={() => { setPaper(p.key); setProblem(null); }} />)}
          </View>
        </>
      ),
      footer: paper ? <>{oops}{fileButtons(true)}</> : undefined,
    },
    gst: {
      body: (
        <>
          <Field label="GST number" value={gst} onChangeText={(v) => setGst(v.toUpperCase().replace(/\s/g, '').slice(0, 15))} placeholder="22AAAAA0000A1Z5" autoCapitalize="characters" autoCorrect={false} hint="15 letters and numbers. It is on any GST bill you give." />
          {saveButton(() => ({ action: 'details', gst_number: gst }), gst.length > 0 && gst.length !== 15)}
        </>
      ),
    },
    online: {
      body: (
        <>
          <Txt variant="callout" tone="soft">One of these is enough.</Txt>
          <Field label="Instagram" value={instagram} onChangeText={setInstagram} placeholder="@yourbusiness or a link" autoCapitalize="none" autoCorrect={false} />
          <Field label="Website" value={website} onChangeText={setWebsite} placeholder="yourcompany.com" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
          {saveButton(() => ({ action: 'details', instagram_handle: instagram, website }), false)}
        </>
      ),
    },
    place: {
      body: (
        <>
          <Txt variant="callout" tone="soft">Do this while you are at your office or shop. We save one pin, once. We never follow you.</Txt>
          <Button label="Use where I am now" variant="brand" icon={<MapPin size={19} color={t.color.white} />} loading={busy === 'place'} disabled={!!busy} onPress={() => void run('place', sharePlace)} />
          <Field label="Or paste a maps link" value={link} onChangeText={setLink} placeholder="From Google Maps, press Share" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
          {link.trim() ? saveButton(() => ({ action: 'place', map_location: link.trim() }), false) : oops}
        </>
      ),
    },
    photo: {
      body: (
        <>
          <Txt variant="callout" tone="soft">Take it in daylight, with the name of your business easy to read. An office door or a counter is fine too.</Txt>
          {oops}
          {fileButtons(false)}
        </>
      ),
    },
  };

  return (
    <>
    <KeyboardAvoider style={{ backgroundColor: t.color.surfaceCard }}>
      {title}
      <ScreenScroll onRefresh={refresh} refreshing={false} contentContainerStyle={{ flexGrow: 1, paddingTop: t.spacing.sm, gap: t.spacing.lg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1, gap: 4 }}>
            <Txt variant="title1" accessibilityRole="header">{fresh ? 'Show us your business is real' : words.title}</Txt>
            <Txt variant="callout" tone="soft">{fresh ? `${BUSINESS_RULE} ${BUSINESS_WAIT}` : words.body}</Txt>
          </View>
          <Image source={DONE_ART[check.step]} contentFit="contain" accessible={false} style={{ width: 84, height: 84 }} />
        </View>

        {locked ? (
          given.length || check.email ? (
            <View style={{ gap: 10 }}>{heading('What we have from you')}{given.map(row)}</View>
          ) : null
        ) : (
          <>
            <View style={{ gap: 10 }}>{heading('This one alone is enough')}{row('paper')}</View>
            <View style={{ gap: 10 }}>
              {heading('Or any two of these')}
              {(['gst', 'online', 'place', 'photo'] as const).map(row)}
              {check.email ? <Txt variant="footnote" tone="soft">Your company email is confirmed, so it counts as one.</Txt> : null}
            </View>
          </>
        )}
        {verified ? null : <Txt variant="footnote" tone="muted">{BUSINESS_PRIVACY}</Txt>}
      </ScreenScroll>

      <StickyFooter>
        {kind === null ? oops : null}
        {verified ? (
          <Button label={words.button} variant="brand" onPress={() => router.replace('/campaigns/new')} />
        ) : check.step === 'sent' ? (
          <>
            <Button label="Find creators" variant="brand" onPress={() => router.replace('/search')} />
            <Button label="Change something" variant="ghost" size="md" loading={busy === 'take_back'} onPress={() => void run('take_back', () => save({ action: 'take_back' }))} />
          </>
        ) : (
          <>
            <Button
              label={check.enough ? 'Send for checking' : check.more === 1 ? '1 more needed' : 'Add a paper or 2 details'}
              variant="brand" disabled={!check.enough} loading={busy === 'send'}
              onPress={() => void run('send', () => save({ action: 'send' }))}
            />
            {onboarding === '1' ? <Button label="Do this later" variant="ghost" size="md" onPress={leave} /> : null}
          </>
        )}
      </StickyFooter>
    </KeyboardAvoider>
    <Sheet ref={sheet} title={kind ? PROOF_TEXT[kind].label : undefined} maxHeight={0.9} footer={kind ? form[kind].footer : undefined} onClose={() => { setKind(null); setProblem(null); }}>
      {kind ? form[kind].body : null}
    </Sheet>
    </>
  );
}
