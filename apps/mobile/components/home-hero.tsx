/**
 * The top third of Home: edge to edge, in the colours of the creator's badge,
 * moving. It is kept for their level, stars and badges (a brand: its first steps).
 *
 * It is the first thing in the page, not a layer over it, so a drag that starts
 * here still scrolls and still pulls to refresh. Only the logo row stays put
 * (HomeTopBar); it takes on the colour once this has gone past.
 *
 * Proposals, requests and messages do not go here: they are on the shortcuts below.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated as Native, Pressable, StyleSheet, useWindowDimensions, View, type ImageSourcePropType } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { ArrowRight, Lock } from 'lucide-react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { levelByNumber, LEVELS, levelCountUp, levelProgress, type LevelUp } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { useIntro } from '@/lib/intro';
import { usePopupBusy } from '@/lib/popup-busy';
import { useSideMenu } from '@/lib/use-side-menu';
import { FOLD_FOOT, HERO_FOOT, useHeroFolded, type HeroLook, type HeroScroll, type HeroSize } from '@/lib/home-hero';
import { LEVEL_ART } from '@/lib/level-up-art';
import { Txt } from '@/components/ui';
import { InzuShadow } from './inzu';
import { HeroGround, HeroMotion } from './home-hero-motion';
import { LevelBar } from './level-up/level-bar';
import { ClockMedal, leaveMedalAt } from './level-up/medal';

/** How long a slide stays, in ms. The badge is the point of this area, so it stays longest. */
const HOLD = 4600;
const HOLD_LEVEL = 10000;
const RADIUS = 34;
const IN = Easing.bezier(0.2, 0.9, 0.25, 1);

export interface HeroSlide {
  key: string;
  art?: ImageSourcePropType;
  title: string;
  body: string;
  /** Left off when there is nothing to do about it. */
  button?: string;
  onPress?: () => void;
  /** Instead of title, body and picture: the creator's level. */
  level?: LevelUp;
  /** Instead of one picture: all ten level badges stacked, this one in front. */
  stack?: number;
  /** The picture is someone standing: give him a shadow. */
  stands?: boolean;
}

/** One line at full size, or two smaller ones: a project step can be a sentence. */
function SlideWords({ slide, wide, tall }: { slide: HeroSlide; wide: boolean; tall: boolean }) {
  const t = useTheme();
  const long = slide.title.length > (tall ? (wide ? 16 : 13) : wide ? 23 : 18);
  const size = tall ? (long ? 21 : 26) : long ? 16 : 22;
  return (
    <View style={{ alignItems: 'flex-start' }}>
      <Txt
        variant="title2"
        numberOfLines={long ? 2 : 1}
        adjustsFontSizeToFit={!long}
        minimumFontScale={0.75}
        style={[{ color: t.color.white, fontWeight: '800' }, { fontSize: size, lineHeight: Math.round(size * 1.2) }]}
      >
        {slide.title}
      </Txt>
      <Txt variant="footnote" numberOfLines={tall ? 2 : 1} adjustsFontSizeToFit={!tall} minimumFontScale={0.8} style={{ color: t.color.white, fontWeight: '600', lineHeight: 18, marginTop: tall ? 4 : 0 }}>{slide.body}</Txt>
      {slide.button ? (
        <View style={{ marginTop: tall ? 12 : 5, height: tall ? 36 : 30, borderRadius: 18, paddingHorizontal: tall ? 16 : 13, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: t.color.white }}>
          <Txt variant="footnote" numberOfLines={1} style={{ fontWeight: '800' }}>{slide.button}</Txt>
          <ArrowRight size={15} strokeWidth={2.5} color={t.color.content} />
        </View>
      ) : null}
    </View>
  );
}

