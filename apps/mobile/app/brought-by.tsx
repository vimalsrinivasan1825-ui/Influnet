/**
 * "Which creator brought you here?" (owner, 2027-01-02). Businesses came for one creator
 * and lost them in the app. When a link or the install already told us, this shows that
 * creator; otherwise it asks. Either way it ends on a request.
 */
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, useWindowDimensions, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { ClipboardPaste } from 'lucide-react-native';
import { BRAND_SOURCES, SOURCE_TEXT, type BrandSource } from '@influnet/core';
import { endpoints } from '@/lib/api';
import { guideShown, loadBrandSource } from '@/lib/brought-by';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { ART } from '@/lib/topic-art';
import { DetailScreen } from '@/components/detail-screen';
import { InviteCard } from '@/components/invite-creator';
import { Avatar, Button, Chip, ChipWrap, Field, KeyboardAvoider, StickyFooter, Txt } from '@/components/ui';

export default function BroughtBy() {
  const t = useTheme();
  const router = useRouter();
  const { onboarding, ask } = useLocalSearchParams<{ onboarding?: string; ask?: string }>();
  const { height } = useWindowDimensions();
  const [loading, setLoading] = useState(true);
  const [creator, setCreator] = useState<BrandSource['creator']>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [invite, setInvite] = useState<string | null>(null);
  const touched = useRef(false);

  // However it was opened, the guide does not open itself again right after.
  const userId = useSession((s) => s.profile?.id);
  useEffect(() => { if (userId) void guideShown(userId); }, [userId]);

  useEffect(() => {
    let live = true;
    // The question is there within a second, whatever the connection. A creator we know
    // takes its place when the answer comes, unless they have started typing.
    const soon = setTimeout(() => setLoading(false), 900);
    void loadBrandSource().then((r) => {
      if (live && r.ok && r.data?.creator && !r.data.sent && ask !== '1' && !touched.current) setCreator(r.data.creator);
    }).catch(() => {}).finally(() => { if (live) setLoading(false); });
    return () => { live = false; clearTimeout(soon); };
  }, [ask]);

  const leave = () => (onboarding === '1' || !router.canGoBack() ? router.replace('/home') : router.back());

  function edit(v: string) {
    touched.current = true;
    setTyped(v);
    setProblem(null);
    setInvite(null);
  }

  async function find(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    setBusy(true);
    setProblem(null);
    setInvite(null);
    const r = await endpoints.saveBrandSource<BrandSource>({ source: 'creator', via: 'asked', creator: q.slice(0, 100) });
    setBusy(false);
    if (!r.ok || !r.data) setProblem(r.error ?? 'That did not go through. Please try again.');
    else if (r.data.creator) setCreator(r.data.creator);
    else if (r.data.invite) setInvite(r.data.invite.handle);
    else setProblem(r.data.not_ready ? SOURCE_TEXT.notReady : SOURCE_TEXT.missing);
  }

  async function paste() {
    const text = (await Clipboard.getStringAsync().catch(() => '')).trim();
    if (!text) return;
    edit(text);
    void find(text);
  }

  /** Home goes underneath, so Back from the request does not return to the signup. */
  function open(to: 'request' | 'page') {
    if (!creator) return;
    if (onboarding === '1') router.replace('/home');
    if (to === 'request') router.push({ pathname: '/requests/new', params: { to: creator.user_id, name: creator.name } });
    else router.push({ pathname: '/creator/[username]', params: { username: creator.username, name: creator.name } });
  }

  async function another(source: string) {
    // Only for our own count, so a failure stops nobody.
    void endpoints.saveBrandSource({ source, via: 'asked' }).catch(() => {});
    if (onboarding === '1') router.replace('/home');
    if (onboarding === '1') router.push('/how-it-works');
    else router.replace('/how-it-works');
  }

  const title = creator ? SOURCE_TEXT.known(creator.name) : SOURCE_TEXT.ask;
  // On a very short phone the box comes first; the back button says the same.
  const later = height < 620 ? null : <Button variant="ghost" size="md" label="Not now" onPress={leave} />;

  return (
    <KeyboardAvoider>
      <DetailScreen
        art={creator ? undefined : ART.search}
        hero={creator ? <Avatar uri={creator.avatar_url} name={creator.name} seed={creator.user_id} size={132} /> : undefined}
        title={title}
        footer={loading ? undefined : (
          <StickyFooter>
            {creator
              ? <Button variant="brand" label={SOURCE_TEXT.send} onPress={() => open('request')} />
              : invite ? null : <Button variant="brand" label="Find this creator" loading={busy} disabled={!typed.trim() || busy} onPress={() => void find(typed)} />}
            {later}
          </StickyFooter>
        )}
      >
        {loading ? <ActivityIndicator color={t.color.brand} /> : (
          <View style={{ gap: t.spacing.xl }}>
            <View style={{ gap: 6 }}>
              <Txt variant="title1" center accessibilityRole="header">{title}</Txt>
              <Txt variant="body" tone="soft" center>{creator ? SOURCE_TEXT.knownNote : SOURCE_TEXT.askNote}</Txt>
            </View>
            {creator ? (
              <View style={{ gap: 10 }}>
                <Button variant="secondary" label={SOURCE_TEXT.page} onPress={() => open('page')} />
                <Button variant="ghost" size="md" label={SOURCE_TEXT.someoneElse} onPress={() => { edit(''); setCreator(null); }} />
              </View>
            ) : (
              <>
                <Field
                  value={typed}
                  onChangeText={edit}
                  placeholder="Their link or @name"
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={100}
                  returnKeyType="search"
                  onSubmitEditing={() => void find(typed)}
                  error={problem}
                  right={
                    <Pressable onPress={() => void paste()} hitSlop={10} accessibilityRole="button" accessibilityLabel="Paste their link">
                      <ClipboardPaste size={19} color={t.color.brand} />
                    </Pressable>
                  }
                />
                {invite ? <InviteCard key={invite} handle={invite} /> : null}
                <View style={{ gap: t.spacing.sm }}>
                  <Txt variant="footnote" tone="muted" style={{ fontWeight: '700' }}>{SOURCE_TEXT.other}</Txt>
                  <ChipWrap>
                    {BRAND_SOURCES.filter((s) => s.key !== 'creator').map((s) => <Chip key={s.key} label={s.label} selected={false} onPress={() => void another(s.key)} />)}
                  </ChipWrap>
                </View>
              </>
            )}
          </View>
        )}
      </DetailScreen>
    </KeyboardAvoider>
  );
}
