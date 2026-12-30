/**
 * Campaigns.
 *
 * A creator finds work here, and comes back to what they applied to and saved.
 * A brand sees its own campaigns first, with the one that needs an answer on
 * top, and can look at everyone else's.
 *
 * The search is this screen's own: /api/campaigns?q= looks through campaigns
 * only (title, topics, city, description), not the creator lookup in the header.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, RefreshControl, View } from 'react-native';
import { Image } from 'expo-image';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Plus, Search, X } from 'lucide-react-native';
import {
  APPLICATION_WORD, brandCampaignMoment, campaignBrandName, campaignDaysLabel, campaignPay, campaignState, campaignWorkWord,
  type CampaignRow,
} from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { endpoints } from '@/lib/api';
import { useInstagramLocked } from '@/lib/app-cards';
import { useFetch } from '@/lib/use-fetch';
import { fetchShared, hasFetchCache, isFetchFresh, peekFetchCache } from '@/lib/fetch-cache';
import { campaignsKey } from '@/lib/home-data';
import { useCampaignWork } from '@/lib/use-campaign-work';
import { ART, campaignArt } from '@/lib/topic-art';
import {
  Appear, Button, EmptyState, ErrorState, Field, PressableScale, Screen, ScreenScroll, SegmentedControl, SkeletonCard, Txt,
} from '@/components/ui';
import { CampaignTile, budgetLabel, daysLeft } from '@/components/campaign-tile';
import { CampaignRowCard } from '@/components/campaign-row';
import { NowCard } from '@/components/project-now';
import { LockedStrip } from '@/components/setup-list';
import { TopicRail } from '@/components/topic-rail';
import { AppHeader } from '@/components/app-header';
import { PlatformMark } from '@/components/platform-mark';

type Tab = 'browse' | 'applied' | 'saved' | 'mine';
interface Page { campaigns: CampaignRow[]; total?: number }
/** What the parent's pull to refresh asks a tab to do. */
interface TabProps { pull: number; onDone: () => void }

const SEGMENTS: Record<'creator' | 'brand', { value: Tab; label: string }[]> = {
  creator: [{ value: 'browse', label: 'Find work' }, { value: 'applied', label: 'Applied' }, { value: 'saved', label: 'Saved' }],
  brand: [{ value: 'mine', label: 'My campaigns' }, { value: 'browse', label: 'Everyone' }],
};

export default function CampaignsScreen() {
  const t = useTheme();
  const isBrand = useSession((s) => s.profile?.role) === 'business_owner';
  const locked = useInstagramLocked() && !isBrand;
  const segments = SEGMENTS[isBrand ? 'brand' : 'creator'];
  const [{ tab, side }, setTab] = useState<{ tab: Tab | null; side: 'below' | 'left' | 'right' }>({ tab: null, side: 'below' });
  // The role can arrive a moment after the screen, so the first tab follows it.
  const now = tab && segments.some((s) => s.value === tab) ? tab : segments[0].value;
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const onDone = useCallback(() => setRefreshing(false), []);

  // A topic tapped on Home. `at` changes on every tap, so the same topic twice
  // still applies after the box was cleared here.
  const { q: linked, at } = useLocalSearchParams<{ q?: string; at?: string }>();
  useEffect(() => { if (linked) setTab({ tab: 'browse', side: 'below' }); }, [linked, at]);

  const reload = () => { setRefreshing(true); setPull((n) => n + 1); };
  const browse = () => setTab({ tab: 'browse', side: 'left' });
  const order = (v: Tab) => segments.findIndex((s) => s.value === v);

  return (
    <Screen padded={false} style={{ backgroundColor: t.color.surfaceCard }}>
      <ScreenScroll
        header={<AppHeader title="Campaigns" />}
        refreshing={refreshing}
        onRefresh={reload}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} />}
        contentContainerStyle={{ gap: t.spacing.lg }}
      >
        <SegmentedControl segments={segments} value={now} onChange={(v) => setTab({ tab: v, side: order(v) > order(now) ? 'right' : 'left' })} />
        {locked ? <LockedStrip /> : null}
        <Appear key={now} from={side} distance={32} style={{ gap: t.spacing.lg }}>
          {now === 'browse' ? <Browse creator={!isBrand} pull={pull} onDone={onDone} linked={linked} at={at} />
            : now === 'mine' ? <Mine pull={pull} onDone={onDone} />
              : now === 'applied' ? <Applied pull={pull} onDone={onDone} onBrowse={browse} />
                : <Saved pull={pull} onDone={onDone} onBrowse={browse} />}
        </Appear>
      </ScreenScroll>
    </Screen>
  );
}