function LevelWords({ level: l, tall }: { level: LevelUp; tall: boolean }) {
  const t = useTheme();
  const here = levelByNumber(l.level);
  if (!here) return null;
  const { next, fraction, toGo } = levelProgress(here.level, l.followers);
  const white = { color: t.color.white } as const;
  return (
    <View style={{ gap: tall ? 11 : 6 }}>
      {/* Stacked when there is room, so the name gets the whole width. */}
      <View style={tall ? { flexDirection: 'column-reverse' } : { flexDirection: 'row', alignItems: 'baseline', gap: 9 }}>
        <Txt variant="title2" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[white, { flexShrink: 1, fontSize: tall ? 28 : 22, lineHeight: tall ? 34 : 26, fontWeight: '800' }]}>{here.name}</Txt>
        <Txt variant="footnote" style={[white, { fontWeight: '700' }]}>Level {here.level}</Txt>
      </View>
      <LevelBar fraction={fraction} colors={[t.color.white, t.color.white]} track="rgba(0,0,0,0.28)" height={tall ? 10 : 8} />
      <Txt variant="footnote" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[white, { fontWeight: '600' }]}>
        {next ? `${levelCountUp(toGo)} more to ${next.name}` : here.line}
      </Txt>
    </View>
  );
}

/** Left of the front badge, then right of it. Ten do not split evenly, so one side has five. */
const LEFT = 4;
const RIGHT = 5;
/** Each one behind, against the one in front of it. */
const SHRINK = 0.82;
/** How much of its own width each one shows. */
const PEEK = 0.5;

/** Where the middle of the badge `n` places from the front stands, in front-badge widths. */
const reach = (n: number) => {
  let x = 0;
  for (let i = 1; i <= n; i++) x += (i === 1 ? 0.62 : PEEK) * Math.pow(SHRINK, i - 1) * 0.94;
  return x;
};

function StackedBadge({ level, off, front, middle, come, clock }: { level: (typeof LEVELS)[number]; off: number; front: number; middle: number; come: SharedValue<number>; clock: SharedValue<number> }) {
  const n = Math.abs(off);
  const size = Math.round(front * Math.pow(SHRINK, n));
  const x = Math.sign(off) * reach(n) * front;
  const move = useAnimatedStyle(() => {
    // The front one lands first; the rest slide out from behind it.
    const p = Math.min(1, Math.max(0, come.value * 1.7 - n * 0.14));
    return { opacity: Math.min(1, p * 2), transform: [{ translateX: -x * (1 - p) }, { translateY: Math.sin(clock.value * 1.6 + n * 0.7) * (n ? 1.2 : 2) }, { scale: 0.7 + p * 0.3 }] };
  });
  return (
    <Animated.View style={[{ position: 'absolute', left: middle + x - size / 2, bottom: 0, width: size, height: size, zIndex: 10 - n }, move]}>
      <Image source={LEVEL_ART[level.key]} contentFit="contain" accessible={false} style={{ width: size, height: size }} />
    </Animated.View>
  );
}

/** Words and button on one line, the ten badges stacked under them. */
function BadgeStack({ slide, width, stage, tall, words, come, clock }: { slide: HeroSlide; width: number; stage: number; tall: boolean; words: object; come: SharedValue<number>; clock: SharedValue<number> }) {
  const t = useTheme();
  const head = tall ? 54 : 42;
  const gap = tall ? 8 : 2;
  // As tall as there is room for, unless the longer side would run off the edge.
  const edge = reach(RIGHT) + Math.pow(SHRINK, RIGHT) / 2;
  const front = Math.floor(Math.min(stage - head - gap, width / 2 / edge));
  const at = Math.max(0, LEVELS.findIndex((l) => l.level === slide.stack));
  const places = Array.from({ length: LEFT + RIGHT + 1 }, (_, i) => i - LEFT);
  return (
    <View style={{ flex: 1, justifyContent: 'center', gap }}>
      <Animated.View style={[{ height: head, flexDirection: 'row', alignItems: 'center', gap: 10 }, words]}>
        <View style={{ flex: 1 }}>
          <Txt variant="title2" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ color: t.color.white, fontWeight: '800', fontSize: tall ? 26 : 20, lineHeight: tall ? 32 : 24 }}>{slide.title}</Txt>
          <Txt variant="footnote" numberOfLines={1} style={{ color: t.color.white, fontWeight: '600', lineHeight: 18 }}>{slide.body}</Txt>
        </View>
        <View style={{ height: tall ? 36 : 30, borderRadius: 18, paddingHorizontal: tall ? 16 : 13, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: t.color.white }}>
          <Txt variant="footnote" numberOfLines={1} style={{ fontWeight: '800' }}>{slide.button}</Txt>
          <ArrowRight size={15} strokeWidth={2.5} color={t.color.content} />
        </View>
      </Animated.View>
      <View style={{ height: front }}>
        {places.map((off) => {
          const level = LEVELS[(at + off + LEVELS.length) % LEVELS.length];
          return <StackedBadge key={level.key} level={level} off={off} front={front} middle={width / 2} come={come} clock={clock} />;
        })}
      </View>
    </View>
  );
}

