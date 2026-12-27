/**
 * A project as a road of raised blocks, from Start at the top to the trophy at
 * the bottom. Finished blocks are filled, the one happening now glows, the rest
 * are pale. What each block is comes from projectPath() in packages/core; this
 * file only draws it.
 *
 * Everything solid is one Svg behind the page. The pictures, the words and the
 * glow sit over it, so the words are real text and each block is a real button.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { Check, ChevronRight } from 'lucide-react-native';
import Svg, { Defs, Ellipse, G, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import type { ProjectPath } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { Txt } from '@/components/ui';

/**
 * Drawn by scripts/road-art.mjs at the same angle as the blocks: 200 units square,
 * the floor's middle at (100, 150), for a block 92 wide. `tall` is how far each one
 * stands above that point.
 */
const PICTURES = {
  rocket: { now: require('@/assets/road/rocket.webp'), later: require('@/assets/road/rocket-later.webp'), tall: 92 },
  deal: { now: require('@/assets/road/deal.webp'), later: require('@/assets/road/deal-later.webp'), tall: 85 },
  coin: { now: require('@/assets/road/coin.webp'), later: require('@/assets/road/coin-later.webp'), tall: 70 },
  plan: { now: require('@/assets/road/plan.webp'), later: require('@/assets/road/plan-later.webp'), tall: 81 },
  camera: { now: require('@/assets/road/camera.webp'), later: require('@/assets/road/camera-later.webp'), tall: 67 },
  laptop: { now: require('@/assets/road/laptop.webp'), later: require('@/assets/road/laptop-later.webp'), tall: 72 },
  gift: { now: require('@/assets/road/gift.webp'), later: require('@/assets/road/gift-later.webp'), tall: 75 },
  money: { now: require('@/assets/road/money.webp'), later: require('@/assets/road/money-later.webp'), tall: 75 },
  trophy: { now: require('@/assets/road/trophy.webp'), later: require('@/assets/road/trophy-later.webp'), tall: 92 },
} as const;

/** By the first stage behind a line, so a renamed label keeps its picture. */
const PICTURE_OF: Record<string, keyof typeof PICTURES> = {
  collaboration_started: 'deal', quick_agreement: 'deal', advance_payment: 'coin', content_planning: 'plan',
  shooting_in_progress: 'camera', editing_in_progress: 'laptop', quick_delivery: 'gift', final_payment: 'money', quick_payment: 'money',
};

/** Room kept for the row after the trophy. */
const FOOT = 116;

type State = 'done' | 'now' | 'next' | 'skipped';
interface Place { key: string; label: string; state: State; note: string; art: keyof typeof PICTURES; chip?: string; stages?: string[] }

const COS = Math.cos(Math.PI / 6);
/** A square lying on the floor, seen from the same corner every time. */
const lie = (x: number, y: number) => `matrix(${COS} 0.5 ${-COS} 0.5 ${x} ${y})`;
/** How far a lying square of side `s`, corners `r`, reaches left and right of its middle. */
const reach = (s: number, r: number) => COS * (s - 2 * r + r * Math.SQRT2);

function mix(a: string, b: string, amount: number) {
  const at = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map((i) => Math.round(at(a, i) + (at(b, i) - at(a, i)) * amount).toString(16).padStart(2, '0')).join('')}`;
}

interface Paint { name: string; rim: string; top: string; left: string; right: string }

/**
 * The two sides of a block, split at its front corner. One runs across a lying
 * square (corner to corner is straight down on screen), one across the band above it.
 */
function Sides({ paint }: { paint: Paint }) {
  const stops = [
    <Stop key="a" offset="0.44" stopColor={paint.left} />,
    <Stop key="b" offset="0.56" stopColor={paint.right} />,
  ];
  return (
    <>
      <LinearGradient id={`road-${paint.name}-foot`} x1="0" y1="1" x2="1" y2="0">{stops}</LinearGradient>
      <LinearGradient id={`road-${paint.name}-band`} x1="0" y1="0" x2="1" y2="0">{stops}</LinearGradient>
    </>
  );
}

/** A solid block: two sides, a rim, and the sunken top. */
function Block({ x, y, s, r, h, paint }: { x: number; y: number; s: number; r: number; h: number; paint: Paint }) {
  const w = reach(s, r);
  const square = (size: number, round: number, dy: number, fill: string) => (
    <G transform={lie(x, y + dy)}><Rect x={-size / 2} y={-size / 2} width={size} height={size} rx={round} fill={fill} /></G>
  );
  return (
    <G>
      {square(s, r, h, `url(#road-${paint.name}-foot)`)}
      <Rect x={x - w} y={y} width={w * 2} height={h} fill={`url(#road-${paint.name}-band)`} />
      {square(s, r, 0, paint.rim)}
      {square(s * 0.8, r * 0.8, 0, paint.top)}
    </G>
  );
}

