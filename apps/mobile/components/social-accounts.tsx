/**
 * A creator's social accounts: every network, with its audience count.
 *
 * Adding an account is two steps: name it, then prove it is yours. Until the
 * second is done only its owner sees it, marked as hidden. The full list is its own
 * screen (app/social-accounts.tsx); the Profile tab shows the short one.
 */
import { useRef, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { Plus } from 'lucide-react-native';
import {
  SOCIAL_NETWORKS,
  WHY_VERIFY,
  linkedAudience,
  normalizeSocialHandle,
  shortCount,
  socialNetwork,
  type CreatorSocial,
  type SocialNetwork,
} from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { endpoints } from '@/lib/api';
import { refreshLevelUp } from '@/lib/level-up';
import { useSession } from '@/lib/session';
import { invalidateFetchCache, useFetch } from '@/lib/use-fetch';
import { VerifyAccountSteps } from '@/components/verify-account-steps';
import { NetworkIcon } from '@/components/social-icons';
import { Button, ErrorState, Field, ListGroup, ListRow, Sheet, SkeletonCard, Txt, type SheetRef } from '@/components/ui';

interface Socials {
  socials: CreatorSocial[];
  total: number;
  counted?: boolean;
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

export function SocialAccountsList({ state }: { state: State }) {
  const t = useTheme();
  const { list } = state;
  if (!list) return state.error ? <ErrorState message={state.error} onRetry={state.refresh} /> : <SkeletonCard />;

  const everyone = linkedAudience(list.socials);
  const hidden = list.socials.filter((s) => s.verified === false).length;
  const byKey = new Map(list.socials.map((s) => [s.platform, s]));
  // Linked accounts first, in the server's biggest-first order, then the rest.
  const order = [...list.socials.map((s) => s.platform), ...SOCIAL_NETWORKS.map((n) => n.key).filter((k) => !byKey.has(k))];

  return (
    <View style={{ gap: t.spacing.sm }}>
      {everyone ? (
        <Txt variant="footnote" tone="soft" style={{ paddingHorizontal: 4 }}>
          {shortCount(everyone)} people follow you across your accounts.
        </Txt>
      ) : null}
      {hidden > 0 ? (
        <View style={{ backgroundColor: t.color.warnSoft, borderRadius: t.radii.lg, padding: t.spacing.md, gap: 2 }}>
          <Txt variant="bodyStrong">
            {hidden === 1 ? '1 account is hidden from brands' : `${hidden} accounts are hidden from brands`}
          </Txt>
          <Txt variant="footnote" tone="soft">Tap it to verify. {WHY_VERIFY.short}</Txt>
        </View>
      ) : null}
      <ListGroup>
        {order.map((key) => {
          const net = socialNetwork(key);
          if (!net) return null;
          const s = byKey.get(key);
          const count =
            s?.followers != null ? `${shortCount(s.followers)} ${net.unit}${s.source === 'self' ? ', added by you' : ''}` : 'No count yet';
          return (
            <ListRow
              key={key}
              title={net.label}
              subtitle={!s ? 'Not added' : s.verified === false ? `${s.handle} · Not verified` : `${s.handle} · ${count}`}
              left={<NetworkIcon network={key} size={22} />}
              right={s ? undefined : <Plus size={18} color={t.color.brand} />}
              showChevron={!!s}
              onPress={() => state.open(net.key)}
            />
          );
        })}
      </ListGroup>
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
              gap: 12,
              paddingVertical: 12,
              paddingHorizontal: 16,
              borderBottomWidth: 1,
              borderBottomColor: t.color.hairline,
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <View style={{ width: 42, height: 42, alignItems: 'center', justifyContent: 'center' }}>
              <NetworkIcon network={key} size={HEADLINE.includes(key) ? 42 : 34} />
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Txt style={{ fontSize: 15.5, lineHeight: 20, fontWeight: '700' }} numberOfLines={1}>
                {handle ? (key === 'instagram' || key === 'youtube' ? `@${handle.replace(/^@/, '')}` : handle) : net.label}
              </Txt>
              <Txt variant="footnote" tone="muted" numberOfLines={1}>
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
            ) : row?.verified === false ? (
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
  const [step, setStep] = useState<'edit' | 'verify'>(current?.verified === false ? 'verify' : 'edit');
  const [busy, setBusy] = useState<'save' | 'count' | 'remove' | null>(null);
  const [error, setError] = useState<string | null>(null);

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
      <Field label="Name or link" value={handle} onChangeText={setHandle} placeholder={net.placeholder} autoCapitalize="none" autoCorrect={false} />
      <Txt variant="footnote" tone="muted">
        Next you add your Influnet link to this account to show it&apos;s yours. {WHY_VERIFY.points[0]}
      </Txt>
      {error ? <Txt variant="footnote" tone="danger">{error}</Txt> : null}
      <Button
        label={busy === 'count' ? `Reading ${net.label}…` : 'Continue'}
        onPress={save}
        loading={busy === 'save' || busy === 'count'}
        disabled={!!busy}
      />
      {current && current.verified !== false ? (
        <Button label="Refresh count" variant="secondary" onPress={() => { setError(null); void count(); }} disabled={!!busy} />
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