function Slide({ slide, on, clock, playing, still, size, room, wide, tall, onStep }: {
  slide: HeroSlide;
  on: boolean;
  clock: SharedValue<number>;
  playing: boolean;
  still: boolean;
  /** Of the picture. */
  size: number;
  /** Of the whole slide. */
  room: { width: number; height: number };
  wide: boolean;
  /** Room for bigger words. */
  tall: boolean;
  onStep: (by: 1 | -1) => void;
}) {
  const router = useRouter();
  const medal = useRef<View>(null);
  const come = useSharedValue(0);
  const go = useSharedValue(0);

  useEffect(() => {
    if (on) {
      go.value = 0;
      come.value = 0;
      come.value = still ? 1 : withTiming(1, { duration: 620, easing: IN });
    } else {
      go.value = still ? 1 : withTiming(1, { duration: 240, easing: Easing.in(Easing.quad) });
    }
  }, [on, still, come, go]);

  const whole = useAnimatedStyle(() => ({ opacity: 1 - go.value, transform: [{ translateX: -46 * go.value }] }));
  const words = useAnimatedStyle(() => ({ opacity: Math.min(1, come.value * 1.6), transform: [{ translateY: (1 - come.value) * 16 }] }));
  const picture = useAnimatedStyle(() => ({
    opacity: Math.min(1, come.value * 2),
    transform: [
      { translateX: (1 - come.value) * 120 },
      { translateY: (1 - come.value) * 24 + Math.sin(clock.value * 1.85) * 2.5 },
      { rotate: `${(1 - come.value) * 24 + Math.sin(clock.value * 1.85) * 1.5}deg` },
      { scale: 0.5 + come.value * 0.5 },
    ],
  }));

  const here = slide.level ? levelByNumber(slide.level.level) : null;
  /** The medal leaves from here and lands on the next screen. */
  const openLevel = () => {
    const push = () => router.push('/level?from=card' as never);
    if (!medal.current) return push();
    medal.current.measureInWindow((x, y, w, h) => {
      leaveMedalAt(w > 0 ? { x: x + w / 2, y: y + h / 2, size: w } : null);
      push();
    });
  };
  const press = here ? openLevel : slide.onPress;
  const next = here && slide.level ? levelProgress(here.level, slide.level.followers) : null;
  const label = here
    ? `Level ${here.level}, ${here.name}. ${next?.next ? `${levelCountUp(next.toGo)} more followers to ${next.next.name}. ` : ''}Open your level.`
    : `${slide.title}. ${slide.body}${slide.button ? ` ${slide.button}.` : ''}`;

  return (
    <Animated.View
      pointerEvents={on ? 'auto' : 'none'}
      accessibilityElementsHidden={!on}
      importantForAccessibility={on ? 'auto' : 'no-hide-descendants'}
      style={[StyleSheet.absoluteFill, whole]}
    >
      <Pressable
        onPress={press}
        accessibilityRole={press ? 'button' : 'text'}
        accessibilityLabel={label}
        // Swiping is taken by the screen reader, so it gets these instead.
        accessibilityActions={[{ name: 'increment', label: 'Next update' }, { name: 'decrement', label: 'Previous update' }]}
        onAccessibilityAction={(e) => onStep(e.nativeEvent.actionName === 'decrement' ? -1 : 1)}
        style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, opacity: pressed && press ? 0.7 : 1 })}
      >
        {slide.stack ? <BadgeStack slide={slide} width={room.width} stage={room.height} tall={tall} words={words} come={come} clock={clock} /> : <>
        <Animated.View style={[{ flex: 1, alignSelf: 'stretch', justifyContent: 'center' }, words]}>
          {slide.level && here ? <LevelWords level={slide.level} tall={tall} /> : <SlideWords slide={slide} wide={wide} tall={tall} />}
        </Animated.View>
        <Animated.View style={picture}>
          {here ? (
            <View ref={medal} collapsable={false}><ClockMedal level={here.key} size={size} clock={clock} still={still} /></View>
          ) : slide.art ? (
            <View>
              {slide.stands ? <InzuShadow size={size} /> : null}
              <Image source={slide.art} contentFit="contain" accessible={false} style={{ width: size, height: size }} />
            </View>
          ) : null}
        </Animated.View>
        </>}
      </Pressable>
    </Animated.View>
  );
}