export function ProjectRoad({ path, bubble, still, onOpen, tall, scrolls, onLeave, children }: {
  path: ProjectPath;
  /** Over the glowing block: "Your turn". */
  bubble?: string;
  /** A cancelled project keeps its road, with nothing glowing. */
  still?: boolean;
  onOpen: (stages: string[]) => void;
  /** The height of the window the road is seen through. */
  tall: number;
  /** False until the window fills the screen: until then a drag moves the page. */
  scrolls: boolean;
  /** Pulled down past Start. */
  onLeave: () => void;
  /** After the trophy. */
  children?: ReactNode;
}) {
  const t = useTheme();
  const width = Math.min(useWindowDimensions().width, 520);
  const finished = path.step >= path.steps.length;

  const day = (at: string | null) => (at ? new Date(at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : 'Done');
  const stops: Place[] = [
    { key: 'start', label: 'Start', state: 'done', note: 'You both said yes', art: 'rocket' },
    ...path.lines.map((l, i): Place => ({
      key: l.label, state: still && l.state === 'now' ? 'next' : l.state, stages: l.stages,
      // "Shoot done" is only true once it is.
      label: l.state === 'done' ? l.label : l.label.replace(/ (agreed|paid|approved|done)$/, ''),
      art: PICTURE_OF[l.stages[0]] ?? 'plan',
      chip: i === 0 || path.lines[i - 1].step !== l.step ? path.steps[l.step] : undefined,
      note: l.state === 'now' ? (still ? 'Stopped here' : 'Happening now') : l.state === 'skipped' ? 'Skipped' : l.state === 'done' ? day(l.at) : 'Coming up',
    })),
    { key: 'end', label: 'Finished', state: finished ? 'now' : 'next', note: finished ? 'You did it' : 'The end of the road', art: 'trophy' },
  ];

  // ── Where everything stands ─────────────────────────────────────────────
  const side = Math.min(92, width * 0.235);
  const row = 158;
  const top = 152;
  const left = width * 0.245;
  const nowIndex = stops.findIndex((s) => s.state === 'now');
  // The bubble over the glowing block needs room under the words before it.
  const room = nowIndex > 0 && bubble ? 46 : 0;
  const at = (i: number) => ({ x: i % 2 ? width - left : left, y: top + i * row + (i >= nowIndex ? room : 0) });
  const half = reach(side, 20);

  const nowY = nowIndex < 0 ? 0 : at(nowIndex).y;
  const bubbleTop = nowIndex < 0 ? 0 : nowY - PICTURES[stops[nowIndex].art].tall * (side / 92) * 1.12 - 50;

  // The road opens with the glowing block first: what is finished waits above it,
  // what is next below. Near the end the page is made long enough for that.
  const rest = nowIndex < 0 || finished ? 0 : Math.max(0, bubbleTop - 40);
  const natural = at(stops.length - 1).y + (finished ? 190 : 118);
  const height = finished || nowIndex < 0 ? natural : Math.max(natural, rest + tall - (children ? FOOT : 0));
  const from = finished ? Math.max(0, natural + (children ? FOOT : 0) - tall) : rest;

  const scroller = useRef<ScrollView>(null);
  const placed = useRef(false);
  const last = useRef(from);
  // Before the first paint, so nobody sees it travel.
  useLayoutEffect(() => { scroller.current?.scrollTo({ y: last.current, animated: false }); }, []);
  useEffect(() => {
    if (last.current === from) return;
    last.current = from;
    scroller.current?.scrollTo({ y: from, animated: placed.current });
  }, [from]);

  // ── Colour ──────────────────────────────────────────────────────────────
  const { brand, brandSoft, surface, surfaceCard, content, white } = t.color;
  const done: Paint = { name: 'done', rim: mix(brand, white, 0.42), top: mix(brand, white, 0.2), left: mix(brand, white, 0.12), right: mix(brand, content, 0.14) };
  const live: Paint = { name: 'live', rim: mix(brand, white, 0.2), top: brand, left: mix(brand, content, 0.16), right: mix(brand, content, 0.38) };
  const later: Paint = { name: 'later', rim: '#ffffff', top: '#ececf0', left: '#dcdce2', right: '#cfcfd7' };
  const paintOf = (s: State) => (s === 'now' ? live : s === 'next' ? later : done);
  const wash = nowIndex < 0 ? 0.3 : Math.min(0.96, (nowY + 70) / height);

  // ── The glow ────────────────────────────────────────────────────────────
  const pulse = useRef(new Animated.Value(0)).current;
  const [moving, setMoving] = useState(false);
  useEffect(() => {
    let on = true;
    AccessibilityInfo.isReduceMotionEnabled().then((off) => { if (on) setMoving(!off); }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (off) => setMoving(!off));
    return () => { on = false; sub?.remove?.(); };
  }, []);
  useEffect(() => {
    if (!moving || nowIndex < 0) { pulse.setValue(0); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 1500, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 1500, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [moving, nowIndex, pulse]);

  const glow = half * 4.2;
  const unit = side / 92;

  return (
    <ScrollView
      ref={scroller}
      style={{ height: tall }}
      contentOffset={{ x: 0, y: from }}
      // Some phones only accept the position once the road has been measured.
      onContentSizeChange={() => {
        if (placed.current) return;
        placed.current = true;
        scroller.current?.scrollTo({ y: last.current, animated: false });
      }}
      scrollEnabled={scrolls}
      nestedScrollEnabled
      showsVerticalScrollIndicator={false}
      scrollEventThrottle={16}
      onScrollEndDrag={(e) => { if (e.nativeEvent.contentOffset.y < -40) onLeave(); }}
    >
    <View style={{ width, height, alignSelf: 'center' }}>
      <Svg width={width} height={height} style={{ position: 'absolute' }} accessible={false}>
        <Defs>
          <LinearGradient id="road-wash" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={surfaceCard} />
            <Stop offset={Math.min(0.1, wash / 2)} stopColor={brandSoft} />
            <Stop offset={wash} stopColor={brandSoft} />
            <Stop offset={Math.min(0.98, wash + 0.12)} stopColor={surface} />
            <Stop offset="1" stopColor={surfaceCard} />
          </LinearGradient>
          {[done, live, later].map((p) => <Sides key={p.name} paint={p} />)}
          {(['done', 'now', 'next'] as const).map((s) => (
            <LinearGradient key={s} id={`road-beam-${s}`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={s === 'next' ? '#c9c9d2' : brand} stopOpacity={s === 'now' ? 0.6 : 0.36} />
              <Stop offset="1" stopColor={s === 'next' ? '#c9c9d2' : brand} stopOpacity={0} />
            </LinearGradient>
          ))}
        </Defs>
        <Rect width={width} height={height} fill="url(#road-wash)" />
        {stops.map((s, i) => {
          const p = at(i);
          return <Rect key={s.key} x={p.x - half} y={p.y + 12} width={half * 2} height={side * 0.98} fill={`url(#road-beam-${s.state === 'now' ? 'now' : s.state === 'next' ? 'next' : 'done'})`} />;
        })}
        {stops.slice(1).map((s, i) => {
          const a = at(i);
          const b = at(i + 1);
          // The small steps between two blocks are walked once the next block is reached.
          return [0.37, 0.58].map((f) => (
            <Block key={`${s.key}${f}`} x={a.x + (b.x - a.x) * f} y={a.y + 10 + (b.y - a.y) * f} s={side * 0.36} r={8} h={6} paint={s.state === 'next' ? later : done} />
          ));
        })}
        {stops.map((s, i) => {
          const p = at(i);
          return (
            <Block key={s.key} x={p.x} y={p.y} s={side} r={20} h={s.state === 'now' ? 16 : 12} paint={paintOf(s.state)} />
          );
        })}
      </Svg>

      {nowIndex >= 0 ? (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute', left: at(nowIndex).x - glow / 2, top: nowY - glow / 2 - 14, width: glow, height: glow,
            opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }),
            transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.08] }) }],
          }}
        >
          <Svg width={glow} height={glow}>
            <Defs>
              <RadialGradient id="road-glow" cx="50%" cy="50%" r="50%">
                <Stop offset="0" stopColor={white} stopOpacity={0.85} />
                <Stop offset="0.3" stopColor={t.color.brand2} stopOpacity={0.38} />
                <Stop offset="1" stopColor={t.color.brand2} stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Ellipse cx={glow / 2} cy={glow / 2} rx={glow / 2} ry={glow / 2} fill="url(#road-glow)" />
          </Svg>
        </Animated.View>
      ) : null}

      {stops.map((s, i) => {
        const p = at(i);
        const onLeft = i % 2 === 0;
        const now = s.state === 'now';
        const next = s.state === 'next';
        const size = 200 * unit * (now ? 1.12 : 1);
        const open = s.stages && !next ? s.stages : null;
        const textLeft = onLeft ? p.x + half + 16 : 18;
        return (
          <Pressable
            key={s.key}
            disabled={!open}
            onPress={() => open && onOpen(open)}
            accessible
            accessibilityRole={open ? 'button' : 'text'}
            accessibilityLabel={[s.label, now && bubble ? bubble : null, s.note].filter(Boolean).join(', ')}
            style={({ pressed }) => ({ position: 'absolute', left: 0, top: p.y - 74, width, height: 132, opacity: pressed ? 0.7 : 1 })}
          >
            <Animated.View
              style={{
                position: 'absolute', left: p.x - size / 2, top: 74 - size * 0.75, width: size, height: size,
                transform: [{ translateY: now ? pulse.interpolate({ inputRange: [0, 1], outputRange: [0, -6] }) : 0 }],
              }}
            >
              <Image source={next ? PICTURES[s.art].later : PICTURES[s.art].now} contentFit="contain" accessible={false} style={{ width: size, height: size }} />
            </Animated.View>

            {s.state === 'done' && s.key !== 'start' ? (
              <View style={{ position: 'absolute', left: p.x + half * 0.42, top: 74 + 2, width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: white, ...t.shadows.thumb }}>
                <Check size={15} strokeWidth={3.4} color={brand} />
              </View>
            ) : null}

            <View style={{ position: 'absolute', left: textLeft, width: width - half - left - 34, top: s.chip ? 44 : 54, gap: 3, alignItems: onLeft ? 'flex-start' : 'flex-end' }}>
              {s.chip ? (
                <View style={{ borderRadius: 999, paddingHorizontal: 11, paddingVertical: 4, marginBottom: 2, backgroundColor: next ? '#e3e3e9' : now ? content : brand }}>
                  <Txt variant="caption" style={{ fontWeight: '600', color: next ? t.color.contentSoft : white }}>{s.chip}</Txt>
                </View>
              ) : null}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, maxWidth: '100%' }}>
                <Txt numberOfLines={2} style={{ flexShrink: 1, fontSize: now ? 20 : 17, lineHeight: now ? 24 : 21, letterSpacing: -0.3, fontWeight: '600', textAlign: onLeft ? 'left' : 'right', color: next ? t.color.contentMuted : content }}>{s.label}</Txt>
                {open ? <ChevronRight size={17} strokeWidth={2.6} color={now ? brand : t.color.contentMuted} /> : null}
              </View>
              <Txt variant="footnote" style={{ fontWeight: '600', textAlign: onLeft ? 'left' : 'right', color: now ? t.color.brandStrong : t.color.contentMuted }}>{s.note}</Txt>
            </View>
          </Pressable>
        );
      })}

      {nowIndex >= 0 && bubble ? (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute', top: bubbleTop, maxWidth: width * 0.62,
            ...(nowIndex % 2 ? { right: 14 } : { left: 14 }),
            transform: [{ translateY: pulse.interpolate({ inputRange: [0, 1], outputRange: [0, -6] }) }],
          }}
        >
          {/* Always wide enough to reach over its pointer, which stays above the block. */}
          <View style={{ minWidth: left + 12, alignItems: 'center', borderRadius: 999, backgroundColor: content, paddingHorizontal: 15, paddingVertical: 9 }}>
            <Txt variant="footnote" numberOfLines={1} style={{ color: white, fontWeight: '600' }}>{bubble}</Txt>
          </View>
          <View style={{ position: 'absolute', bottom: -4, width: 12, height: 12, backgroundColor: content, transform: [{ rotate: '45deg' }], ...(nowIndex % 2 ? { right: left - 20 } : { left: left - 20 }) }} />
        </Animated.View>
      ) : null}
    </View>
    {children ? <View style={{ height: FOOT, paddingHorizontal: t.spacing.screen }}>{children}</View> : null}
    </ScrollView>
  );
}
