/**
 * Where people go from the creator's public profile: one ruled row per place,
 * with its share of all the taps. The totals stand above it, in the page's hero.
 */
import { View } from 'react-native';
import { useTheme } from '@/lib/theme';
import { SUBJECT } from '@/lib/home-art';
import { formatCount } from '@/lib/format';
import { PlatformMark, platformLabel } from '@/components/platform-mark';
import { Txt } from '@/components/ui';

export function HomeVisitors({ clicks, channels }: {
  clicks: number;
  channels: { link_type: string; clicks: number }[];
}) {
  const t = useTheme();
  const rows = channels.filter((c) => c.clicks > 0).sort((a, b) => b.clicks - a.clicks);
  return (
    <View style={[{ backgroundColor: t.color.surfaceCard, borderRadius: t.radii.xl, paddingHorizontal: 18, paddingVertical: 18 }, t.shadows.card]}>
      {rows.map((c, i) => {
        const share = Math.round((c.clicks / Math.max(clicks, 1)) * 100);
        const label = platformLabel(c.link_type);
        return (
          <View
            key={c.link_type}
            accessible
            accessibilityLabel={`${label}: ${c.clicks} taps, ${share}%`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: i ? 16 : 0, paddingTop: i ? 16 : 0, borderTopWidth: i ? 1 : 0, borderTopColor: t.color.hairline }}
          >
            <PlatformMark platform={c.link_type} size={40} />
            <View style={{ flex: 1, gap: 7 }}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                <Txt variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>{label}</Txt>
                <Txt variant="footnote" tone="muted" style={{ fontVariant: ['tabular-nums'] }}>{share}%</Txt>
                <Txt variant="bodyStrong" style={{ minWidth: 34, textAlign: 'right', fontVariant: ['tabular-nums'] }}>{formatCount(c.clicks)}</Txt>
              </View>
              <View style={{ height: 9, borderRadius: 5, backgroundColor: t.color.surfaceMuted }}>
                <View style={{ width: `${Math.max(share, 3)}%`, height: 9, borderRadius: 5, backgroundColor: SUBJECT.visitors }} />
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
}
