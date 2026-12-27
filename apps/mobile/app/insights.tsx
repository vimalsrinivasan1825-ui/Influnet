/**
 * The full picture behind one of Home's data cards: money, profile views, or
 * where visitors go. A large scene and the figure first, then the charts. It
 * reads what Home already loaded, so it opens at once.
 */
import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { useOpenHref } from '@/lib/open-href';
import { useFetch } from '@/lib/use-fetch';
import { formatCount, formatCurrency } from '@/lib/format';
import { HOME_CACHE_KEY, loadHomeData } from '@/lib/home-data';
import { moneySummary, type HomeData } from '@/lib/home-model';
import { RoundButton } from '@/components/detail-screen';
import { HomeMoneyCard } from '@/components/home-money-card';
import { HomeInsights, type InsightFact } from '@/components/home-insights';
import { HomeVisitors } from '@/components/home-visitors';
import { InsightHero } from '@/components/insight-hero';
import { Appear, Button, ErrorState, ScreenScroll, SkeletonCard, Txt } from '@/components/ui';

type Show = 'money' | 'profile' | 'visitors';
const TITLE: Record<Show, string> = { money: 'Money', profile: 'Your profile', visitors: 'Where visitors go' };

export default function InsightsScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const open = useOpenHref();
  const params = useLocalSearchParams<{ show?: string }>();
  const show: Show = params.show === 'profile' || params.show === 'visitors' ? params.show : 'money';
  const { data, error, loading, refreshing, refresh } = useFetch<HomeData>(loadHomeData, { cacheKey: HOME_CACHE_KEY });
  const [past, setPast] = useState(false);
  const home = data?.home;
  const isCreator = home?.role === 'influencer';
  const top = insets.top + 40;

  const page = () => {
    if (!home) return null;
    if (show === 'money') {
      const m = moneySummary(data);
      const now = m.months[m.months.length - 1];
      const before = m.months[m.months.length - 2];
      const trend = m.months.some((x) => x.value > 0);
      const change = trend ? (now?.value ?? 0) - (before?.value ?? 0) : 0;
      const verb = m.settled ? (isCreator ? 'Earned' : 'Spent') : isCreator ? 'Agreed' : 'Committed';
      return {
        hero: (
          <InsightHero
            scene="money"
            top={top}
            label={trend ? `${verb} in ${now?.label ?? 'this month'}` : m.any ? 'In active projects' : TITLE.money}
            value={trend ? (now?.value ?? 0) : m.inProgress}
            format={formatCurrency}
            title={m.any ? undefined : 'No payments yet'}
            note={
              !m.any
                ? isCreator ? 'Money from your projects shows up here.' : 'What you pay creators shows up here.'
                : trend && before
                  ? change === 0 ? `Same as ${before.label}` : `${formatCurrency(Math.abs(change))} ${change > 0 ? 'more' : 'less'} than ${before.label}`
                  : undefined
            }
          />
        ),
        body: (
          <>
            {m.any ? <HomeMoneyCard months={m.months} isCreator={isCreator} settled={m.settled} pending={m.pending} inProgress={m.inProgress} /> : null}
            <Button label="See your projects" onPress={() => open('/projects')} />
          </>
        ),
      };
    }
    if (show === 'visitors') {
      const r = home.reach;
      const some = !!r && r.clicks > 0;
      return {
        hero: (
          <InsightHero
            scene="visitors"
            top={top}
            label={some ? 'Link taps' : TITLE.visitors}
            value={r?.clicks ?? 0}
            format={formatCount}
            title={some ? undefined : 'No link taps yet'}
            note={some ? `From ${formatCount(r.people)} ${r.people === 1 ? 'person' : 'people'} in ${r.window_days} days` : 'When someone opens a link on your public profile, you see here which one.'}
          />
        ),
        body: (
          <>
            {some ? <HomeVisitors clicks={r.clicks} channels={r.channels} /> : null}
            <Button label="See your profile" onPress={() => open('/profile')} />
          </>
        ),
      };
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
    const delta = a?.profile_views_delta_pct;
    return {
      hero: (
        <InsightHero
          scene="profile"
          top={top}
          label={a?.profile_views ? `Profile views, last ${a.window_days} days` : isCreator ? TITLE.profile : 'Your page'}
          value={a?.profile_views ?? 0}
          format={formatCount}
          title={a?.profile_views ? undefined : 'No views yet'}
          note={
            !a?.profile_views
              ? isCreator ? 'Share your link. Everyone who opens it is counted.' : 'Creators check your page before replying.'
              : delta ? `${delta > 0 ? 'Up' : 'Down'} ${Math.abs(delta)}% on the month before` : undefined
          }
        />
      ),
      body: (
        <>
          <HomeInsights
            views={a ? { total: a.profile_views, prior: a.profile_views_prior, days: a.window_days, series: home.series?.profile_views ?? null } : null}
            facts={facts}
          />
          <View style={{ gap: 10 }}>
            {isCreator ? <Button label="See who and where from" onPress={() => open('/profile-viewers')} /> : null}
            <Button label="See your profile" variant={isCreator ? 'secondary' : 'primary'} onPress={() => open('/profile')} />
          </View>
        </>
      ),
    };
  };
  const shown = page();

  return (
    <View style={{ flex: 1, backgroundColor: t.color.surfaceCard }}>
      <ScreenScroll
        padded={false}
        refreshing={refreshing}
        onRefresh={refresh}
        onScroll={(e) => {
          const next = e.nativeEvent.contentOffset.y > 240;
          if (next !== past) setPast(next);
        }}
      >
        {shown ? (
          <>
            {shown.hero}
            <Appear index={2} style={{ paddingHorizontal: t.spacing.screen, gap: t.spacing.xl }}>{shown.body}</Appear>
          </>
        ) : (
          <View style={{ paddingTop: top + 30, paddingHorizontal: t.spacing.screen }}>
            {loading || !error ? <SkeletonCard /> : <ErrorState message={error} onRetry={refresh} />}
          </View>
        )}
      </ScreenScroll>

      {/* As on Your level: a white bar once the picture has scrolled away. */}
      <View
        pointerEvents="box-none"
        style={{
          position: 'absolute', top: 0, left: 0, right: 0, paddingTop: insets.top + 6, paddingBottom: 8, paddingHorizontal: 16,
          flexDirection: 'row', alignItems: 'center', gap: 10,
          backgroundColor: past ? t.color.surfaceCard : 'transparent',
          borderBottomWidth: 1, borderBottomColor: past ? t.color.hairline : 'transparent',
        }}
      >
        <RoundButton label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))}>
          <ChevronLeft size={22} color={t.color.content} />
        </RoundButton>
        <View pointerEvents="none" style={{ flex: 1 }}>
          {past ? <Txt variant="title3" center numberOfLines={1}>{TITLE[show]}</Txt> : null}
        </View>
        <View style={{ width: 44 }} />
      </View>
    </View>
  );
}
