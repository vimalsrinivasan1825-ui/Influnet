/**
 * People who opened the public link without an Influnet account: how many, from
 * which app, and when. They have no name to show, and the screen says so.
 */
import { View } from 'react-native';
import { Globe } from 'lucide-react-native';
import { visitSourceLabel, type LinkVisitSummary } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { SUBJECT } from '@/lib/home-art';
import { formatCount, timeAgo } from '@/lib/format';
import { NetworkIcon } from '@/components/social-icons';
import { Card, Txt } from '@/components/ui';

const LOGOS = new Set(['instagram', 'youtube', 'facebook', 'twitter', 'linkedin', 'threads', 'telegram', 'snapchat']);
const DEVICE: Record<string, string> = { phone: 'Phone', tablet: 'Tablet', computer: 'Computer' };
/** Enough to see who came today without burying the named viewers below. */
const RECENT = 5;

function SourceMark({ source, size }: { source: string; size: number }) {
  const t = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.surface }}>
      {LOGOS.has(source) ? <NetworkIcon network={source} size={size * 0.56} /> : <Globe size={size * 0.5} color={t.color.contentSoft} />}
    </View>
  );
}

export function LinkVisits({ visits }: { visits: LinkVisitSummary }) {
  const t = useTheme();
  const top = visits.sources.slice(0, 6);
  return (
    <View style={{ gap: t.spacing.md }}>
      <Card style={{ gap: 14 }}>
        <View style={{ gap: 2 }}>
          <Txt variant="title3">Where they came from</Txt>
          <Txt variant="caption" tone="muted">
            {`${formatCount(visits.guests)} ${visits.guests === 1 ? 'visitor' : 'visitors'} without an account, ${formatCount(visits.opens)} ${visits.opens === 1 ? 'view' : 'views'}`}
          </Txt>
        </View>
        {top.map((s) => {
          const share = Math.round((s.visitors / Math.max(visits.guests, 1)) * 100);
          return (
            <View key={s.source} accessible accessibilityLabel={`${visitSourceLabel(s.source)}: ${s.visitors}, ${share}%`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <SourceMark source={s.source} size={36} />
              <View style={{ flex: 1, gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                  <Txt variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>{visitSourceLabel(s.source)}</Txt>
                  <Txt variant="footnote" tone="muted">{share}%</Txt>
                  <Txt variant="bodyStrong" style={{ minWidth: 30, textAlign: 'right', fontVariant: ['tabular-nums'] }}>{formatCount(s.visitors)}</Txt>
                </View>
                <View style={{ height: 7, borderRadius: 4, backgroundColor: t.color.surfaceMuted }}>
                  <View style={{ width: `${Math.max(share, 3)}%`, height: 7, borderRadius: 4, backgroundColor: SUBJECT.profile }} />
                </View>
              </View>
            </View>
          );
        })}
      </Card>

      <Card style={{ gap: 12 }}>
        <View style={{ gap: 2 }}>
          <Txt variant="title3">Latest visitors without an account</Txt>
          <Txt variant="caption" tone="muted">They were not signed in, so we cannot know their name.</Txt>
        </View>
        {visits.recent.slice(0, RECENT).map((r, i) => (
          <View key={`${r.seen_at}-${i}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <SourceMark source={r.source} size={36} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt variant="bodyStrong" numberOfLines={1}>{r.source === 'direct' || r.source === 'unknown' ? 'Someone' : `Someone from ${visitSourceLabel(r.source)}`}</Txt>
              <Txt variant="caption" tone="muted" numberOfLines={1}>
                {[r.device ? DEVICE[r.device] : null, timeAgo(r.seen_at), r.opens > 1 ? `${r.opens} views` : null].filter(Boolean).join(' · ')}
              </Txt>
            </View>
          </View>
        ))}
      </Card>
    </View>
  );
}
