/** Every star and why it was given, newest first. One the team took back stays
 *  listed: a total that quietly drops looks like a bug. */
import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { format, isToday, isYesterday } from 'date-fns';
import { ChevronLeft } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { starReason, STAR_TINT, STARS_NOTE, type StarRow } from '@influnet/core';
import { endpoints } from '@/lib/api';
import { useLevelUp } from '@/lib/level-up';
import { STAR_ICON } from '@/lib/level-up-art';
import { useTheme } from '@/lib/theme';
import { useFetch } from '@/lib/use-fetch';
import { RoundButton } from '@/components/detail-screen';
import { Medal } from '@/components/level-up/medal';
import { TintGround } from '@/components/level-up/tint-ground';
import { Button, EmptyState, ErrorState, ScreenScroll, SkeletonCard, Txt, useCountUp } from '@/components/ui';

type Page = { stars: StarRow[]; total: number };

const dayOf = (at?: string) => {
  if (!at) return '';
  const d = new Date(at);
  return isToday(d) ? 'Today' : isYesterday(d) ? 'Yesterday' : format(d, 'd MMMM yyyy');
};

export default function StarsScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const totals = useLevelUp((s) => s.levelUp?.stars);
  const count = useCountUp(totals?.total ?? 0, 900);
  const { data, setData, error, loading, refreshing, refresh } = useFetch<Page>(() => endpoints.levelUpStars<Page>(), { cacheKey: 'level-stars' });
  const [more, setMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const [past, setPast] = useState(false);
  const stars = data?.stars ?? [];

  async function loadMore() {
    setMore(true);
    setMoreError(null);
    const res = await endpoints.levelUpStars<Page>(stars.length);
    setMore(false);
    if (!res.ok || !res.data) return setMoreError(res.error ?? 'Could not load more');
    const page = res.data;
    // A star earned since the first page shifts everything down by one.
    setData((prev) => {
      const seen = new Set((prev?.stars ?? []).map((s) => s.id));
      return { total: page.total, stars: [...(prev?.stars ?? []), ...page.stars.filter((s) => !seen.has(s.id))] };
    });
  }

  return (
    <View style={{ flex: 1, backgroundColor: t.color.surfaceCard }}>
      <ScreenScroll
        padded={false}
        refreshing={refreshing}
        onRefresh={refresh}
        onScroll={(e) => {
          const next = e.nativeEvent.contentOffset.y > 170;
          if (next !== past) setPast(next);
        }}
      >
        <View style={{ paddingTop: insets.top + 30, paddingBottom: 38, alignItems: 'center' }}>
          <TintGround tint={STAR_TINT} curve={26} glow={{ x: 0.5, y: 0.45 }} />
          <Medal star size={148} alive spins />
          {totals ? (
            <>
              <Txt variant="display" accessibilityRole="header" style={{ fontVariant: ['tabular-nums'] }}>
                {count.toLocaleString('en-IN')} {totals.total === 1 ? 'star' : 'stars'}
              </Txt>
              <Txt variant="body" tone="soft">{totals.this_month} this month</Txt>
            </>
          ) : (
            <Txt variant="display" accessibilityRole="header">Your stars</Txt>
          )}
        </View>

        <View style={{ paddingHorizontal: t.spacing.screen }}>
          {loading ? (
            <SkeletonCard />
          ) : error ? (
            <ErrorState message={error} onRetry={refresh} />
          ) : !stars.length ? (
            <EmptyState title="No stars yet" body="Open the app each day and reply to brands to start collecting." />
          ) : (
            <View>
              {stars.map((s, i) => {
                const day = dayOf(s.earned_at);
                const newDay = i === 0 || day !== dayOf(stars[i - 1].earned_at);
                const gone = !!s.revoked_at;
                const Icon = STAR_ICON[s.action];
                return (
                  <View key={s.id}>
                    {newDay ? <Txt variant="title3" style={{ marginTop: i ? t.spacing.xl : t.spacing.sm, marginBottom: 4 }}>{day}</Txt> : null}
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, paddingVertical: 10 }}>
                      <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.surface }}>
                        <Icon size={20} color={gone ? t.color.contentMuted : t.color.content} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Txt variant="body" tone={gone ? 'muted' : 'default'}>{starReason(s)}</Txt>
                        {gone ? <Txt variant="footnote" tone="muted">Taken back by the Influnet team</Txt> : null}
                      </View>
                      <Txt variant="bodyStrong" tone={gone ? 'muted' : 'default'} style={gone ? { textDecorationLine: 'line-through' } : undefined}>+{s.points}</Txt>
                      {gone ? null : <Medal star size={20} style={{ marginLeft: -6 }} />}
                    </View>
                  </View>
                );
              })}
              {stars.length < (data?.total ?? 0) ? (
                <View style={{ marginTop: t.spacing.lg, gap: 8 }}>
                  <Button label="Show more" variant="secondary" loading={more} onPress={() => void loadMore()} />
                  {moreError ? <Txt variant="footnote" tone="danger" center>{moreError}</Txt> : null}
                </View>
              ) : null}
              <Txt variant="footnote" tone="muted" center style={{ marginTop: t.spacing.xl }}>{STARS_NOTE}</Txt>
            </View>
          )}
        </View>
      </ScreenScroll>

      {/* As on Your level: a white bar once the star has scrolled away. */}
      <View
        pointerEvents="box-none"
        style={{
          position: 'absolute', top: 0, left: 0, right: 0, paddingTop: insets.top + 6, paddingBottom: 8, paddingHorizontal: 16,
          flexDirection: 'row', alignItems: 'center', gap: 10,
          backgroundColor: past ? t.color.surfaceCard : 'transparent',
          borderBottomWidth: 1, borderBottomColor: past ? t.color.hairline : 'transparent',
        }}
      >
        <RoundButton label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/level' as never))}>
          <ChevronLeft size={22} color={t.color.content} />
        </RoundButton>
        <View pointerEvents="none" style={{ flex: 1 }}>
          {past ? <Txt variant="title3" center numberOfLines={1}>Your stars</Txt> : null}
        </View>
        <View style={{ width: 44 }} />
      </View>
    </View>
  );
}