/** Refresh when the page is pulled down, and say when it is done. */
function usePull({ pull, onDone }: TabProps, refresh: () => void, busy: boolean) {
  const seen = useRef(pull);
  const run = useRef(refresh);
  run.current = refresh;
  useEffect(() => {
    if (pull === seen.current) return;
    seen.current = pull;
    run.current();
  }, [pull]);
  useEffect(() => { if (!busy) onDone(); }, [busy, onDone]);
}

const rowMeta = (c: CampaignRow) => {
  const asked = c.my_application?.proposed_rate;
  return [campaignBrandName(c), asked ? `₹${asked.toLocaleString('en-IN')}` : campaignPay(c.budget_min, c.budget_max)].filter(Boolean).join(' · ');
};

/** Everything they applied to or started on, with the project it became. */
function Applied({ onBrowse, ...pull }: { onBrowse: () => void } & TabProps) {
  const router = useRouter();
  // The board, for work that began without an application.
  const board = useFetch(() => endpoints.campaigns<Page>({}), { cacheKey: campaignsKey(false) });
  const { applied, projects, list } = useCampaignWork(board.data?.campaigns ?? NONE);
  usePull(pull, () => { applied.refresh(); projects.refresh(); board.refresh(); }, applied.refreshing || projects.refreshing || board.refreshing);
  if (applied.loading || projects.loading) return <><SkeletonCard /><SkeletonCard /></>;
  if (applied.error && !applied.data && list.length === 0) return <ErrorState message={applied.error} onRetry={applied.refresh} />;
  if (list.length === 0) {
    return <EmptyState art={ART.plane} title="Nothing sent yet" body="Campaigns you apply to show up here, with the answer." actionLabel="Find work" onAction={onBrowse} />;
  }
  return list.map(({ campaign: c, project }) => {
    const mine = c.my_application?.status;
    return (
      <CampaignRowCard
        key={c.id} id={c.id} title={c.title} categories={c.categories} meta={rowMeta(c)}
        status={project ? campaignWorkWord({ campaign: c, project })! : APPLICATION_WORD[mine ?? ''] ?? 'Sent'}
        loud={!!project || mine === 'accepted' || mine === 'shortlisted'}
        action={project ? { label: 'Go to project', onPress: () => router.push(`/projects/${project.id}` as never) } : undefined}
        onPress={() => router.push({ pathname: '/campaigns/[id]', params: { id: c.id } })}
      />
    );
  });
}
const NONE: CampaignRow[] = [];

/** Campaigns kept with the heart. */
function Saved({ onBrowse, ...pull }: { onBrowse: () => void } & TabProps) {
  const router = useRouter();
  const { data, error, loading, refreshing, refresh } = useFetch(() => endpoints.campaigns<Page>({ saved: true }), { cacheKey: 'campaigns:saved' });
  const { byId } = useCampaignWork(data?.campaigns ?? NONE);
  usePull(pull, refresh, refreshing);
  if (loading) return <><SkeletonCard /><SkeletonCard /></>;
  if (error && !data) return <ErrorState message={error} onRetry={refresh} />;
  const list = data?.campaigns ?? [];
  if (list.length === 0) {
    return <EmptyState art={ART.gift} title="Nothing saved yet" body="Tap the heart on a campaign to keep it here." actionLabel="Find work" onAction={onBrowse} />;
  }
  return list.map((c) => {
    const days = daysLeft(c.expires_at);
    const word = campaignWorkWord(byId.get(c.id));
    const project = byId.get(c.id)?.project;
    return (
      <CampaignRowCard
        key={c.id} id={c.id} title={c.title} categories={c.categories} meta={rowMeta(c)}
        status={word ?? (days ? campaignDaysLabel(days) : 'Open')} loud={!!word}
        action={project ? { label: 'Go to project', onPress: () => router.push(`/projects/${project.id}` as never) } : undefined}
        onPress={() => router.push({ pathname: '/campaigns/[id]', params: { id: c.id } })}
      />
    );
  });
}

