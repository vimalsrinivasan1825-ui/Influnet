/**
 * Find creator — an exact lookup, not a search.
 *
 * ── What this screen deliberately does not do ─────────────────────────────
 * Influnet does not publish a browsable roster of creators, so an Influnet
 * username, an Instagram name its owner has proven, or a link to either finds
 * that one creator, and everything else finds nobody. No suggestions, no
 * partial matches, no topic chips. Two cards appear only when one word is one
 * creator's username and another's Instagram name.
 *
 * Recent searches (asked for by the owner, 2026-12-28) are creators this
 * account already found, kept on the phone.
 *
 * ── Why it resolves on submit, not on keystroke ───────────────────────────
 * The old screen fired a debounced request per keystroke. That is what makes a
 * box feel like a directory you can wander through, which is exactly the
 * behaviour being removed — so the lookup runs when the user asks for it.
 *
 * ── Why there is no username parser here ──────────────────────────────────
 * The whole input is handed to /api/discover and the SERVER resolves it
 * (lib/search-query.ts). A second copy of that rule in the app would be a copy
 * frozen into every installed build the moment the rule changed — and the rule
 * is about which hosts count as our profile links, which is exactly the sort
 * of thing that changes.
 *
 * Businesses only. A creator has no creator to look up, so it says so rather
 * than offering a box that can only disappoint.
 *
 * ── The result card ───────────────────────────────────────────────────────
 * Same pattern as the web page: a hit loads /api/creators/<username> once and
 * shows a summary card with two actions — View profile (the full profile
 * screen) and the request action the SERVER chose for this brand ("Send a
 * request", "Request sent", "View project"). Loading it records a profile view
 * for the creator, exactly as the web lookup does.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { MapPin, Search as SearchIcon, X } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { INVITE_TEXT, SOURCE_TEXT, type LookupHistoryEntry } from '@influnet/core';
import { InviteCard, InvitedCreators } from '@/components/invite-creator';
import { HOME_SCENE, SOCIAL_ART } from '@/lib/home-art';
import { useIsCreator, useSession } from '@/lib/session';
import { useLookupHistory } from '@/lib/use-lookup-history';
import { endpoints } from '@/lib/api';
import {
  Avatar,
  Badge,
  Button,
  Card,
  Chip,
  ChipWrap,
  Divider,
  EmptyState,
  Field,
  ListGroup,
  ListRow,
  ScreenScroll,
  SectionLabel,
  Skeleton,
  Txt,
  VerifiedBadge,
} from '@/components/ui';

interface CreatorResult {
  user_id: string;
  username: string;
  headline: string | null;
  verified_badge?: boolean;
  instagram_handle?: string | null;
  matched_by?: 'username' | 'instagram';
  profile: { name: string; location: string | null };
}

type CtaAction = 'edit' | 'work_with_me' | 'request_sent' | 'view_project' | 'view_only';

/** The slice of /api/creators/[username] the card reads. */
interface CreatorProfile {
  data: {
    name: string;
    avatarUrl: string | null;
    tagline: string;
    location: string | null;
    niches: string[];
    isVerified: boolean;
    availability: 'open' | 'limited' | 'paused' | null;
    heroStats: { label: string; value: string }[];
  };
  isOwner: boolean;
  ctaLabel: string;
  ctaAction: CtaAction;
  ctaProjectId: string | null;
  userId: string;
}

type ProfileState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; profile: CreatorProfile };

const AVAILABILITY = {
  open: { label: 'Open to work', tone: 'ok' },
  limited: { label: 'Limited availability', tone: 'warn' },
  paused: { label: 'Not taking work', tone: 'neutral' },
} as const;

type Outcome =
  | { kind: 'idle' }
  | { kind: 'looking' }
  | { kind: 'found'; creators: CreatorResult[] }
  /** `invite`: the Instagram name that can be invited. */
  | { kind: 'missing'; invite: string | null }
  /** The name is right, but they have not verified their Instagram yet. */
  | { kind: 'not_ready' }
  | { kind: 'error' };

