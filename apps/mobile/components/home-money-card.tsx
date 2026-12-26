/**
 * Six months of money as bars, and what is still to come. The figure for this
 * month stands above it, in the page's hero (app/insights.tsx).
 *
 * Honesty rule carried over: until a payment has actually settled through
 * Influnet the series is agreed deal value, and the card says "agreed" rather
 * than "earned".
 */
import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '@/lib/theme';
import { SUBJECT } from '@/lib/home-art';
import { formatCompactCurrency, formatCurrency } from '@/lib/format';
import { Txt, type TrendPoint } from '@/components/ui';

const PLOT = 130;

export function HomeMoneyCard({
  months,
  isCreator,
  settled,
  pending,
  inProgress,
}: {
  /** Six calendar months, oldest first; the last is the current month. */
  months: TrendPoint[];
  isCreator: boolean;
  /** False until any payment has settled — the series is then agreed value. */
  settled: boolean;
  /** Money a real order exists for that nobody has paid yet. */
  pending: number;
  /** Agreed value of the projects still running. */
  inProgress: number;
}) {
  const t = useTheme();
  const max = Math.max(...months.map((m) => m.value), 0);
  const hasTrend = max > 0;
  const facts = [
    pending > 0
      ? { key: 'pending', value: pending, label: isCreator ? 'Awaiting payment' : 'Due to pay' }
      : null,
    hasTrend && inProgress > 0
      ? { key: 'progress', value: inProgress, label: 'In active projects' }
      : null,
  ].filter((f) => f !== null);

  return (
    <View style={[{ backgroundColor: t.color.surfaceCard, borderRadius: t.radii.xl, padding: 22 }, t.shadows.card]}>
      {hasTrend ? (
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
          {months.map((m, i) => {
            const isCurrent = i === months.length - 1;
            return (
              <View
                key={`${m.label}-${i}`}
                accessible
                accessibilityLabel={`${m.label}: ${formatCompactCurrency(m.value)}`}
                style={{ flex: 1, gap: 8 }}
              >
                <Txt variant="caption" center numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ marginBottom: -4, marginHorizontal: -5, color: isCurrent ? t.color.content : t.color.contentMuted }}>
                  {m.value > 0 ? formatCompactCurrency(m.value) : ''}
                </Txt>
                <View style={{ height: PLOT, justifyContent: 'flex-end' }}>
                  <GrowBar
                    height={m.value > 0 ? Math.max((m.value / max) * PLOT, 8) : 4}
                    color={isCurrent ? SUBJECT.money : '#dcdce2'}
                    delay={i * 50}
                  />
                </View>
                <Txt
                  variant="caption"
                  center
                  numberOfLines={1}
                  style={{ color: isCurrent ? t.color.content : t.color.contentMuted }}
                >
                  {m.label}
                </Txt>
              </View>
            );
          })}
        </View>
      ) : null}

      {facts.length > 0 ? (
        <View
          style={{
            flexDirection: 'row',
            gap: 20,
            marginTop: hasTrend ? 20 : 0,
            paddingTop: hasTrend ? 16 : 0,
            borderTopWidth: hasTrend ? 1 : 0,
            borderTopColor: t.color.hairline,
          }}
        >
          {facts.map((f) => (
            <View key={f.key} style={{ flex: 1, gap: 1 }}>
              <Txt
                variant="title2"
                numberOfLines={1}
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {formatCurrency(f.value)}
              </Txt>
              <Txt variant="caption" numberOfLines={1} style={{ color: t.color.contentMuted }}>
                {f.label}
              </Txt>
            </View>
          ))}
        </View>
      ) : null}

      {!settled ? (
        <Txt variant="caption" style={{ color: t.color.contentMuted, marginTop: 16, fontWeight: '500' }}>
          Agreed deal value. No payment has gone through Influnet yet.
        </Txt>
      ) : null}
    </View>
  );
}

function GrowBar({ height, color, delay }: { height: number; color: string; delay: number }) {
  const reduced = useReducedMotion();
  const h = useSharedValue(reduced ? height : 0);
  useEffect(() => {
    h.value = reduced
      ? height
      : withDelay(delay, withTiming(height, { duration: 700, easing: Easing.out(Easing.cubic) }));
  }, [h, height, delay, reduced]);
  const style = useAnimatedStyle(() => ({ height: h.value }));
  return <Animated.View style={[{ borderRadius: 7, backgroundColor: color }, style]} />;
}