/** The brand's own. The one that needs an answer is the big card on top. */
function Mine(pull: TabProps) {
  const t = useTheme();
  const router = useRouter();
  const approval = useSession((s) => s.profile?.approval_status);
  const { data, error, loading, refreshing, refresh } = useFetch(
    () => endpoints.campaigns<Page>({ mine: true }), { cacheKey: campaignsKey(true) },
  );
  usePull(pull, refresh, refreshing);
  if (loading) return <><SkeletonCard /><SkeletonCard /></>;
  if (error && !data) return <ErrorState message={error} onRetry={refresh} />;

  const all = (data?.campaigns ?? []).map((c) => ({ c, m: brandCampaignMoment(c, c.waiting ?? 0) }));
  const over = (c: CampaignRow) => ['closed', 'removed'].includes(campaignState(c));
  // Pitches waiting come first, then a draft or one that ran out, then the rest.
  const rank = ({ c, m }: (typeof all)[number]) => (campaignState(c) === 'live' && c.waiting ? 0 : m.turn === 'you' ? 1 : 2);
  const live = all.filter(({ c }) => !over(c)).sort((a, b) => rank(a) - rank(b));
  const done = all.filter(({ c }) => over(c));
  const next = live[0]?.m.turn === 'you' ? live[0] : null;
  const rest = next ? live.slice(1) : live;
  const open = (c: CampaignRow) => router.push({ pathname: '/campaigns/[id]', params: { id: c.id } });
  const card = ({ c, m }: (typeof all)[number]) => (
    <CampaignRowCard
      key={c.id} id={c.id} title={c.title} categories={c.categories}
      meta={campaignPay(c.budget_min, c.budget_max) ?? ''} status={m.title} loud={m.turn === 'you'} onPress={() => open(c)}
    />
  );
  const heading = (label: string) => <Txt variant="callout" tone="soft" style={{ fontWeight: '600' }}>{label}</Txt>;

  return (
    <>
      {next ? (
        <NowCard moment={next.m} label="Your turn" title={next.m.title} line={next.c.title} action={{ label: 'Open', onPress: () => open(next.c) }} />
      ) : null}
      {all.length === 0 ? (
        <EmptyState art={ART.megaphone} title="Let creators come to you" body="Say what you need and what you pay. Creators who like it apply, and you choose." />
      ) : null}
      {approval && approval !== 'approved' ? (
        <View style={{ borderRadius: 22, padding: 16, gap: 4, backgroundColor: t.color.surface }}>
          <Txt variant="bodyStrong">{approval === 'rejected' ? 'Your business was not approved' : 'We are still checking your business'}</Txt>
          <Txt variant="footnote" tone="soft">
            {approval === 'rejected' ? 'You cannot post a campaign. Write to support if this looks wrong.' : 'You can post a campaign as soon as it is approved, usually in 1 to 2 working days.'}
          </Txt>
          {approval === 'rejected' ? <Button label="Write to support" variant="secondary" size="md" onPress={() => router.push('/support')} style={{ marginTop: 8 }} /> : null}
        </View>
      ) : (
        <Button
          label="New campaign" variant={next || all.length ? 'secondary' : 'brand'}
          icon={<Plus size={19} color={next || all.length ? t.color.content : t.color.white} />}
          onPress={() => router.push('/campaigns/new')}
        />
      )}
      {rest.length > 0 ? <>{heading(next ? 'Also going on' : 'Going on')}{rest.map(card)}</> : null}
      {done.length > 0 ? <>{heading('Closed')}{done.map(card)}</> : null}
    </>
  );
}

