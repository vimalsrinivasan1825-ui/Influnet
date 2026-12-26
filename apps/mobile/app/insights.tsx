/**
 * The full picture behind one of Home's data cards: money, profile views, or
 * where visitors go. It reads what Home already loaded, so it opens at once.
 */
import { View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useTheme } from '@/lib/theme';
import { useOpenHref } from '@/lib/open-href';
import { useFetch } from '@/lib/use-fetch';
import { HOME_CACHE_KEY, loadHomeData } from '@/lib/home-data';
import { moneySummary, type HomeData } from '@/lib/home-model';
import { ART } from '@/lib/topic-art';
import { HomeMoneyCard } from '@/components/home-money-card';
import { HomeInsights, type InsightFact } from '@/components/home-insights';
import { HomeVisitors } from '@/components/home-visitors';
import { Button, EmptyState, ErrorState, ScreenScroll, SkeletonCard } from '@/components/ui';

type Show = 'money' | 'profile' | 'visitors';
const TITLE: Record<Show, string> = { money: 'Money', profile: 'Your profile', visitors: 'Where visitors go' };

export default function InsightsScreen() {
  const t = useTheme();
  const open = useOpenHref();
  const params = useLocalSearchParams<{ show?: string }>();
  const show: Show = params.show === 'profile' || params.show === 'visitors' ? params.show : 'money';
  const { data, error, loading, refreshing, refresh } = useFetch<HomeData>(loadHomeData, { cacheKey: HOME_CACHE_KEY });
  const home = data?.home;
  const isCreator = home?.role === 'influencer';

  const body = () => {
    if (!home) return null;
    if (show === 'money') {
      const m = moneySummary(data);
      return (
        <>
          {m.any ? (
            <HomeMoneyCard months={m.months} isCreator={isCreator} settled={m.settled} pending={m.pending} inProgress={m.inProgress} />
          ) : (
            <EmptyState art={ART.coin} title="No payments yet" body={isCreator ? 'Money from your projects shows up here.' : 'What you pay creators shows up here.'} />
          )}
          <Button label="See your projects" variant="secondary" onPress={() => open('/projects')} />
        </>
      );
    }
    if (show === 'visitors') {
      const r = home.reach;
      return r && r.clicks > 0 ? (
        <HomeVisitors clicks={r.clicks} people={r.people} days={r.window_days} channels={r.channels} />
      ) : (
        <EmptyState
          art={ART.search}
          title="No link taps yet"
          body="When someone opens a link on your public profile, you see here which one."
          actionLabel="See your profile"
          onAction={() => open('/profile')}
        />
      );
    }
    const a = home.attention;
    const c = home.counts;
    const funnel = home.analytics?.funnel;
    const facts: InsightFact[] = isCreator
      ? [
          ...(a?.business_viewers != null ? [{ key: 'brands', label: 'Brands looked', value: a.business_viewers, onPress: () => open('/profile-viewers') }] : []),
          {
            key: 'requests', label: 'Requests', value: funnel?.received ?? 0,
            note: funnel?.accept_rate != null ? `${funnel.accept_rate}% accepted` : undefined,
            onPress: () => open('/requests'),
          },
          { key: 'completed', label: 'Completed', value: c.completed, onPress: () => open('/projects') },
        ]
      : [
          { key: 'awaiting', label: 'Awaiting reply', value: c.awaiting_them, onPress: () => open('/requests') },
          { key: 'active', label: 'Active', value: c.ongoing, onPress: () => open('/projects') },
          { key: 'completed', label: 'Completed', value: c.completed, onPress: () => open('/projects') },
        ];
    return (
      <>
        <HomeInsights
          views={a ? { total: a.profile_views, prior: a.profile_views_prior, deltaPct: a.profile_views_delta_pct, days: a.window_days, series: home.series?.profile_views ?? null } : null}
          facts={facts}
          emptyViews={isCreator ? 'Share your profile link to get seen.' : 'Creators check your page before replying.'}
        />
        <View style={{ gap: 10 }}>
          {isCreator ? <Button label="Who viewed your profile" onPress={() => open('/profile-viewers')} /> : null}
          <Button label="See your profile" variant="secondary" onPress={() => open('/profile')} />
        </View>
      </>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.color.surfaceCard }}>
      <Stack.Screen options={{ title: TITLE[show] }} />
      <ScreenScroll refreshing={refreshing} onRefresh={refresh} contentContainerStyle={{ gap: t.spacing.xl, paddingTop: t.spacing.md }}>
        {loading ? <SkeletonCard /> : error && !home ? <ErrorState message={error} onRetry={refresh} /> : body()}
      </ScreenScroll>
    </View>
  );
}
