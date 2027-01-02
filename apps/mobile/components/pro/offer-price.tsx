/**
 * The special price for Pro, told in one movement: the normal price is there first,
 * what is different about the offer is struck out, and the new word lands in its place.
 *
 * One clock drives everything, and only position, scale and opacity move. It is React
 * Native's own Animated with the native driver on purpose: with this many pieces,
 * Reanimated makes a new layout tree for every frame on Android, which lags on a slow
 * phone. With "reduce motion" on it starts finished.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Platform, View, type TextStyle } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { beforeGst, gstLine, formatPrice, periodWord, type Entitlements } from '@influnet/core';
import { useIntro } from '@/lib/intro';
import { usePopupBusy } from '@/lib/popup-busy';
import { useTheme } from '@/lib/theme';
import { Txt } from '@/components/ui';
import { GOLD } from './gold';

/** Deep enough to read on the light gold of the card. */
const GOLD_TEXT = '#8A5A08';

// Milliseconds on the one clock.
const WAIT = 700;
const STRIKE = [0, 380];
const LEAVE = [620, 940];
const LAND = 760;
const LETTER = 45;
const RISE = 460;
const END = 1900;

const SIZE: TextStyle = { fontSize: 40, lineHeight: 50, letterSpacing: -1 };
const SPARKS = Array.from({ length: 10 }, (_, i) => {
  const angle = (i / 10) * Math.PI * 2 + (i % 2 ? 0.25 : 0);
  return { x: Math.cos(angle) * (i % 2 ? 74 : 58), y: Math.sin(angle) * (i % 2 ? 34 : 26), size: i % 3 ? 5 : 8 };
});

const ease = (x: number) => x * x * (3 - 2 * x);
/** A little past 1 on the way. */
const spring = (x: number) => 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2;

/** `f` between two moments, written down as points: the native driver cannot call a function. */
function track(clock: Animated.Value, from: number, to: number, f: (x: number) => number) {
  const steps = Math.ceil((to - from) / 16);
  const points = Array.from({ length: steps + 1 }, (_, i) => i / steps);
  return clock.interpolate({ inputRange: points.map((x) => from + x * (to - from)), outputRange: points.map(f), extrapolate: 'clamp' });
}

function Letter({ clock, at, children }: { clock: Animated.Value; at: number; children: string }) {
  const style = useMemo(() => ({
    opacity: track(clock, at, at + 160, ease),
    transform: [
      { translateY: track(clock, at, at + RISE, (x) => (1 - spring(x)) * 30) },
      { scale: track(clock, at, at + RISE, (x) => 0.7 + spring(x) * 0.3) },
    ],
  }), [clock, at]);
  return <Animated.View style={style}><Txt variant="display" style={[SIZE, { color: GOLD_TEXT }]}>{children}</Txt></Animated.View>;
}

/** One piece of the price. The old one is struck and lifts away, the new one lands where it was. */
function Swap({ clock, was, now, right, onDiff }: {
  clock: Animated.Value;
  was: string;
  now: string;
  /** Holds its right edge, for a piece that stands before the slash. */
  right?: boolean;
  /** How much wider the old one is, so the line can be centred again. */
  onDiff: (px: number) => void;
}) {
  const t = useTheme();
  const [old, setOld] = useState(0);
  const [next, setNext] = useState(0);
  useEffect(() => {
    if (old && next) onDiff(old - next);
  }, [old, next, onDiff]);
  const leaving = useMemo(() => ({
    opacity: track(clock, LEAVE[0], LEAVE[1], (x) => 1 - ease(x)),
    transform: [
      { translateY: track(clock, LEAVE[0], LEAVE[1], (x) => -26 * ease(x)) },
      { scale: track(clock, LEAVE[0], LEAVE[1], (x) => 1 - 0.12 * ease(x)) },
    ],
  }), [clock]);
  // Grows from the left without moving its own origin, which old Android gets wrong.
  const strike = useMemo(() => ({
    opacity: clock.interpolate({ inputRange: [STRIKE[0], STRIKE[0] + 1], outputRange: [0, 1], extrapolate: 'clamp' }),
    transform: [
      { translateX: track(clock, STRIKE[0], STRIKE[1], (x) => (-old / 2) * (1 - ease(x))) },
      { scaleX: track(clock, STRIKE[0], STRIKE[1], (x) => Math.max(0.001, ease(x))) },
    ],
  }), [clock, old]);
  const edge = right ? { right: 0, justifyContent: 'flex-end' as const } : { left: 0 };
  return (
    <View>
      <Animated.View style={leaving} onLayout={(e) => setOld(e.nativeEvent.layout.width)}>
        <Txt variant="display" numberOfLines={1} style={SIZE}>{was}</Txt>
        <Animated.View style={[{ position: 'absolute', left: -2, right: -2, top: 26, height: 4, borderRadius: 2, backgroundColor: t.color.brand }, strike]} />
      </Animated.View>
      <View style={[{ position: 'absolute', top: 0, width: 280, flexDirection: 'row' }, edge]}>
        <View style={{ flexDirection: 'row' }} onLayout={(e) => setNext(e.nativeEvent.layout.width)}>
          {now.split('').map((c, i) => <Letter key={i} clock={clock} at={LAND + i * LETTER}>{c === ' ' ? '\u00a0' : c}</Letter>)}
        </View>
      </View>
    </View>
  );
}