/** Everything open right now: search, topics, one big card, then the board. */
function Browse({ linked, at, creator, ...pull }: { linked?: string; at?: string; creator: boolean } & TabProps) {
  const t = useTheme();
  const router = useRouter();
  const [query, setQuery] = useState(linked ?? '');
  useEffect(() => { if (linked) setQuery(linked); }, [linked, at]);
  const saved = peekFetchCache<Page>(campaignsKey(false));
  const [page, setPage] = useState<Page | null>(query ? null : saved ?? null);
  const [loading, setLoading] = useState(!page);
  const [busy, setBusy] = useState<'pull' | 'more' | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Bumped per request, so a slow answer cannot replace a newer one. */
  const asked = useRef(0);

  const ask = useCallback((q: string, offset = 0) => endpoints.campaigns<Page>({
    // A topic such as "Fashion & Beauty" is two tags. The search reads the
    // words as AND, so a campaign tagged only "beauty" would never match.
    q: q.trim().replace(/\s+&\s+/g, ' or ') || undefined,
    offset: offset || undefined,
  }), []);

  const load = useCallback(async (q: string, force = false) => {
    const id = ++asked.current;
    // Only the plain list is kept; a search is a new question every time.
    const key = q.trim() ? null : campaignsKey(false);
    const res = key ? await fetchShared(key, () => ask(q), { force }) : await ask(q);
    if (id !== asked.current) return;
    if (res.ok && res.data) { setPage(res.data); setError(null); }
    else if (force || !key || !hasFetchCache(key)) setError(res.error || 'Could not load campaigns.');
    setLoading(false);
    setBusy(null);
  }, [ask]);

  useEffect(() => {
    if (!query.trim()) {
      const kept = peekFetchCache<Page>(campaignsKey(false));
      if (kept) {
        asked.current += 1; // a slower search must not replace this
        setPage(kept); setError(null); setLoading(false); setBusy(null);
        if (!isFetchFresh(campaignsKey(false))) void load('');
        return;
      }
    }
    setLoading(true);
    const timer = setTimeout(() => void load(query), query ? 300 : 0);
    return () => clearTimeout(timer);
  }, [load, query]);

  // Back on this tab: the list may have moved on, or Home may have a newer one.
  const latest = useRef(query);
  latest.current = query;
  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    if (first.current) { first.current = false; return; }
    if (latest.current.trim()) return;
    if (!isFetchFresh(campaignsKey(false))) void load('');
  }, [load]));

  const reload = () => { setBusy('pull'); void load(query, true); };
  usePull(pull, reload, busy === 'pull');

  async function more() {
    const id = asked.current;
    setBusy('more');
    const res = await ask(query, page?.campaigns.length ?? 0);
    if (id !== asked.current) return;
    setBusy(null);
    if (!res.ok || !res.data) return setError(res.error || 'Could not load more.');
    const have = new Set(page?.campaigns.map((c) => c.id));
    setPage({ total: res.data.total, campaigns: [...(page?.campaigns ?? []), ...res.data.campaigns.filter((c) => !have.has(c.id))] });
  }

  const word = query.trim();
  const all = page?.campaigns ?? NONE;
  const { byId } = useCampaignWork(all, creator);
  const standing = (c: CampaignRow) => campaignWorkWord(byId.get(c.id));
  // New work first: the big card is no place for one they already sent.
  const list = [...all.filter((c) => !standing(c)), ...all.filter((c) => standing(c))];
  const open = (c: CampaignRow) => router.push({ pathname: '/campaigns/[id]', params: { id: c.id } });

  return (
    <>
      <Field
        placeholder="Food, sarees, Chennai"
        accessibilityLabel="Search campaigns"
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
        returnKeyType="search"
        left={<Search size={17} color={t.color.contentMuted} />}
        right={word ? (
          <Pressable onPress={() => setQuery('')} hitSlop={12} accessibilityRole="button" accessibilityLabel="Clear search">
            <X size={16} color={t.color.contentMuted} />
          </Pressable>
        ) : null}
      />
      {/* Tapping a topic runs it as a real search, so the box always shows what
          produced the results. */}
      <TopicRail selected={word} onSelect={(s) => setQuery(word.toLowerCase() === s.toLowerCase() ? '' : s)} />

      {loading ? <><SkeletonCard /><SkeletonCard /></>
        : error && list.length === 0 ? <ErrorState message={error} onRetry={reload} />
          : list.length === 0 ? (
            <EmptyState
              art={word ? ART.search : ART.megaphone}
              title={word ? `Nothing for “${word}”` : 'Nothing open right now'}
              body={word ? 'Try a shorter word, or pick a topic above.' : 'New campaigns show up here as brands post them.'}
              actionLabel={word ? 'Show everything' : undefined}
              onAction={word ? () => setQuery('') : undefined}
            />
          ) : (
            <>
              {word ? <Txt variant="footnote" tone="muted">{`${page?.total ?? list.length} for “${word}”`}</Txt> : null}
              {/* One big card first: one thing to look at before a board to scan. */}
              <FeaturedCampaign c={list[0]} work={standing(list[0])} onPress={() => open(list[0])} />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 22 }}>
                {list.slice(1).map((c) => (
                  <View key={c.id} style={{ width: '48%' }}>
                    <CampaignTile c={{ ...c, business_user: { id: c.business_user?.id ?? '', name: campaignBrandName(c) } }} work={standing(c)} onPress={() => open(c)} />
                  </View>
                ))}
              </View>
              {error ? <Txt variant="footnote" tone="danger">{error}</Txt> : null}
              {(page?.total ?? 0) > list.length ? <Button label="Show more" variant="secondary" loading={busy === 'more'} onPress={() => void more()} /> : null}
            </>
          )}
    </>
  );
}