function Dot({ on, fill }: { on: boolean; fill: SharedValue<number> }) {
  const bar = useAnimatedStyle(() => ({ transform: [{ translateX: -26 * (1 - fill.value) }] }));
  return (
    <View style={{ width: on ? 26 : 6, height: 5, borderRadius: 3, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.42)' }}>
      {on ? <Animated.View style={[{ width: 26, height: 5, borderRadius: 3, backgroundColor: '#fff' }, bar]} /> : null}
    </View>
  );
}

function useScreenReader(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isScreenReaderEnabled().then(setOn);
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', setOn);
    return () => sub.remove();
  }, []);
  return on;
}

export function HomeHero({ slides, look, size, scroll, focused, loading }: {
  /** In order. The level, when there is one, goes first. */
  slides: HeroSlide[];
  look: HeroLook;
  size: HeroSize;
  scroll: HeroScroll;
  /** Home is the open tab. Everything stops when it is not. */
  focused: boolean;
  loading: boolean;
}) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const still = useReducedMotion();
  const reader = useScreenReader();
  const folded = useHeroFolded((s) => s.folded);
  const seen = focused && !folded;
  const playing = seen && !still;
  const intro = useIntro((s) => s.playing);
  const turning = playing && !intro && !reader && slides.length > 1;

  const clock = useSharedValue(3);
  const { y, moving } = scroll;
  const owed = useSharedValue(0);
  const fill = useSharedValue(1);
  /** What the dot gains in a millisecond. 0: it is not counting. */
  const pace = useSharedValue(0);
  const stepOn = useRef<(by: number) => void>(() => {});
  const next = useCallback(() => stepOn.current(1), []);
  // Everything that moves up here is moved from this one place, so it can all hold
  // still while the page scrolls. Each moved piece costs a new layout tree a frame.
  const frame = useFrameCallback((f) => {
    if (moving.value) return;
    // At most 60 times a second: a 120 Hz phone would pay twice for the same look.
    owed.value += Math.min(60, f.timeSincePreviousFrame ?? 0);
    if (owed.value < 15) return;
    const ms = owed.value;
    owed.value = 0;
    clock.value += ms / 1000;
    if (pace.value > 0) {
      fill.value = Math.min(1, fill.value + ms * pace.value);
      if (fill.value >= 1) {
        pace.value = 0;
        runOnJS(next)();
      }
    }
  }, false);
  useEffect(() => {
    // Still while the side menu or a pop-up covers it: under the verified moment it
    // took frames from what is being watched. Listened to, not read as state: a
    // redraw of the whole top just as the menu starts to slide would cost frames.
    const run = () => frame.setActive(playing && !useSideMenu.getState().shown && !usePopupBusy.getState().open);
    run();
    const off = [
      useSideMenu.subscribe((now, was) => { if (now.shown !== was.shown) run(); }),
      usePopupBusy.subscribe((now, was) => { if (!now.open !== !was.open) run(); }),
    ];
    return () => {
      off.forEach((stop) => stop());
      frame.setActive(false);
    };
  }, [frame, playing]);

  // By key, not by place: a slide that arrives or goes must not swap the one being read.
  const [at, setAt] = useState<{ on: string | null; was: string | null }>({ on: null, was: null });
  const found = slides.findIndex((s) => s.key === at.on);
  const index = Math.max(0, found);
  const current = slides[index];
  const keys = slides.map((s) => s.key).join('|');

  const step = useCallback(
    (by: number) => {
      const all = keys.split('|');
      if (all.length < 2) return;
      setAt((a) => {
        const from = Math.max(0, all.indexOf(a.on ?? ''));
        return { on: all[(from + by + all.length) % all.length], was: all[from] };
      });
    },
    [keys],
  );

  stepOn.current = step;
  const showing = current?.key;
  const hold = current?.level ? HOLD_LEVEL : HOLD;
  useEffect(() => {
    fill.value = turning ? 0 : 1;
    pace.value = turning ? 1 / hold : 0;
  }, [turning, showing, hold, fill, pace]);

  // Taken here before the tab swipe behind it (tab-swipe.tsx) reaches its 20pt.
  const swipe = Gesture.Pan()
    .enabled(slides.length > 1)
    .activeOffsetX([-12, 12])
    .failOffsetY([-12, 12])
    .onEnd((e) => {
      if (Math.abs(e.translationX) > 30) runOnJS(step)(e.translationX < 0 ? 1 : -1);
    });

  // Gone before it reaches the logo row it slides up behind.
  const leaving = useMemo(() => ({
    opacity: y.interpolate({ inputRange: [0, 30], outputRange: [1, 0], extrapolate: 'clamp' }),
    transform: [{ translateY: y.interpolate({ inputRange: [0, 1000], outputRange: [0, 600], extrapolateLeft: 'clamp' }) }],
  }), [y]);

  const side = width < 350 ? 14 : t.spacing.screen;
  const tall = size.stage >= 130;
  // Optically centred: the logo row above is heavier than the dots below.
  const drop = tall ? 8 : 0;
  const art = Math.round(Math.min(tall ? 150 : 94, width * 0.36, size.stage + 4));
  return (
    <View style={{ height: size.height }}>
      {/* What a pull down shows above the top edge. */}
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: -600, height: 602, backgroundColor: look.deep }} />
      <View style={{ height: size.height, borderBottomLeftRadius: RADIUS, borderBottomRightRadius: RADIUS, overflow: 'hidden', backgroundColor: look.deep }}>
        <HeroMotion key={look.key} clock={clock} look={look} w={width} h={size.height} x={width - side - art / 2} y={size.fold + size.stage / 2 + drop} />
        <GestureDetector gesture={swipe}>
          <Native.View collapsable={false} style={[{ position: 'absolute', left: side, right: side, top: size.fold + drop, height: size.stage }, leaving]}>
            {current ? (
              slides
                .filter((s) => s.key === current.key || s.key === at.was)
                .map((s) => (
                  <Slide key={s.key} slide={s} on={s.key === current.key} clock={clock} playing={playing} still={still} size={art} room={{ width: width - side * 2, height: size.stage }} wide={width >= 375} tall={tall} onStep={step} />
                ))
            ) : loading ? (
              <LoadingSlide size={art} />
            ) : null}
          </Native.View>
        </GestureDetector>
        {slides.length > 1 ? (
          <Native.View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[{ position: 'absolute', left: 0, right: 0, bottom: HERO_FOOT / 2 - 1, flexDirection: 'row', justifyContent: 'center', gap: 5 }, leaving]}
          >
            {slides.map((s) => <Dot key={s.key} on={s.key === showing} fill={fill} />)}
          </Native.View>
        ) : null}
      </View>
    </View>
  );
}

