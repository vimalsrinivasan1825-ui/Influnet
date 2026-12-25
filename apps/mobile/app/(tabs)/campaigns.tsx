/**
 * Campaigns — browse open campaigns and manage applications.
 *
 * A bottom tab as of the nav rework: it took the Profile tab's slot (Profile
 * moved to the avatar top-right). Web has the campaign board too, so mobile is
 * no longer ahead of it here.
 *
 * ── THE SEARCH IS THIS SCREEN'S OWN ───────────────────────────────────
 *
 * Deliberately NOT the global search in the header, which looks up creators
 * (/api/discover). This one hits /api/campaigns?q= and searches campaigns and
 * nothing else. Two searches that look alike and return different kinds of
 * thing would be worse than one, so they are kept visually distinct: this is an
 * inline field on the board, that one is a pushed screen behind a magnifier.
 *
 * `q` is full-text over title, categories, platforms, location, description and
 * deliverables (migration 144), so "restaurants" finds a campaign tagged
 * "Food & Cooking" whose description mentions a restaurant. The old `category`
 * filter matched one exact tag a brand happened to pick and was useless to
 * anyone who did not already know the tag vocabulary — the suggestion rail
 * below now teaches that vocabulary instead of requiring it.
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import { Image } from 'expo-image';
import { Pressable, View, RefreshControl } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Plus, Search, X } from 'lucide-react-native';
import { liftShadow, useTheme } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { endpoints } from '@/lib/api';
import { ART, campaignArt } from '@/lib/topic-art';
import {
  Button,
  Screen,
  ScreenScroll,
  Field,
  Txt,
  EmptyState,
  PressableScale,
  ErrorState,
  SkeletonCard,
} from '@/components/ui';
import { CampaignTile, budgetLabel, daysLeft } from '@/components/campaign-tile';
import { TopicRail } from '@/components/topic-rail';
import { AppHeader } from '@/components/app-header';
import { PlatformMark } from '@/components/platform-mark';

interface Campaign {
  id: string;
  title: string;
  description: string;
  platforms: string[];
  budget_min: number | null;
  budget_max: number | null;
  delivery_by: string | null;
  follower_min: number | null;
  categories: string[];
  location: string | null;
  expires_at: string;
  status: string;
  business_user?: { id: string; name: string | null } | null;
}

export default function CampaignsScreen() {
  const t = useTheme();
  const router = useRouter();
  const role = useSession((s) => s.profile?.role ?? null);
  const isBusiness = role === 'business_owner';
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // A brand's draft never appears on the live board — "mine" is the only way to
  // find it again once they've navigated away from where they created it.
  const [view, setView] = useState<'browse' | 'mine'>('browse');
  const [query, setQuery] = useState('');
  // A topic tapped on Home. `at` changes on every tap, so the same topic twice
  // still applies after the box was cleared here.
  const { q: linkedQuery, at } = useLocalSearchParams<{ q?: string; at?: string }>();
  useEffect(() => {
    if (!linkedQuery) return;
    setView('browse');
    setQuery(linkedQuery);
  }, [linkedQuery, at]);

  /** Bumped per request so a slow response can't overwrite a newer one. */
  const requestId = useRef(0);

  const fetchCampaigns = useCallback(async (v: 'browse' | 'mine', q: string) => {
    const id = ++requestId.current;
    const res = await endpoints.campaigns<{ campaigns: Campaign[] }>({
      mine: v === 'mine',
      // A topic such as "Fashion & Beauty" is two tags. The search reads the
      // words as AND, so a campaign tagged only "beauty" would never match.
      q: q.trim().replace(/\s+&\s+/g, ' or ') || undefined,
    });
    if (id !== requestId.current) return; // a newer keystroke already won
    if (res.ok && res.data) {
      setCampaigns(res.data.campaigns || []);
      setError(null);
    } else {
      setError(res.error || 'Failed to load campaigns');
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  // Debounced: a keystroke should not be a request. 300ms is the same beat the
  // creator search uses, so the two feel like one product.
  useEffect(() => {
    setLoading(true);
    const timer = setTimeout(() => void fetchCampaigns(view, query), query ? 300 : 0);
    return () => clearTimeout(timer);
  }, [fetchCampaigns, view, query]);

  const trimmed = query.trim();
  const searching = trimmed.length > 0;
  const reload = () => {
    setRefreshing(true);
    void fetchCampaigns(view, query);
  };

  const header = (
    <>
      <AppHeader title="Campaigns" />

      <View style={{ gap: t.spacing.md, paddingBottom: t.spacing.xs }}>
        {/* The header runs full-bleed (ScreenScroll cancels its gutter for it),
            and ChipRail pads itself — everything else here needs the gutter. */}
        <View style={{ paddingHorizontal: t.spacing.screen }}>
          <Field
            placeholder="Search campaigns"
            value={query}
            onChangeText={setQuery}
            autoCorrect={false}
            returnKeyType="search"
            left={<Search size={17} color={t.color.contentMuted} />}
            right={
              searching ? (
                <Pressable
                  onPress={() => setQuery('')}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                >
                  <X size={16} color={t.color.contentMuted} />
                </Pressable>
              ) : null
            }
          />
        </View>

        {/* Tapping a topic runs it as a real query, so the box always shows
            what produced the results. */}
        <View style={{ paddingHorizontal: t.spacing.screen }}>
          <TopicRail
            selected={trimmed}
            onSelect={(s) => setQuery(trimmed.toLowerCase() === s.toLowerCase() ? '' : s)}
          />
        </View>

        {isBusiness ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: t.spacing.sm,
              paddingHorizontal: t.spacing.screen,
            }}
          >
            <View style={{ flexDirection: 'row', gap: t.spacing.sm }}>
              {(['browse', 'mine'] as const).map((v) => (
                <Pressable key={v} onPress={() => setView(v)}>
                  <View
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 7,
                      borderRadius: t.radii.sm,
                      backgroundColor: view === v ? t.color.brand : t.color.surfaceMuted,
                    }}
                  >
                    <Txt
                      variant="caption"
                      style={{
                        color: view === v ? t.color.white : t.color.contentMuted,
                        fontWeight: '600',
                      }}
                    >
                      {v === 'browse' ? 'Browse' : 'My campaigns'}
                    </Txt>
                  </View>
                </Pressable>
              ))}
            </View>
            <Button
              variant="secondary"
              size="md"
              label="New"
              icon={<Plus size={14} color={t.color.content} />}
              onPress={() => router.push('/campaigns/new' as any)}
              inline
            />
          </View>
        ) : null}

        {/* Says what the list is answering. Without it a filtered board and an
            empty board look identical, and a creator concludes there is no work
            rather than that their word found none. */}
        {searching && !loading && !error ? (
          <Txt variant="caption" tone="muted" style={{ paddingHorizontal: t.spacing.screen }}>
            {campaigns.length === 0
              ? `No campaigns for “${trimmed}”`
              : `${campaigns.length} ${campaigns.length === 1 ? 'campaign' : 'campaigns'} for “${trimmed}”`}
          </Txt>
        ) : null}
      </View>
    </>
  );

  return (
    <Screen padded={false} style={{ backgroundColor: t.color.surfaceCard }}>
      <ScreenScroll
        header={header}
        refreshing={refreshing}
        onRefresh={reload}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} />}
      >
        {loading ? (
          <>
            <SkeletonCard />
            <SkeletonCard />
          </>
        ) : error ? (
          <ErrorState message={error} onRetry={reload} />
        ) : campaigns.length === 0 ? (
          <EmptyState
            art={searching ? ART.search : ART.megaphone}
            title={
              searching
                ? `Nothing matches “${trimmed}”`
                : view === 'mine'
                  ? "You haven't created a campaign yet"
                  : 'No campaigns'
            }
            body={
              searching
                ? 'Try a broader word, or pick one of the topics above.'
                : view === 'mine'
                  ? 'Tap "New" to publish your first one.'
                  : 'Check back soon for open opportunities.'
            }
          />
        ) : (
          <>
            {/* One big card first, then two columns: one thing to look at
                before a board to scan. */}
            <FeaturedCampaign
              c={campaigns[0]}
              mine={view === 'mine'}
              onPress={() => router.push(`/campaigns/${campaigns[0].id}` as any)}
            />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 22, marginTop: t.spacing.md }}>
              {campaigns.slice(1).map((c) => (
                <View key={c.id} style={{ width: '48%' }}>
                  <CampaignTile c={c} showBrand={view !== 'mine'} onPress={() => router.push(`/campaigns/${c.id}` as any)} />
                </View>
              ))}
            </View>
          </>
        )}
      </ScreenScroll>
    </Screen>
  );
}

