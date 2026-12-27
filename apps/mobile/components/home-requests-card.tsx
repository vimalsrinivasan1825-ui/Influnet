/**
 * What became of the requests brands sent. All four parts always show, 0
 * included, so a creator knows what this card will tell them (owner, 2026-12-27).
 * One that could not be read shows a dash, never a made-up 0.
 */
import { View } from 'react-native';
import { Image } from 'expo-image';
import { HOME_ART } from '@/lib/home-art';
import { useTheme } from '@/lib/theme';
import { PressableScale, Txt } from '@/components/ui';

export interface RequestCounts {
  received: number;
  accepted: number;
  /** No answer yet, read or not. */
  waiting?: number | null;
  on_hold?: number | null;
  not_opened?: number | null;
  declined?: number | null;
}

export function HomeRequestsCard({ counts, onPress }: { counts: RequestCounts; onPress: () => void }) {
  const t = useTheme();
  const parts = [
    { label: 'Accepted', value: counts.accepted, dot: '#12A150' },
    { label: 'On hold', value: counts.on_hold, dot: '#E89B0C' },
    { label: 'Unread', value: counts.not_opened, dot: '#2F6BFF' },
    { label: 'Declined', value: counts.declined, dot: t.color.contentMuted },
  ];
  const any = counts.received > 0;

  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={any ? `Requests: ${counts.received} received. ${parts.map((p) => `${p.label} ${p.value ?? 'not known'}`).join(', ')}` : 'Requests: none yet'}
    >
      <View style={[{ padding: 18, gap: 14, borderRadius: t.radii.xl, backgroundColor: t.color.surfaceCard }, t.shadows.card]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ flex: 1, gap: 1 }}>
            <Txt variant="callout" tone="soft" style={{ fontWeight: '700' }}>Requests from brands</Txt>
            <Txt numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={{ fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.9 }}>
              {any ? `${counts.received} received` : 'None yet'}
            </Txt>
            {!any ? <Txt variant="footnote" tone="muted">Share your link so brands can find you</Txt>
              : counts.waiting ? <Txt variant="footnote" tone="muted">{counts.waiting} waiting for your answer</Txt> : null}
          </View>
          <Image source={HOME_ART.requests} contentFit="contain" accessible={false} style={{ width: 68, height: 68 }} />
        </View>
          <View style={{ flexDirection: 'row', gap: 6, borderTopWidth: 1, borderTopColor: t.color.hairline, paddingTop: 14 }}>
            {parts.map((p) => (
              <View key={p.label} style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: p.dot }} />
                  <Txt variant="title3" style={{ fontVariant: ['tabular-nums'] }}>{p.value ?? '–'}</Txt>
                </View>
                <Txt variant="caption" tone="soft" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{p.label}</Txt>
              </View>
            ))}
          </View>
      </View>
    </PressableScale>
  );
}