function LoadingSlide({ size }: { size: number }) {
  const block = { backgroundColor: 'rgba(255,255,255,0.22)' } as const;
  return (
    <View accessibilityLabel="Loading your home" accessibilityRole="progressbar" style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ flex: 1, gap: 10 }}>
        <View style={[block, { height: 20, width: '64%', borderRadius: 10 }]} />
        <View style={[block, { height: 12, width: '82%', borderRadius: 6 }]} />
      </View>
      <View style={[block, { width: size * 0.8, height: size * 0.8, borderRadius: size * 0.4 }]} />
    </View>
  );
}

/** The part that never scrolls away: the logo row, and the colour behind it once
 *  the page has moved up under it. */
export function HomeTopBar({ look, size, scroll, children }: { look: HeroLook; size: HeroSize; scroll: HeroScroll; children: ReactNode }) {
  const { width } = useWindowDimensions();
  const { y } = scroll;
  const bar = size.fold + FOLD_FOOT;
  const travel = size.height - bar;
  const ground = useMemo(() => ({ opacity: y.interpolate({ inputRange: [travel - 44, travel - 12], outputRange: [0, 1], extrapolate: 'clamp' }) }), [y, travel]);
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: size.fold }}>
      <Native.View
        pointerEvents="none"
        style={[{ position: 'absolute', left: 0, right: 0, top: 0, height: bar, borderBottomLeftRadius: 26, borderBottomRightRadius: 26, overflow: 'hidden', backgroundColor: look.deep }, ground]}
      >
        <HeroGround look={look} w={width} h={bar} />
      </Native.View>
      {children}
    </View>
  );
}