/** Straight lines between these moments of a spark's life. */
const SPARK_AT = [0, 0.15, 0.3, 0.6, 1];
const SPARK_SHOWN = [0, 1, 0.97, 0.9, 0];
const SPARK_SIZE = [0.2, 0.6, 1, 0.7, 0.3];
const between = (values: number[]) => (x: number) => {
  const i = Math.max(1, SPARK_AT.findIndex((at) => x <= at));
  return values[i - 1] + ((values[i] - values[i - 1]) * (x - SPARK_AT[i - 1])) / (SPARK_AT[i] - SPARK_AT[i - 1]);
};

function Spark({ clock, x, y, size }: { clock: Animated.Value; x: number; y: number; size: number }) {
  const style = useMemo(() => {
    const at = (f: (p: number) => number) => track(clock, LAND + 160, END - 200, (p) => f(ease(p)));
    return {
      opacity: at(between(SPARK_SHOWN)),
      transform: [{ translateX: at((p) => x * p) }, { translateY: at((p) => y * p) }, { rotate: '45deg' }, { scale: at(between(SPARK_SIZE)) }],
    };
  }, [clock, x, y]);
  return <Animated.View style={[{ position: 'absolute', width: size, height: size, borderRadius: size * 0.28, backgroundColor: GOLD.deep }, style]} />;
}

export function OfferPrice({ price, offer, name }: { price: Entitlements['price']; offer: NonNullable<Entitlements['offer']>; /** Their first name, when we have one. */ name?: string }) {
  const still = useReducedMotion();
  const clock = useRef(new Animated.Value(still ? END : 0)).current;
  // Opened from a link, the splash is still over this screen; a pop-up may be too. Play it when it can be seen.
  const covered = [useIntro((s) => s.playing), usePopupBusy((s) => s.open > 0 || s.asking)].some(Boolean);
  const [played, setPlayed] = useState(false);
  if (!covered && !played) setPlayed(true);
  const [words, setWords] = useState(0);
  const [amounts, setAmounts] = useState(0);

  useEffect(() => {
    clock.setValue(still ? END : 0);
    if (still || !played) return;
    // Linear: every part eases itself. After a wait, so opening the screen settles first.
    const run = Animated.timing(clock, { toValue: END, duration: END, delay: WAIT, easing: Easing.linear, useNativeDriver: Platform.OS !== 'web' });
    run.start();
    return () => run.stop();
  }, [still, played, clock]);

  // Both pieces change width; half the difference puts the line back in the middle.
  const shift = (words - amounts) / 2;
  const row = useMemo(() => ({ transform: [{ translateX: track(clock, LEAVE[0], LEAVE[1] + 160, (x) => shift * ease(x)) }] }), [clock, shift]);
  const foot = useMemo(() => ({
    opacity: track(clock, LAND + 420, LAND + 820, ease),
    transform: [{ translateY: track(clock, LAND + 420, LAND + 820, (x) => (1 - ease(x)) * 8) }],
  }), [clock]);

  const was = formatPrice(beforeGst(price), price.currency);
  const now = formatPrice(beforeGst(offer), offer.currency);
  const length = periodWord(offer.days);
  const heading = name ? `Specially for you, ${name}` : 'Specially for you';
  const once = length === 'year' ? 'One payment, a whole year of Pro.' : `One payment, ${length} of Pro.`;
  const usual = `It is usually ${was} a month.`;
  const gst = gstLine(offer);

  return (
    <View accessible accessibilityLabel={`${heading}. ${now} for ${length === 'year' ? 'a year' : length}. ${gst ? `${gst}. ` : ''}${once} ${usual}`} style={{ alignItems: 'center', alignSelf: 'stretch', marginTop: 16 }}>
      <Txt variant="callout" center style={{ color: GOLD_TEXT, fontWeight: '700' }}>{heading}</Txt>
      <Animated.View style={[{ flexDirection: 'row', marginTop: 4 }, row]}>
        {was === now ? <Txt variant="display" style={SIZE}>{now}</Txt> : <Swap right clock={clock} was={was} now={now} onDiff={setAmounts} />}
        <Txt variant="display" style={[SIZE, { fontWeight: '400', opacity: 0.45 }]}>{' / '}</Txt>
        <View>
          <Swap clock={clock} was="month" now={length} onDiff={setWords} />
          <View pointerEvents="none" style={{ position: 'absolute', left: 44, top: 24 }}>
            {SPARKS.map((s, i) => <Spark key={i} clock={clock} {...s} />)}
          </View>
        </View>
      </Animated.View>
      <Animated.View style={[{ alignItems: 'center' }, foot]}>
        {gst ? <Txt variant="callout" center style={{ fontWeight: '600' }}>{gst}</Txt> : null}
        <Txt variant="callout" center style={{ fontWeight: '600' }}>{once}</Txt>
        <Txt variant="footnote" tone="soft" center>{usual}</Txt>
      </Animated.View>
    </View>
  );
}
