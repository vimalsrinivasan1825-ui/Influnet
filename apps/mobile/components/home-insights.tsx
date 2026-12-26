/**
 * How the profile is doing: thirty days of views as a chart, then two or three
 * plain numbers in a row. The total stands above it, in the page's hero.
 */
import { Pressable, View } from 'react-native';
import { metricState } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { SUBJECT } from '@/lib/home-art';
import { formatCount } from '@/lib/format';
import { MicroBars, Sparkline, Txt } from '@/components/ui';

export interface InsightFact {
  key: string;
  label: string;
  value: number;
  /** A second, quieter line: "71% accepted". */
  note?: string;
  onPress?: () => void;
}

export function HomeInsights({
  views,
  facts,
}: {
  /** Null when the view table could not be read — not the same as no views. */
  views: { total: number; prior: number; days: number; series: number[] | null } | null;
  facts: InsightFact[];
}) {
  const t = useTheme();
  const verdict = metricState({ total: views?.total ?? null, series: views?.series, lifetime: views?.prior });

  const chart = views?.series && verdict.showSeries && verdict.state !== 'dormant' ? views.series : null;

  return (
    <View style={[{ gap: 20, backgroundColor: t.color.surfaceCard, borderRadius: t.radii.xl, padding: 18 }, t.shadows.card]}>
      {chart && views ? (
        <View style={{ gap: 8 }}>
          {/* A handful of active days gets bars: a curve would invent the days
              between them. */}
          {verdict.state === 'warming' ? (
            <MicroBars data={chart} color={SUBJECT.profile} height={120} />
          ) : (
            <Sparkline data={chart} color={SUBJECT.profile} height={120} />
          )}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Txt variant="caption" tone="muted">{views.days} days ago</Txt>
            <Txt variant="caption" tone="muted">Today</Txt>
          </View>
        </View>
      ) : null}

      {facts.length > 0 ? (
        <View style={{ flexDirection: 'row', borderTopWidth: chart ? 1 : 0, borderTopColor: t.color.hairline, paddingTop: chart ? 18 : 0 }}>
          {facts.map((f, i) => (
            <Pressable
              key={f.key}
              onPress={f.onPress}
              disabled={!f.onPress}
              accessibilityRole={f.onPress ? 'button' : 'text'}
              accessibilityLabel={`${f.label}: ${f.value}${f.note ? `, ${f.note}` : ''}`}
              style={({ pressed }) => ({
                flex: 1,
                gap: 1,
                paddingLeft: i > 0 ? 14 : 0,
                borderLeftWidth: i > 0 ? 1 : 0,
                borderLeftColor: t.color.hairline,
                opacity: pressed ? 0.5 : 1,
              })}
            >
              <Txt variant="title2" style={{ fontVariant: ['tabular-nums'] }}>
                {formatCount(f.value)}
              </Txt>
              <Txt variant="footnote" tone="soft" numberOfLines={1}>
                {f.label}
              </Txt>
              {f.note ? (
                <Txt variant="caption" tone="muted" numberOfLines={1} style={{ fontWeight: '500' }}>
                  {f.note}
                </Txt>
              ) : null}
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}
