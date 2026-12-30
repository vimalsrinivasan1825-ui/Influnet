/**
 * The starting price as a ruler under a needle: drag it and the number and the picture
 * follow, with a tick for each step. It fills the space it is given and never needs
 * scrolling: the picture gives way first. Tap the number to type an exact one, which the ruler then keeps as it is.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, TextInput, View, type LayoutChangeEvent } from 'react-native';
import { Image } from 'expo-image';
import { Pencil } from 'lucide-react-native';
import { ScrollView } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { fontStyle } from '@/lib/fonts';
import { useTheme } from '@/lib/theme';
import { useTick } from '@/lib/use-tick';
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

export function PriceDial({ value, onChange, onTyping }: { value: number; onChange: (v: number) => void; onTyping: (on: boolean) => void }) {
  const t = useTheme();
  const { tick, sound } = useTick();
  const ruler = useRef<ScrollView>(null);
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const [typing, setTyping] = useState(false);
  const at = useRef(nearest(value));
  /** The ruler is being moved by us, so it must not write its own step over a typed price. */
  const ours = useRef(true);
  const look = [...LOOKS].reverse().find((l) => value >= l.from)!;
  const art = Math.min(140, height - 210);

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
    tick();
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
    <View onLayout={(e: LayoutChangeEvent) => { const { width: w, height: h } = e.nativeEvent.layout; setSize({ width: w, height: h }); }} style={{ flex: 1, borderRadius: 32, overflow: 'hidden', backgroundColor: '#F3F3F5', justifyContent: 'space-evenly' }}>
      {art >= 44 ? <View style={{ height: art, alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View key={look.from} entering={FadeIn.duration(160)} exiting={FadeOut.duration(160)} style={{ position: 'absolute' }}>
          <Image source={look.art} contentFit="contain" accessible={false} style={{ width: art, height: art }} />
        </Animated.View>
      </View> : null}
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
              onFocus={() => onTyping(true)}
              onBlur={() => { setTyping(false); onTyping(false); }}
              style={{ width: Math.max(2, String(value || '').length + 1) * 31, padding: 0, fontSize: 46, height: 58, color: t.color.content, ...fontStyle('700') }}
            />
          </View>
        ) : (
          <Pressable onPress={() => setTyping(true)} accessibilityRole="button" accessibilityLabel={`${value} rupees. Tap to type a price`} style={{ alignSelf: 'stretch', alignItems: 'center' }}>
            <Txt numberOfLines={1} style={{ fontSize: 46, lineHeight: 58, fontWeight: '700', fontVariant: ['tabular-nums'] }}>₹{value.toLocaleString('en-IN')}</Txt>
            <View style={{ position: 'absolute', right: 0, top: 13, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.white }}><Pencil size={15} color={t.color.contentSoft} /></View>
          </Pressable>
        )}
        {height >= 180 ? <Txt variant="callout" tone="soft" center>{look.line}</Txt> : null}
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
        style={{ height: 80 }}
      >
        {width > 0 ? (
          <ScrollView
            ref={ruler}
            horizontal
            showsHorizontalScrollIndicator={false}
            snapToInterval={GAP}
            decelerationRate="fast"
            scrollEventThrottle={1}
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
      {sound}
    </View>
  );
}
