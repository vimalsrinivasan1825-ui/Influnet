/** Every star and why it was given, newest first. One the team took back stays
 *  listed: a total that quietly drops looks like a bug. */
import { useState } from 'react';
import { View } from 'react-native';
import { format } from 'date-fns';
import { starReason, STARS_NOTE, type StarRow } from '@influnet/core';
import { endpoints } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import { useFetch } from '@/lib/use-fetch';
import { Button, EmptyState, ErrorState, ScreenScroll, SkeletonCard, Txt } from '@/components/ui';

type Page = { stars: StarRow[]; total: number };

export default function StarsScreen() {
  const t = useTheme();
  const { data, setData, error, loading, refreshing, refresh } = useFetch<Page>(() => endpoints.levelUpStars<Page>(), { cacheKey: 'level-stars' });
  const [more, setMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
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
      <ScreenScroll refreshing={refreshing} onRefresh={refresh}>
        {loading ? (
          <SkeletonCard />
        ) : error ? (
          <ErrorState message={error} onRetry={refresh} />
        ) : !stars.length ? (
          <EmptyState title="No stars yet" body="Open the app each day and reply to brands to start collecting." />
        ) : (
          <View>
            {stars.map((s, i) => {
              const day = s.earned_at ? format(new Date(s.earned_at), 'd MMM yyyy') : '';
              const newDay = i === 0 || day !== format(new Date(stars[i - 1].earned_at ?? 0), 'd MMM yyyy');
              const gone = !!s.revoked_at;
              return (
                <View key={s.id}>
                  {newDay ? <Txt variant="footnote" tone="muted" style={{ marginTop: i ? t.spacing.xl : t.spacing.sm, marginBottom: 4, fontWeight: '700' }}>{day}</Txt> : null}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: t.color.hairline }}>
                    <View style={{ flex: 1 }}>
                      <Txt variant="body" tone={gone ? 'muted' : 'default'}>{starReason(s)}</Txt>
                      {gone ? <Txt variant="footnote" tone="muted">Taken back by the Influnet team</Txt> : null}
                    </View>
                    <Txt variant="bodyStrong" tone={gone ? 'muted' : 'default'} style={gone ? { textDecorationLine: 'line-through' } : undefined}>+{s.points}</Txt>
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
      </ScreenScroll>
    </View>
  );
}
