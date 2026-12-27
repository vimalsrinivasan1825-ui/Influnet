/** What brands said about a creator: the score, and each rating as a card. */
import { View } from 'react-native';
import { Star } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { Avatar, Card, Txt } from '@/components/ui';

export interface BrandRating {
  id: string;
  rating: number;
  comment: string | null;
  reviewerName: string;
  createdAt?: string | null;
}

/** Stars are gold everywhere people have seen a rating before. */
const GOLD = '#F2A60D';

export function Stars({ value, size = 15 }: { value: number; size?: number }) {
  const t = useTheme();
  return (
    <View accessible accessibilityLabel={`${value} out of 5`} style={{ flexDirection: 'row', gap: 2 }}>
      {[1, 2, 3, 4, 5].map((n) => {
        const on = n <= Math.round(value);
        return <Star key={n} size={size} color={on ? GOLD : t.color.hairlineStrong} fill={on ? GOLD : t.color.hairlineStrong} />;
      })}
    </View>
  );
}

/** `spread` is how many gave 5, 4, 3, 2 and 1. Leave it out unless every rating is loaded. */
export function RatingSummary({ average, count, spread }: { average: number | null; count: number; spread?: number[] }) {
  const t = useTheme();
  return (
    <Card style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.lg }}>
      <Txt style={{ fontSize: 48, lineHeight: 54, fontWeight: '800', letterSpacing: -2, fontVariant: ['tabular-nums'] }}>
        {average != null ? average.toFixed(1) : '—'}
      </Txt>
      {spread ? (
        <View style={{ flex: 1, gap: 5 }}>
          {spread.map((n, i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Txt variant="caption" tone="muted" style={{ width: 10, fontVariant: ['tabular-nums'] }}>{5 - i}</Txt>
              <View style={{ flex: 1, height: 7, borderRadius: 4, backgroundColor: t.color.surfaceMuted, overflow: 'hidden' }}>
                <View style={{ width: `${count ? (n / count) * 100 : 0}%`, height: '100%', borderRadius: 4, backgroundColor: GOLD }} />
              </View>
              <Txt variant="caption" tone="muted" style={{ width: 22, textAlign: 'right', fontVariant: ['tabular-nums'] }}>{n}</Txt>
            </View>
          ))}
        </View>
      ) : (
        <View style={{ flex: 1, gap: 5 }}>
          <Stars value={average ?? 0} size={21} />
          <Txt variant="footnote" tone="muted">
            From {count} {count === 1 ? 'brand' : 'brand ratings'}
          </Txt>
        </View>
      )}
    </Card>
  );
}

export function RatingCard({ rating, lines }: { rating: BrandRating; lines?: number }) {
  const t = useTheme();
  const when = rating.createdAt
    ? new Date(rating.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : null;
  return (
    <Card style={{ gap: t.spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
        <Avatar name={rating.reviewerName} size={42} />
        <View style={{ flex: 1, gap: 1 }}>
          <Txt variant="bodyStrong" numberOfLines={1}>{rating.reviewerName}</Txt>
          {when ? <Txt variant="caption" tone="muted">{when}</Txt> : null}
        </View>
        <Stars value={rating.rating} />
      </View>
      {rating.comment ? <Txt variant="callout" tone="soft" numberOfLines={lines}>{rating.comment}</Txt> : null}
    </Card>
  );
}
