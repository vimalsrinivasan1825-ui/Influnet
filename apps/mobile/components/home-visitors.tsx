/**
 * Where people go from the creator's public profile: two totals across the top,
 * then one ruled row per place, with its share of all the taps.
 */
import { View } from 'react-native';
import { useTheme } from '@/lib/theme';
import { formatCount } from '@/lib/format';
import { PlatformMark, platformLabel } from '@/components/platform-mark';
import { Txt } from '@/components/ui';

export function HomeVisitors({ clicks, people, days, channels }: {
  clicks: number;
  people: number;
  days: number;
  channels: { link_type: string; clicks: number }[];
}) {
  const t = useTheme();
  const rows = channels.filter((c) => c.clicks > 0).sort((a, b) => b.clicks - a.clicks);
  const totals = [
    { label: clicks === 1 ? 'link tap' : 'link taps', value: clicks },
    { label: people === 1 ? 'person' : 'people', value: people },
  ];
  return (
    <View style={[{ backgroundColor: t.color.surfaceCard, borderRadius: t.radii.xl, paddingHorizontal: 18, paddingVertical: 18 }, t.shadows.card]}>
      <View style={{ flexDirection: 'row' }}>
        {totals.map((f, i) => (
          <View
            key={f.label}
            accessible
            accessibilityLabel={`${f.value} ${f.label} in the last ${days} days`}
            style={{ flex: 1, paddingLeft: i ? 18 : 0, borderLeftWidth: i ? 1 : 0, borderLeftColor: t.color.hairline }}
          >
            <Txt variant="title1" style={{ fontVariant: ['tabular-nums'] }}>{formatCount(f.value)}</Txt>
            <Txt variant="footnote" tone="muted">{f.label}</Txt>
          </View>
        ))}
      </View>
      {rows.map((c) => {
        const share = Math.round((c.clicks / Math.max(clicks, 1)) * 100);
        const label = platformLabel(c.link_type);
        return (
          <View
            key={c.link_type}
            accessible
            accessibilityLabel={`${label}: ${c.clicks} taps, ${share}%`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 16, paddingTop: 16, borderTopWidth: 1, borderTopColor: t.color.hairline }}
          >
            <PlatformMark platform={c.link_type} size={34} />
            <View style={{ flex: 1, gap: 7 }}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                <Txt variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>{label}</Txt>
                <Txt variant="footnote" tone="muted" style={{ fontVariant: ['tabular-nums'] }}>{share}%</Txt>
                <Txt variant="bodyStrong" style={{ minWidth: 34, textAlign: 'right', fontVariant: ['tabular-nums'] }}>{formatCount(c.clicks)}</Txt>
              </View>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: t.color.surfaceMuted }}>
                <View style={{ width: `${Math.max(share, 3)}%`, height: 6, borderRadius: 3, backgroundColor: t.color.brand }} />
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
}
