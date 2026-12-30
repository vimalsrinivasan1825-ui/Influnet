/**
 * A creator's social accounts: every network, with its audience count.
 *
 * Adding an account is two steps: name it, then prove it is yours. Until the
 * second is done only its owner sees it, marked as hidden. The full list is its own
 * screen (app/social-accounts.tsx); the Profile tab shows the short one.
 */
import { useRef, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { BadgeCheck, ChevronRight, Plus } from 'lucide-react-native';
import {
  SOCIAL_NETWORKS,
  WHY_VERIFY,
  linkedAudience,
  normalizeSocialHandle,
  shortCount,
  socialNetwork,
  waiting,
  type CreatorSocial,
  type SocialNetwork,
} from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { endpoints } from '@/lib/api';
import { SOCIAL_ART } from '@/lib/home-art';
import { refreshLevelUp } from '@/lib/level-up';
import { useSession } from '@/lib/session';
import { invalidateFetchCache, useFetch } from '@/lib/use-fetch';
import { VerifyAccountSteps } from '@/components/verify-account-steps';
import { NetworkIcon } from '@/components/social-icons';
import { Button, ErrorState, Field, PressableScale, Sheet, SkeletonCard, Txt, type SheetRef } from '@/components/ui';

interface Socials {
  socials: CreatorSocial[];
  total: number;
  counted?: boolean;
  /** When each count can be read again. */
  next_count_at?: Partial<Record<string, string>>;
}

/**
 * One hook for the list, so the sheet can live outside the scroller. Mount it
 * only for creators: useFetch asks once per mount, so a "not yet" switch in here
 * leaves the list loading forever (it did, on Edit profile).
 */
export function useSocialAccounts() {
  const sheet = useRef<SheetRef>(null);
  const [network, setNetwork] = useState<SocialNetwork | null>(null);
  const fetched = useFetch<Socials>(() => endpoints.listSocials<Socials>(), { cacheKey: 'socials' });
  return {
    sheet,
    network,
    list: fetched.data,
    error: fetched.error,
    refresh: fetched.refresh,
    open: (key: SocialNetwork) => {
      setNetwork(key);
      sheet.current?.expand();
    },
    saved: (next: Socials) => {
      fetched.setData(next);
      invalidateFetchCache('profile-public');
      invalidateFetchCache('profile-full');
      // The Verification screen reads the Instagram name from the session.
      void useSession.getState().loadProfile();
    },
  };
}
type State = ReturnType<typeof useSocialAccounts>;

/**
 * One network: its big logo, the name, and the one thing to do next. In colour once
 * added and grey until then. `account` is null for one that is not added.
 */
export function NetworkCard({ network, account, onPress }: {
  network: SocialNetwork;
  account: Pick<CreatorSocial, 'handle' | 'followers' | 'source' | 'verified'> | null;
  onPress: () => void;
}) {
  const t = useTheme();
  const net = socialNetwork(network);
  const art = SOCIAL_ART[network];
  if (!net) return null;
  const soon = !!net.soon && !account;
  const proven = !!account && account.verified !== false;
  const says = soon ? 'Coming soon' : !account ? 'Not added' : !proven ? 'Not verified' : account.followers != null
    ? `${shortCount(account.followers)} ${net.unit}` : 'No count yet';
  const action = soon ? null : !account ? 'Add' : !proven && !net.soon ? 'Verify' : null;
  return (
    <PressableScale
      onPress={onPress}
      disabled={soon}
      accessibilityRole="button"
      accessibilityLabel={[net.label, account?.handle, proven ? 'Verified' : null, says, action].filter(Boolean).join(', ')}
    >
      <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 100, paddingVertical: 14, paddingLeft: 14, paddingRight: 16, borderRadius: 26, backgroundColor: t.color.surfaceCard }, soon ? null : t.shadows.card]}>
        {art ? <Image source={account ? art.on : art.off} contentFit="contain" accessible={false} style={{ width: 68, height: 68 }} /> : <NetworkIcon network={network} size={56} />}
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Txt numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ flexShrink: 1, fontSize: 20, lineHeight: 26, fontWeight: '700', letterSpacing: -0.3, color: soon ? t.color.contentSoft : t.color.content }}>{net.label}</Txt>
            {proven ? <BadgeCheck size={20} color={t.color.white} fill={t.color.verified} /> : null}
          </View>
          {account ? <Txt numberOfLines={1} tone="soft" style={{ fontSize: 16, lineHeight: 21 }}>{account.handle}</Txt> : null}
          <Txt numberOfLines={1} tone={proven ? undefined : 'muted'} style={{ fontSize: 16, lineHeight: 21, fontWeight: proven ? '700' : '500' }}>{says}</Txt>
          {proven && account?.source === 'self' && account.followers != null ? <Txt variant="footnote" tone="muted">Added by you</Txt> : null}
        </View>
        {action ? (
          <View style={{ height: 40, paddingHorizontal: 18, borderRadius: 20, justifyContent: 'center', backgroundColor: action === 'Verify' ? t.color.brand : t.color.content }}>
            <Txt style={{ fontSize: 15.5, lineHeight: 20, fontWeight: '700', color: t.color.white }}>{action}</Txt>
          </View>
        ) : soon ? null : <ChevronRight size={22} color={t.color.contentMuted} />}
      </View>
    </PressableScale>
  );
}