export default function FindCreatorScreen() {
  const t = useTheme();
  const isCreator = useIsCreator();
  const history = useLookupHistory(useSession((s) => s.session?.user.id));
  const [term, setTerm] = useState('');
  const [outcome, setOutcome] = useState<Outcome>({ kind: 'idle' });
  // Only the latest lookup may answer: typing or tapping again drops the older one.
  const latest = useRef(0);

  const trimmed = term.trim();

  function edit(value: string) {
    latest.current += 1;
    setTerm(value);
    setOutcome({ kind: 'idle' });
  }

  async function lookup(query: string) {
    if (!query) return;
    const mine = ++latest.current;
    Keyboard.dismiss();
    setOutcome({ kind: 'looking' });
    const res = await endpoints.discover<{ results: CreatorResult[]; invite?: { handle: string } | null; not_ready?: boolean }>(
      `q=${encodeURIComponent(query)}`,
    );
    if (mine !== latest.current) return;
    if (!res.ok) {
      setOutcome({ kind: 'error' });
      return;
    }
    const creators = res.data?.results ?? [];
    setOutcome(creators.length ? { kind: 'found', creators } : res.data?.not_ready ? { kind: 'not_ready' } : { kind: 'missing', invite: res.data?.invite?.handle ?? null });
    // The best match ends up on top.
    for (const c of [...creators].reverse()) {
      history.add({
        userId: c.user_id,
        username: c.username,
        name: c.profile.name,
        verified: c.verified_badge,
      });
    }
  }

  if (isCreator) {
    return (
      <ScreenScroll padded>
        <EmptyState
          art={HOME_SCENE.profile}
          title="For business accounts"
          body="Looking a creator up is something brands do. Your collaborations start from campaigns you apply to and requests brands send you."
        />
      </ScreenScroll>
    );
  }

  return (
    <ScreenScroll padded keyboardShouldPersistTaps="handled">
      <Field
        placeholder="Username, Instagram or link"
        value={term}
        onChangeText={edit}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={100}
        returnKeyType="search"
        onSubmitEditing={() => void lookup(trimmed)}
        left={<SearchIcon size={17} color={t.color.contentMuted} />}
        right={
          trimmed ? (
            <Pressable
              onPress={() => edit('')}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Clear"
            >
              <X size={16} color={t.color.contentMuted} />
            </Pressable>
          ) : null
        }
      />

      <Button
        label={outcome.kind === 'looking' ? 'Searching…' : 'Search'}
        onPress={() => void lookup(trimmed)}
        disabled={!trimmed || outcome.kind === 'looking'}
        size="md"
        style={{ marginTop: t.spacing.sm }}
      />

      {outcome.kind === 'idle' ? (
        <>
          {history.list.length > 0 ? (
            <Recent
              list={history.list}
              onOpen={(e) => {
                setTerm(e.username);
                // As a link, so it can only mean this Influnet username.
                void lookup(`influnet.io/${e.username}`);
              }}
              onRemove={history.remove}
              onClear={history.clear}
            />
          ) : (
            <View style={{ alignItems: 'center', paddingTop: t.spacing.xl, gap: t.spacing.xs }}>
              <Image
                source={HOME_SCENE.profile}
                contentFit="contain"
                accessible={false}
                style={{ width: 176, height: 176, marginBottom: t.spacing.sm }}
              />
              <Txt variant="title3" center>
                Find a creator you know
              </Txt>
              <Txt variant="callout" tone="muted" center>
                Type it exactly. Not on Influnet yet? You can invite them.
              </Txt>
            </View>
          )}
          <InvitedCreators />
          <WaysToSearch />
        </>
      ) : null}

      {outcome.kind === 'missing' && outcome.invite ? <InviteCard key={outcome.invite} handle={outcome.invite} /> : null}

      {outcome.kind === 'not_ready' ? <EmptyState art={HOME_SCENE.profile} title="Not ready for requests yet" body={SOURCE_TEXT.notReady} /> : null}

      {outcome.kind === 'missing' && !outcome.invite ? (
        <>
          <EmptyState
            art={HOME_SCENE.profile}
            title="No creator found"
            body={`Nothing matches “${trimmed}” exactly. ${INVITE_TEXT.noName}`}
          />
          <WaysToSearch />
        </>
      ) : null}

      {outcome.kind === 'error' ? (
        <EmptyState
          art={HOME_SCENE.profile}
          title="That did not go through"
          body="We could not complete the search. Try again in a moment."
          actionLabel="Try again"
          onAction={() => void lookup(trimmed)}
        />
      ) : null}

      {outcome.kind === 'found'
        ? outcome.creators.map((c) => <CreatorCard key={c.user_id} creator={c} onLoaded={history.fill} />)
        : null}

      <View style={{ height: t.spacing.xl }} />
    </ScreenScroll>
  );
}

