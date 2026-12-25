/**
 * How the profile is doing: profile views as a real chart, then two or three
 * plain numbers in a row.
 *
 * This was a grid of six tinted tiles, each with its own icon, colour and
 * sparkline — six equal answers to a question nobody asked. Views is the one
 * series with a shape worth reading, so it gets the width; the rest are totals,
 * and a total is a number, not a card.
 */
import { Pressable, View } from 'react-native';
import { metricState } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { formatCount } from '@/lib/format';
import { MicroBars, Sparkline, Txt, useCountUp } from '@/components/ui';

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
  emptyViews,
}: {
  /** Null when the view table could not be read — not the same as no views. */
  views: { total: number; prior: number; deltaPct: number | null; days: number; series: number[] | null } | null;
  facts: InsightFact[];
  /** What to do about having no views at all. */
  emptyViews: string;
}) {
  const t = useTheme();
  const shown = useCountUp(views?.total ?? 0);
  const verdict = metricState({ total: views?.total ?? null, series: views?.series, lifetime: views?.prior });

  return (
    <View style={[{ gap: 20, backgroundColor: t.color.surfaceCard, borderRadius: t.radii.xl, padding: 18 }, t.shadows.card]}>
      {views ? (
        verdict.state === 'dormant' ? (
          <View style={{ gap: 2 }}>
            <Txt variant="bodyStrong">No profile views yet</Txt>
            <Txt variant="footnote" tone="muted">
              {emptyViews}
            </Txt>
          </View>
        ) : (
          <View style={{ gap: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
              <View>
                <Txt
                  accessibilityLabel={`${views.total} profile views in the last ${views.days} days`}
                  style={{ fontSize: 34, lineHeight: 40, fontWeight: '800', letterSpacing: -1.1, fontVariant: ['tabular-nums'] }}
                >
                  {formatCount(shown)}
                </Txt>
                <Txt variant="footnote" tone="muted">
                  Profile views, last {views.days} days
                </Txt>
              </View>
              {views.deltaPct != null && verdict.showDelta ? (
                <Txt
                  variant="footnote"
                  style={{ fontWeight: '700', color: views.deltaPct >= 0 ? t.color.ok : t.color.danger, paddingBottom: 1 }}
                >
                  {views.deltaPct >= 0 ? 'Up' : 'Down'} {Math.abs(views.deltaPct)}%
                </Txt>
              ) : verdict.state === 'paused' && views.prior > 0 ? (
                <Txt variant="footnote" tone="muted" style={{ paddingBottom: 1 }}>
                  {formatCount(views.prior)} the month before
                </Txt>
              ) : null}
            </View>
            {views.series && verdict.showSeries ? (
              // A handful of active days gets bars: a curve would invent the
              // days between them.
              verdict.state === 'warming' ? (
                <MicroBars data={views.series} color={t.color.brand} height={72} />
              ) : (
                <Sparkline data={views.series} color={t.color.brand} height={72} />
              )
            ) : null}
          </View>
        )
      ) : null}

      {facts.length > 0 ? (
        <View style={{ flexDirection: 'row', borderTopWidth: views ? 1 : 0, borderTopColor: t.color.hairline, paddingTop: views ? 18 : 0 }}>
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