export function SocialAccountsList({ state }: { state: State }) {
  const t = useTheme();
  const { list } = state;
  if (!list) return state.error ? <ErrorState message={state.error} onRetry={state.refresh} /> : <SkeletonCard />;

  const everyone = linkedAudience(list.socials);
  const hidden = list.socials.filter((s) => s.verified === false && !socialNetwork(s.platform)?.soon).length;
  const byKey = new Map(list.socials.map((s) => [s.platform, s]));
  // Linked accounts first, in the server's biggest-first order, then the rest.
  const order = [...list.socials.map((s) => s.platform), ...SOCIAL_NETWORKS.map((n) => n.key).filter((k) => !byKey.has(k))];

  return (
    <View style={{ gap: t.spacing.md }}>
      {everyone ? (
        <Txt variant="callout" tone="soft" style={{ paddingHorizontal: 4 }}>
          {shortCount(everyone)} people follow you across your accounts.
        </Txt>
      ) : null}
      {hidden > 0 ? (
        <View style={{ backgroundColor: t.color.warnSoft, borderRadius: 22, padding: t.spacing.lg, gap: 2 }}>
          <Txt variant="bodyStrong">
            {hidden === 1 ? '1 account is hidden from brands' : `${hidden} accounts are hidden from brands`}
          </Txt>
          <Txt variant="callout" tone="soft">Tap it to verify. {WHY_VERIFY.short}</Txt>
        </View>
      ) : null}
      {order.map((key) => <NetworkCard key={key} network={key} account={byKey.get(key) ?? null} onPress={() => state.open(key)} />)}
    </View>
  );
}

/** Always on the Profile tab, linked or not. Anything else shows once added. */
const HEADLINE: SocialNetwork[] = ['instagram', 'youtube', 'facebook'];

/**
 * The short list on the creator's own Profile. `known` is what the profile
 * payload already carries, so the rows are right before (and without) our fetch.
 */