/** The lead campaign: its object large on a white card, title above, pay and action below. */
function FeaturedCampaign({ c, work, onPress }: { c: CampaignRow; work: string | null; onPress: () => void }) {
  const t = useTheme();
  const art = campaignArt(c.categories, c.id);
  const days = daysLeft(c.expires_at);
  const budget = budgetLabel(c.budget_min, c.budget_max);
  const brand = campaignBrandName(c);

  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[c.title, brand, budget].filter(Boolean).join(', ')}
    >
      <View style={[{ backgroundColor: t.color.surfaceCard, borderRadius: 32, padding: 20 }, t.shadows.card]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Txt variant="footnote" numberOfLines={1} tone="soft" style={{ flex: 1, fontWeight: '600' }}>
            {brand}
          </Txt>
          {(c.platforms ?? []).slice(0, 3).map((p) => (
            <PlatformMark key={p} platform={p} size={26} />
          ))}
        </View>
        <Txt variant="title1" numberOfLines={3} style={{ marginTop: 8 }}>
          {c.title}
        </Txt>
        <View style={{ marginVertical: 16 }}>
          <Image source={art} contentFit="contain" accessible={false} style={{ width: '100%', height: 168 }} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1 }}>
            {budget ? (
              <Txt variant="title2" numberOfLines={1} style={{ fontVariant: ['tabular-nums'] }}>{budget}</Txt>
            ) : null}
            {work ? <Txt variant="footnote" style={{ fontWeight: '600', color: t.color.brand }}>{work}</Txt>
              : days != null ? <Txt variant="footnote" tone="muted">{campaignDaysLabel(days)}</Txt> : null}
          </View>
          <View style={{ height: 48, paddingHorizontal: 22, borderRadius: 24, backgroundColor: t.color.brand, justifyContent: 'center' }}>
            <Txt variant="callout" style={{ fontWeight: '600', color: t.color.white }}>See it</Txt>
          </View>
        </View>
      </View>
    </PressableScale>
  );
}
