/**
 * The starting price as a ruler under a needle: drag it and the number and the picture
 * follow. Tap the number to type an exact one, which the ruler then keeps as it is.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, TextInput, View, type LayoutChangeEvent } from 'react-native';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { Pencil } from 'lucide-react-native';
import { ScrollView } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeOut, useReducedMotion, ZoomIn } from 'react-native-reanimated';
import { fontStyle } from '@/lib/fonts';
import { useTheme } from '@/lib/theme';
import { Txt } from '@/components/ui';

/** Small steps where most prices are, bigger ones as they grow. */
const STEPS: number[] = [];
for (const [from, to, by] of [[500, 5_000, 500], [6_000, 20_000, 1_000], [22_500, 50_000, 2_500], [55_000, 100_000, 5_000], [125_000, 500_000, 25_000], [550_000, 1_000_000, 50_000]]) {
  for (let v = from; v <= to; v += by) STEPS.push(v);
}
const GAP = 16;
const LOOKS = [
  { from: 0, art: require('@/assets/job/coin.webp'), line: 'An easy first yes for small brands' },
  { from: 5_000, art: require('@/assets/job/money.webp'), line: 'Room for a reel and a few stories' },
  { from: 15_000, art: require('@/assets/job/deal.webp'), line: 'For planned shoots and bigger briefs' },
  { from: 50_000, art: require('@/assets/job/rocket.webp'), line: 'For full campaigns' },
  { from: 200_000, art: require('@/assets/job/trophy.webp'), line: 'Top of the market' },
];
const nearest = (v: number) => STEPS.reduce((best, s, i) => (Math.abs(s - v) < Math.abs(STEPS[best] - v) ? i : best), 0);
const label = (v: number) => (v >= 100_000 ? `${v / 100_000}L` : `${v / 1_000}K`);

export function PriceDial({ value, onChange, height }: { value: number; onChange: (v: number) => void; height: number }) {
  const t = useTheme();
  const still = useReducedMotion();
  const ruler = useRef<ScrollView>(null);
  const [width, setWidth] = useState(0);
  const [typing, setTyping] = useState(false);
  const at = useRef(nearest(value));
  /** The ruler is being moved by us, so it must not write its own step over a typed price. */
  const ours = useRef(true);
  const look = [...LOOKS].reverse().find((l) => value >= l.from)!;
  const art = Math.max(60, Math.min(220, height - 246));

  const place = (i: number, animated: boolean) => {
    ours.current = true;
    ruler.current?.scrollTo({ x: i * GAP, animated });
  };
  useEffect(() => {
    if (!width) return;
    const timer = setTimeout(() => place(at.current, false), 30);
    return () => clearTimeout(timer);
  }, [width]);

  const moved = (x: number) => {
    const i = Math.max(0, Math.min(STEPS.length - 1, Math.round(x / GAP)));
    if (ours.current || i === at.current) return;
    at.current = i;
    void Haptics.selectionAsync();
    onChange(STEPS[i]);
  };
  const ticks = useMemo(() => STEPS.map((v, i) => {
    const big = i % 5 === 4;
    return (
      <View key={v} style={{ width: GAP, height: 62, alignItems: 'center' }}>
        <View style={{ width: 2.5, height: big ? 32 : 18, borderRadius: 2, backgroundColor: big ? t.color.content : '#C3C4CC' }} />
        {big ? <View style={{ position: 'absolute', top: 38, width: 56, left: GAP / 2 - 28 }}><Txt variant="caption" tone="muted" center numberOfLines={1} style={{ fontWeight: '600' }}>{label(v)}</Txt></View> : null}
      </View>
    );
  }), [t]);

  return (
    <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} style={{ minHeight: height, borderRadius: 32, overflow: 'hidden', backgroundColor: '#F3F3F5', justifyContent: 'space-between', paddingTop: 18 }}>
      <View style={{ height: art, alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View key={look.from} entering={still ? FadeIn : ZoomIn.springify().damping(15).stiffness(170)} exiting={FadeOut.duration(120)} style={{ position: 'absolute' }}>
          <Image source={look.art} contentFit="contain" accessible={false} style={{ width: art, height: art }} />
        </Animated.View>
      </View>
      <View style={{ alignItems: 'center', gap: 2, paddingHorizontal: 16 }}>
        {typing ? (
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Txt style={{ fontSize: 46, lineHeight: 58, fontWeight: '700' }}>₹</Txt>
            <TextInput
              autoFocus
              keyboardType="number-pad"
              accessibilityLabel="Your starting price in rupees"
              defaultValue={value ? String(value) : ''}
              maxLength={8}
              onChangeText={(v) => {
                const typed = Number(v.replace(/[^0-9]/g, ''));
                onChange(typed);
                if (typed) { at.current = nearest(typed); place(at.current, true); }
              }}
              onBlur={() => setTyping(false)}
              style={{ minWidth: 120, padding: 0, fontSize: 46, height: 58, color: t.color.content, ...fontStyle('700') }}
            />
          </View>
        ) : (
          <Pressable onPress={() => setTyping(true)} accessibilityRole="button" accessibilityLabel={`${value} rupees. Tap to type a price`} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Txt numberOfLines={1} style={{ fontSize: 46, lineHeight: 58, fontWeight: '700', fontVariant: ['tabular-nums'] }}>₹{value.toLocaleString('en-IN')}</Txt>
            <View style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.white }}><Pencil size={15} color={t.color.contentSoft} /></View>
          </Pressable>
        )}
        <Txt variant="callout" tone="soft" center>{look.line}</Txt>
      </View>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Starting price"
        accessibilityValue={{ text: `${value} rupees` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => {
          const i = Math.max(0, Math.min(STEPS.length - 1, at.current + (e.nativeEvent.actionName === 'increment' ? 1 : -1)));
          at.current = i;
          place(i, true);
          onChange(STEPS[i]);
        }}
        style={{ height: 86, marginTop: 8 }}
      >
        {width > 0 ? (
          <ScrollView
            ref={ruler}
            horizontal
            showsHorizontalScrollIndicator={false}
            snapToInterval={GAP}
            decelerationRate="fast"
            scrollEventThrottle={16}
            onScrollBeginDrag={() => { ours.current = false; }}
            onTouchStart={() => { ours.current = false; }}
            onScroll={(e) => moved(e.nativeEvent.contentOffset.x)}
            contentContainerStyle={{ paddingHorizontal: width / 2 - GAP / 2, paddingTop: 14 }}
          >
            {ticks}
          </ScrollView>
        ) : null}
        <View pointerEvents="none" style={{ position: 'absolute', left: width / 2 - 2.5, top: 2, width: 5, height: 50, borderRadius: 3, backgroundColor: t.color.brand }} />
      </View>
    </View>
  );
}