export function ProfileSocials({
  known,
  onManage,
}: {
  known: Partial<Record<SocialNetwork, { handle: string | null; count: string | null }>>;
  onManage: () => void;
}) {
  const t = useTheme();
  const { data } = useFetch<Socials>(() => endpoints.listSocials<Socials>(), { cacheKey: 'socials' });
  const linked = data?.socials ?? [];
  const keys = [...HEADLINE, ...linked.map((s) => s.platform).filter((k) => !HEADLINE.includes(k))];

  return (
    <View style={[{ backgroundColor: t.color.surfaceCard, borderRadius: 28, paddingVertical: 6 }, t.shadows.card]}>
      {keys.map((key) => {
        const net = socialNetwork(key);
        if (!net) return null;
        const row = linked.find((s) => s.platform === key);
        const handle = data ? row?.handle ?? null : known[key]?.handle ?? null;
        const count = row?.followers != null ? shortCount(row.followers) : handle ? known[key]?.count ?? null : null;
        return (
          <Pressable
            key={key}
            onPress={onManage}
            accessibilityRole="button"
            accessibilityLabel={handle ? `${net.label}, ${handle}` : `Link ${net.label}`}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 14,
              paddingVertical: 13,
              paddingHorizontal: 16,
              borderBottomWidth: 1,
              borderBottomColor: t.color.hairline,
              opacity: pressed ? 0.7 : 1,
            })}
          >
            {SOCIAL_ART[key] ? (
              <Image source={SOCIAL_ART[key][handle ? 'on' : 'off']} contentFit="contain" accessible={false} style={{ width: 54, height: 54 }} />
            ) : (
              <View style={{ width: 54, alignItems: 'center' }}><NetworkIcon network={key} size={42} /></View>
            )}
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Txt style={{ fontSize: 17, lineHeight: 22, fontWeight: '700' }} numberOfLines={1}>
                {handle ? (key === 'instagram' || key === 'youtube' ? `@${handle.replace(/^@/, '')}` : handle) : net.label}
              </Txt>
              <Txt tone="muted" numberOfLines={1} style={{ fontSize: 14.5, lineHeight: 19 }}>
                {row?.verified === false
                  ? 'Hidden from brands until verified'
                  : handle
                  ? count
                    ? `${count} ${net.unit}${row?.source === 'self' ? ', added by you' : ''}`
                    : 'Linked, no count yet'
                  : 'Not linked yet'}
              </Txt>
            </View>
            {!handle ? (
              <View style={{ height: 36, paddingHorizontal: 16, borderRadius: 999, borderWidth: 1.5, borderColor: t.color.hairline, justifyContent: 'center' }}>
                <Txt style={{ fontSize: 14, lineHeight: 18, fontWeight: '700' }}>Link</Txt>
              </View>
            ) : row?.verified === false ? net.soon ? null : (
              <View style={{ height: 36, paddingHorizontal: 16, borderRadius: 999, backgroundColor: t.color.brand, justifyContent: 'center' }}>
                <Txt style={{ fontSize: 14, lineHeight: 18, fontWeight: '700', color: t.color.white }}>Verify</Txt>
              </View>
            ) : row?.verified ? (
              <View style={{ height: 26, paddingHorizontal: 10, borderRadius: 999, backgroundColor: t.color.verifiedSoft, justifyContent: 'center' }}>
                <Txt style={{ fontSize: 12, lineHeight: 15, fontWeight: '700', color: t.color.verified }}>Verified</Txt>
              </View>
            ) : null}
          </Pressable>
        );
      })}
      <Pressable
        onPress={onManage}
        accessibilityRole="button"
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          height: 52,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <Plus size={18} color={t.color.brand} />
        <Txt style={{ fontSize: 15, lineHeight: 20, fontWeight: '700', color: t.color.brand }}>Add more socials</Txt>
      </Pressable>
    </View>
  );
}

/** Mount as a sibling of the ScreenScroll, like every other sheet. */
export function SocialAccountSheet({ state }: { state: State }) {
  const net = state.network ? socialNetwork(state.network) : undefined;
  return (
    <Sheet ref={state.sheet} title={net?.label ?? 'Social account'}>
      {net ? <Editor key={net.key} state={state} network={net.key} /> : null}
    </Sheet>
  );
}

