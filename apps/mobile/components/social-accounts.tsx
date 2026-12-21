/**
 * A creator's social accounts: every network, with its audience count.
 *
 * Counts we read from the network are plain numbers; a number the creator typed
 * says "added by you", here and on the public profile. Saves on its own, apart
 * from the edit-profile form around it.
 */
import { useRef, useState } from 'react';
import { Alert, View } from 'react-native';
import { Plus } from 'lucide-react-native';
import {
  SOCIAL_NETWORKS,
  normalizeSocialHandle,
  parseCount,
  shortCount,
  socialNetwork,
  type CreatorSocial,
  type SocialNetwork,
} from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { endpoints } from '@/lib/api';
import { invalidateFetchCache, useFetch } from '@/lib/use-fetch';
import { NetworkIcon } from '@/components/social-icons';
import { Button, ErrorState, Field, ListGroup, ListRow, Sheet, SkeletonCard, Txt, type SheetRef } from '@/components/ui';

interface Socials {
  socials: CreatorSocial[];
  total: number;
  counted?: boolean;
}

/** One hook for the list, so the sheet can live outside the scroller. */
export function useSocialAccounts(enabled: boolean) {
  const sheet = useRef<SheetRef>(null);
  const [network, setNetwork] = useState<SocialNetwork | null>(null);
  const [edited, setEdited] = useState<Socials | null>(null);
  const fetched = useFetch<Socials>(
    () => (enabled ? endpoints.listSocials<Socials>() : Promise.resolve({ ok: true, status: 204, data: null, error: null })),
    { cacheKey: enabled ? 'socials' : undefined },
  );
  return {
    sheet,
    network,
    list: edited ?? fetched.data ?? null,
    error: fetched.error,
    refresh: fetched.refresh,
    open: (key: SocialNetwork) => {
      setNetwork(key);
      sheet.current?.expand();
    },
    saved: (next: Socials) => {
      setEdited(next);
      invalidateFetchCache('socials');
      invalidateFetchCache('profile-public');
      invalidateFetchCache('profile-full');
    },
  };
}
type State = ReturnType<typeof useSocialAccounts>;

export function SocialAccountsList({ state }: { state: State }) {
  const t = useTheme();
  const { list } = state;
  if (!list) return state.error ? <ErrorState message={state.error} onRetry={state.refresh} /> : <SkeletonCard />;

  const byKey = new Map(list.socials.map((s) => [s.platform, s]));
  // Linked accounts first, in the server's biggest-first order, then the rest.
  const order = [...list.socials.map((s) => s.platform), ...SOCIAL_NETWORKS.map((n) => n.key).filter((k) => !byKey.has(k))];

  return (
    <View style={{ gap: t.spacing.sm }}>
      {list.total > 0 ? (
        <Txt variant="footnote" tone="soft" style={{ paddingHorizontal: 4 }}>
          {shortCount(list.total)} people follow you across your accounts.
        </Txt>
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
              subtitle={s ? `${s.handle} · ${count}` : 'Not added'}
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
  const [followers, setFollowers] = useState(current?.source === 'self' && current.followers != null ? String(current.followers) : '');
  const [busy, setBusy] = useState<'save' | 'count' | 'remove' | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function count(): Promise<void> {
    setBusy('count');
    const res = await endpoints.countSocial<Socials>(network);
    setBusy(null);
    if (res.ok && res.data) {
      state.saved(res.data);
      if (res.data.counted) return state.sheet.current?.close();
      return setError(`We couldn't read ${net.label} just now. Add your count yourself, or try again later.`);
    }
    if (res.status === 0) {
      // The network can take longer than one request may wait; the server finishes anyway.
      state.refresh();
      return setError('This is taking a while. Your count will show here once it is ready.');
    }
    setError(res.error);
  }

  async function save() {
    setError(null);
    const clean = normalizeSocialHandle(network, handle);
    if (!clean) return setError(`Enter your ${net.label} name or link`);
    const n = followers.trim() ? parseCount(followers) : null;
    if (followers.trim() && n === null) return setError('Enter the count as a number, like 12500 or 12.5K');
    setBusy('save');
    const changed = clean.toLowerCase() !== current?.handle.toLowerCase();
    const res = await endpoints.saveSocial<Socials>({ platform: network, handle: clean, followers: n });
    if (!res.ok || !res.data) {
      setBusy(null);
      return setError(res.error);
    }
    state.saved(res.data);
    if (changed && net.counted) return count();
    setBusy(null);
    state.sheet.current?.close();
  }

  async function remove() {
    setBusy('remove');
    const res = await endpoints.removeSocial<Socials>(network);
    setBusy(null);
    if (!res.ok || !res.data) return setError(res.error);
    state.saved(res.data);
    state.sheet.current?.close();
  }

  return (
    <View style={{ gap: t.spacing.md }}>
      <Field label="Name or link" value={handle} onChangeText={setHandle} placeholder={net.placeholder} autoCapitalize="none" autoCorrect={false} />
      <Field
        label={`${net.unit[0].toUpperCase()}${net.unit.slice(1)} (optional)`}
        value={followers}
        onChangeText={setFollowers}
        placeholder="e.g. 12.5K"
        autoCapitalize="none"
        hint={
          net.counted
            ? `We read this from ${net.label} when we can. Your number is used only when we can't.`
            : `${net.label} doesn't share this number, so it shows as added by you.`
        }
      />
      {error ? <Txt variant="footnote" tone="danger">{error}</Txt> : null}
      <Button
        label={busy === 'count' ? `Reading ${net.label}…` : current ? 'Save' : `Add ${net.label}`}
        onPress={save}
        loading={busy === 'save' || busy === 'count'}
        disabled={!!busy}
      />
      {current && net.counted ? (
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