/** The lead campaign: its object large on the ink card, title above, pay and action below. */
function FeaturedCampaign({ c, mine, onPress }: { c: Campaign; mine: boolean; onPress: () => void }) {
  const t = useTheme();
  const art = campaignArt(c.categories, c.id);
  const days = daysLeft(c.expires_at);
  const budget = budgetLabel(c.budget_min, c.budget_max);
  const brand = c.business_user?.name || 'Brand';
  const draft = mine && c.status !== 'live' ? c.status : null;

  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[c.title, brand, budget].filter(Boolean).join(', ')}
    >
      <View style={[{ backgroundColor: t.color.content, borderRadius: 32, padding: 20 }, liftShadow('17,17,20', 2)]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Txt variant="footnote" numberOfLines={1} style={{ flex: 1, fontWeight: '700', color: 'rgba(255,255,255,0.72)' }}>
            {draft ? 'Not published yet' : brand}
          </Txt>
          {(c.platforms ?? []).slice(0, 3).map((p) => (
            <PlatformMark key={p} platform={p} size={26} />
          ))}
        </View>
        <Txt variant="title1" numberOfLines={3} style={{ marginTop: 8, color: t.color.white }}>
          {c.title}
        </Txt>
        <View style={{ marginVertical: 16, borderRadius: 22, backgroundColor: t.color.white, padding: 14 }}>
          <Image source={art} contentFit="contain" accessible={false} style={{ width: '100%', height: 152 }} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1 }}>
            {budget ? (
              <Txt variant="title2" numberOfLines={1} style={{ color: t.color.white, fontVariant: ['tabular-nums'] }}>{budget}</Txt>
            ) : null}
            {days != null ? (
              <Txt variant="footnote" style={{ color: 'rgba(255,255,255,0.72)' }}>{days === 1 ? 'Last day to apply' : `${days} days left to apply`}</Txt>
            ) : null}
          </View>
          <View style={{ height: 48, paddingHorizontal: 22, borderRadius: 24, backgroundColor: t.color.brand, justifyContent: 'center' }}>
            <Txt variant="callout" style={{ fontWeight: '700', color: t.color.white }}>{mine ? 'Open' : 'View brief'}</Txt>
          </View>
        </View>
      </View>
    </PressableScale>
  );
}