function Editor({ state, network }: { state: State; network: SocialNetwork }) {
  const t = useTheme();
  const net = socialNetwork(network)!;
  const current = state.list?.socials.find((s) => s.platform === network);
  const [handle, setHandle] = useState(current?.handle ?? '');
  const [step, setStep] = useState<'edit' | 'verify'>(current?.verified === false && !net.soon ? 'verify' : 'edit');
  const [busy, setBusy] = useState<'save' | 'count' | 'remove' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const wait = waiting(state.list?.next_count_at?.[network]);

  async function count(): Promise<void> {
    setBusy('count');
    const res = await endpoints.countSocial<Socials>(network);
    setBusy(null);
    if (res.ok && res.data) {
      state.saved(res.data);
      if (res.data.counted) return state.sheet.current?.close();
      return setError(`We couldn't read ${net.label} just now. Please try again later.`);
    }
    setError(res.error);
  }

  async function save() {
    setError(null);
    const clean = normalizeSocialHandle(network, handle);
    if (!clean) return setError(`Enter your ${net.label} name or link`);
    setBusy('save');
    const res = await endpoints.saveSocial<Socials>({ platform: network, handle: clean });
    setBusy(null);
    if (!res.ok || !res.data) return setError(res.error);
    state.saved(res.data);
    const saved = res.data.socials.find((s) => s.platform === network);
    if (saved?.verified === false) setStep('verify');
    else state.sheet.current?.close();
  }

  function proven() {
    // Instagram proof also feeds the Verified badge, so let that check run.
    if (network === 'instagram') void endpoints.startVerification({}).catch(() => {});
    invalidateFetchCache('profile-public');
    void refreshLevelUp();
    state.refresh();
    state.sheet.current?.close();
    Alert.alert(`${net.label} is verified`, 'Brands can see it on your profile now.');
  }

  async function remove() {
    setBusy('remove');
    const res = await endpoints.removeSocial<Socials>(network);
    setBusy(null);
    if (!res.ok || !res.data) return setError(res.error);
    state.saved(res.data);
    state.sheet.current?.close();
  }

  if (step === 'verify' && current) {
    return (
      <View style={{ gap: t.spacing.sm }}>
        <VerifyAccountSteps
          platform={network}
          handle={current.handle}
          onVerified={proven}
          onLater={() => state.sheet.current?.close()}
        />
        <Button label={`Change or remove ${current.handle}`} variant="ghost" size="md" onPress={() => setStep('edit')} />
      </View>
    );
  }

  return (
    <View style={{ gap: t.spacing.md }}>
      {net.soon ? (
        <Txt variant="body" tone="soft">{net.label} is coming soon. {current?.verified ? 'Yours stays on your profile as it is.' : 'You can keep this one here until then.'}</Txt>
      ) : (<>
      <Field label="Name or link" value={handle} onChangeText={setHandle} placeholder={net.placeholder} autoCapitalize="none" autoCorrect={false} />
      <Txt variant="footnote" tone="muted">
        Next you add your Influnet link to this account to show it&apos;s yours. {WHY_VERIFY.points[0]}
      </Txt>
      <Button
        label={busy === 'count' ? `Reading ${net.label}…` : 'Continue'}
        onPress={save}
        loading={busy === 'save' || busy === 'count'}
        disabled={!!busy}
      />
      </>)}
      {error ? <Txt variant="footnote" tone="danger">{error}</Txt> : null}
      {!net.soon && current && current.verified !== false ? (
        <Button label={wait ? `Refresh again ${wait}` : 'Refresh count'} variant="secondary" onPress={() => { setError(null); void count(); }} disabled={!!busy || !!wait} />
      ) : null}
      {current ? (
        <Button
          label="Remove account"
          variant="ghost"
          loading={busy === 'remove'}
          disabled={!!busy}
          onPress={() =>
            Alert.alert(`Remove ${net.label}?`, 'It leaves your public profile too.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Remove', style: 'destructive', onPress: () => void remove() },
            ])
          }
        />
      ) : null}
    </View>
  );
}