/** The note: what may be typed, with an example of each. */
function WaysToSearch() {
  const t = useTheme();
  const tile = { width: 44, height: 44 };
  return (
    <View style={{ marginTop: t.spacing.md }}>
      <SectionLabel>You can search with</SectionLabel>
      <ListGroup>
        <Way
          left={<Image source={SOCIAL_ART.instagram.on} contentFit="contain" accessible={false} style={tile} />}
          title="Their Instagram name or link"
          example="@priya.travels or instagram.com/priya.travels"
        />
        <Divider />
        <Way
          left={
            <Image
              source={require('@/assets/icon.png')}
              contentFit="cover"
              accessible={false}
              style={{ ...tile, borderRadius: 12 }}
            />
          }
          title="Their Influnet username or link"
          example="priyatravels or influnet.io/priyatravels"
        />
      </ListGroup>
    </View>
  );
}

function Way({ left, title, example }: { left: ReactNode; title: string; example: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, padding: t.spacing.lg }}>
      {left}
      <View style={{ flex: 1, gap: 2 }}>
        <Txt variant="bodyStrong">{title}</Txt>
        <Txt variant="footnote" tone="muted">
          {example}
        </Txt>
      </View>
    </View>
  );
}

function Recent({
  list,
  onOpen,
  onRemove,
  onClear,
}: {
  list: LookupHistoryEntry[];
  onOpen: (e: LookupHistoryEntry) => void;
  onRemove: (userId: string) => void;
  onClear: () => void;
}) {
  const t = useTheme();
  return (
    <View style={{ marginTop: t.spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <SectionLabel>Recent searches</SectionLabel>
        <Pressable onPress={onClear} hitSlop={12} accessibilityRole="button" accessibilityLabel="Clear recent searches">
          <Txt variant="footnote" style={{ color: t.color.brand, fontWeight: '600' }}>
            Clear all
          </Txt>
        </Pressable>
      </View>
      <ListGroup>
        {list.map((e, i) => (
          <View key={e.userId}>
            {i > 0 ? <Divider /> : null}
            {/* The cross sits beside the row, not in it: a button inside a button cannot be reached by a screen reader. */}
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <ListRow
                title={e.name}
                subtitle={`@${e.username}`}
                left={<Avatar uri={e.avatarUrl} name={e.name} seed={e.userId} size={44} />}
                right={e.verified ? <VerifiedBadge size={16} /> : null}
                showChevron={false}
                onPress={() => onOpen(e)}
                style={{ flex: 1 }}
              />
              <Pressable
                onPress={() => onRemove(e.userId)}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${e.name} from recent searches`}
                style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
              >
                <X size={16} color={t.color.contentMuted} />
              </Pressable>
            </View>
          </View>
        ))}
      </ListGroup>
    </View>
  );
}

/**
 * The summary a brand decides on. Name, handle and location come from the
 * lookup so the card is useful immediately; photo, niches, stats and the
 * request action fill in from the profile payload as it arrives.
 */
function CreatorCard({
  creator,
  onLoaded,
}: {
  creator: CreatorResult;
  /** The photo comes with the profile, so the recent search is completed here. */
  onLoaded: (e: LookupHistoryEntry) => void;
}) {
  const t = useTheme();
  const router = useRouter();
  const [state, setState] = useState<ProfileState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    void (async () => {
      const res = await endpoints.getCreatorProfile<CreatorProfile>(creator.username);
      if (cancelled) return;
      setState(res.ok && res.data ? { status: 'ready', profile: res.data } : { status: 'error' });
      const loaded = res.ok ? res.data?.data : null;
      if (loaded) {
        onLoaded({
          userId: creator.user_id,
          username: creator.username,
          name: loaded.name,
          avatarUrl: loaded.avatarUrl,
          verified: loaded.isVerified,
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [creator.username, creator.user_id, onLoaded]);

  const p = state.status === 'ready' ? state.profile : null;
  const d = p?.data;
  const name = d?.name ?? creator.profile.name;
  const location = d?.location ?? creator.profile.location;
  const tagline = d?.tagline || creator.headline;
  const verified = d?.isVerified ?? creator.verified_badge ?? false;
  const availability = d?.availability ? AVAILABILITY[d.availability] : null;
  const niches = (d?.niches ?? []).slice(0, 4);
  // A zero reads as a verdict on the creator, not as "not connected yet".
  const stats = (d?.heroStats ?? [])
    .filter((s) => s.value && !/^[0₹\s.,]+$/.test(s.value))
    .slice(0, 3);

  const openProfile = () =>
    router.push({ pathname: '/creator/[username]', params: { username: creator.username } });

  // The payload already decided the right next step for THIS brand — a pending
  // request or an existing project changes it — so follow its answer.
  const action = p?.ctaAction ?? 'work_with_me';
  const actionLabel = !p || action === 'work_with_me' ? 'Send a request' : p.ctaLabel;
  const showAction = !p || (!p.isOwner && action !== 'view_only' && action !== 'edit');
  const onAction = () => {
    if (action === 'work_with_me') {
      router.push({
        pathname: '/requests/new',
        params: { to: p?.userId ?? creator.user_id, name },
      });
    } else if (action === 'view_project' && p?.ctaProjectId) {
      router.push({ pathname: '/projects/[id]', params: { id: p.ctaProjectId } });
    }
  };

  return (
    <Card padded={false} style={{ marginTop: t.spacing.lg, overflow: 'hidden' }}>
      <View style={{ height: 64, backgroundColor: t.color.brandSoft }} />
      <View
        style={{
          alignItems: 'center',
          paddingHorizontal: t.spacing.lg,
          paddingBottom: t.spacing.xl,
          marginTop: -44,
        }}
      >
        <View
          style={{
            padding: 4,
            borderRadius: t.radii.pill,
            backgroundColor: t.color.surfaceCard,
          }}
        >
          <Avatar uri={d?.avatarUrl} name={name} seed={creator.user_id} size={80} />
        </View>

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: t.spacing.xs,
            marginTop: t.spacing.md,
          }}
        >
          <Txt variant="title3" numberOfLines={1} style={{ flexShrink: 1 }}>
            {name}
          </Txt>
          {verified ? <VerifiedBadge size={18} /> : null}
        </View>

        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'center',
            alignItems: 'center',
            gap: t.spacing.sm,
            marginTop: 2,
          }}
        >
          <Txt variant="footnote" tone="muted">
            @{creator.username}
          </Txt>
          {location ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
              <MapPin size={12} color={t.color.contentMuted} />
              <Txt variant="footnote" tone="muted">
                {location}
              </Txt>
            </View>
          ) : null}
        </View>

        {creator.matched_by === 'instagram' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: t.spacing.sm }}>
            <Image source={SOCIAL_ART.instagram.on} contentFit="contain" accessible={false} style={{ width: 18, height: 18 }} />
            <Txt variant="footnote" tone="soft">
              {creator.instagram_handle?.replace(/^@/, '')} on Instagram
            </Txt>
          </View>
        ) : null}

        {tagline ? (
          <Txt
            variant="callout"
            tone="soft"
            center
            numberOfLines={2}
            style={{ marginTop: t.spacing.md }}
          >
            {tagline}
          </Txt>
        ) : null}

        {availability || niches.length > 0 ? (
          <View style={{ marginTop: t.spacing.md, alignItems: 'center' }}>
            <ChipWrap>
              {availability ? <Badge label={availability.label} tone={availability.tone} /> : null}
              {niches.map((n) => (
                <Chip key={n} label={n} />
              ))}
            </ChipWrap>
          </View>
        ) : null}

        {state.status === 'loading' ? (
          <View style={{ flexDirection: 'row', gap: t.spacing.sm, marginTop: t.spacing.lg }}>
            <Skeleton width={90} height={52} />
            <Skeleton width={90} height={52} />
            <Skeleton width={90} height={52} />
          </View>
        ) : null}
        {stats.length > 0 ? (
          <View
            style={{
              flexDirection: 'row',
              gap: t.spacing.sm,
              marginTop: t.spacing.lg,
              alignSelf: 'stretch',
            }}
          >
            {stats.map((s) => (
              <View
                key={s.label}
                style={{
                  flex: 1,
                  alignItems: 'center',
                  paddingVertical: t.spacing.sm,
                  borderRadius: t.radii.md,
                  backgroundColor: t.color.surfaceMuted,
                }}
              >
                <Txt variant="bodyStrong">{s.value}</Txt>
                <Txt variant="caption" tone="muted" numberOfLines={1}>
                  {s.label}
                </Txt>
              </View>
            ))}
          </View>
        ) : null}

        <View style={{ alignSelf: 'stretch', gap: t.spacing.sm, marginTop: t.spacing.xl }}>
          <Button label="View profile" size="md" onPress={openProfile} />
          {showAction ? (
            <Button
              label={actionLabel}
              variant="secondary"
              size="md"
              disabled={action === 'request_sent'}
              onPress={onAction}
            />
          ) : null}
        </View>
      </View>
    </Card>
  );
}
