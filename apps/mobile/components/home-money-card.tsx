/**
 * Home's money: the one ink surface on the screen.
 *
 * One figure for the current month, its change against last month, six months
 * of bars, and what is still to come. It absorbed the separate "Pipeline value"
 * card, so Home has one place that talks about money rather than two that
 * disagreed at a glance.
 *
 * Honesty rule carried over: until a payment has actually settled through
 * Influnet the series is agreed deal value, and the card says "agreed" rather
 * than "earned".
 */
import { useEffect } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { liftShadow, useTheme } from '@/lib/theme';
import { formatCompactCurrency, formatCurrency } from '@/lib/format';
import { Txt, useCountUp, type TrendPoint } from '@/components/ui';

const COIN = require('../assets/home/coin.png');
const PLOT = 64;
const SOFT = 'rgba(255,255,255,0.64)';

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
  const current = months[months.length - 1];
  const previous = months[months.length - 2];

  // With no monthly history yet, the only true figure is what is in progress.
  const headline = hasTrend ? (current?.value ?? 0) : inProgress;
  const shown = useCountUp(headline, 900);
  const delta = hasTrend && current && previous ? current.value - previous.value : 0;

  const verb = settled ? (isCreator ? 'Earned' : 'Spent') : isCreator ? 'Agreed' : 'Committed';
  const label = hasTrend ? `${verb} in ${monthLong(current?.label)}` : 'In active projects';

  const facts = [
    pending > 0
      ? { key: 'pending', value: pending, label: isCreator ? 'Awaiting payment' : 'Due to pay' }
      : null,
    hasTrend && inProgress > 0
      ? { key: 'progress', value: inProgress, label: 'In active projects' }
      : null,
  ].filter((f) => f !== null);

  return (
    <View style={[{ backgroundColor: t.color.content, borderRadius: t.radii.xl, padding: 22 }, liftShadow('17,17,20', 2)]}>
      <Image
        source={COIN}
        contentFit="contain"
        accessible={false}
        style={{ position: 'absolute', top: 18, right: 18, width: 66, height: 74 }}
      />

      <View style={{ paddingRight: 84, gap: 4 }}>
        <Txt variant="footnote" style={{ color: SOFT, fontWeight: '600' }}>
          {label}
        </Txt>
        <Txt
          accessibilityLabel={formatCurrency(headline)}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
          style={{
            color: t.color.white,
            fontSize: 38,
            lineHeight: 44,
            fontWeight: '800',
            letterSpacing: -1.3,
            fontVariant: ['tabular-nums'],
          }}
        >
          {formatCurrency(shown)}
        </Txt>
        {hasTrend && previous ? (
          <Txt
            variant="footnote"
            // Brighter for earning more. Spending more is not good news.
            style={{ color: isCreator && delta > 0 ? t.color.white : SOFT, fontWeight: '600' }}
          >
            {delta === 0
              ? `Same as ${monthLong(previous.label)}`
              : `${formatCurrency(Math.abs(delta))} ${delta > 0 ? 'more' : 'less'} than ${monthLong(previous.label)}`}
          </Txt>
        ) : null}
      </View>

      {hasTrend ? (
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10, marginTop: 22 }}>
          {months.map((m, i) => {
            const isCurrent = i === months.length - 1;
            return (
              <View
                key={`${m.label}-${i}`}
                accessible
                accessibilityLabel={`${m.label}: ${formatCompactCurrency(m.value)}`}
                style={{ flex: 1, gap: 8 }}
              >
                <View style={{ height: PLOT, justifyContent: 'flex-end' }}>
                  <GrowBar
                    height={m.value > 0 ? Math.max((m.value / max) * PLOT, 8) : 4}
                    color={isCurrent ? t.color.brand2 : 'rgba(255,255,255,0.2)'}
                    delay={i * 50}
                  />
                </View>
                <Txt
                  variant="caption"
                  center
                  numberOfLines={1}
                  style={{ color: isCurrent ? t.color.white : SOFT }}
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
            marginTop: 20,
            paddingTop: 16,
            borderTopWidth: 1,
            borderTopColor: 'rgba(255,255,255,0.12)',
          }}
        >
          {facts.map((f) => (
            <View key={f.key} style={{ flex: 1, gap: 1 }}>
              <Txt
                variant="bodyStrong"
                numberOfLines={1}
                style={{ color: t.color.white, fontWeight: '700', fontVariant: ['tabular-nums'] }}
              >
                {formatCurrency(f.value)}
              </Txt>
              <Txt variant="caption" numberOfLines={1} style={{ color: SOFT }}>
                {f.label}
              </Txt>
            </View>
          ))}
        </View>
      ) : null}

      {!settled ? (
        <Txt variant="caption" style={{ color: SOFT, marginTop: 16, fontWeight: '500' }}>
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

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "Sep" (the series' short label) → "September". Falls back to the label itself. */
function monthLong(short?: string): string {
  if (!short) return 'this month';
  const i = MONTHS.findIndex((m) => m.slice(0, 3).toLowerCase() === short.slice(0, 3).toLowerCase());
  return i === -1 ? short : MONTHS[i];
}
