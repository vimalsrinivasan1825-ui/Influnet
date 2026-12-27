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
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, useWindowDimensions, View, type ImageSourcePropType } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { ArrowRight, Lock } from 'lucide-react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { BADGES, levelByNumber, levelCountUp, levelProgress, type LevelUp } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { useIntro } from '@/lib/intro';
import { FOLD_FOOT, HERO_FOOT, type HeroLook, type HeroScroll, type HeroSize } from '@/lib/home-hero';
import { BADGE_ART } from '@/lib/level-up-art';
import { Txt } from '@/components/ui';
import { HeroGround, HeroMotion } from './home-hero-motion';
import { LevelBar } from './level-up/level-bar';
import { leaveMedalAt, Medal } from './level-up/medal';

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
  /** Instead of one picture: every badge in a row, locked unless its key is here. */
  badges?: string[];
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

/** One of the row. They stand in a shallow arc and arrive one after another. */
function BadgeInRow({ badge, at, size, held, come, clock }: { badge: (typeof BADGES)[number]; at: number; size: number; held: boolean; come: SharedValue<number>; clock: SharedValue<number> }) {
  const t = useTheme();
  const mid = (BADGES.length - 1) / 2;
  const low = Math.pow(Math.abs(at - mid) / mid, 2) * size * 0.16;
  const move = useAnimatedStyle(() => {
    const p = Math.min(1, Math.max(0, come.value * 1.6 - at * 0.12));
    return { opacity: p, transform: [{ translateY: low + (1 - p) * 26 + Math.sin(clock.value * 1.85 + at * 0.9) * 2 }, { scale: 0.6 + p * 0.4 }] };
  });
  const chip = Math.round(size * 0.36);
  return (
    <Animated.View style={[{ width: size, height: size }, move]}>
      <Image source={BADGE_ART[badge.key]} contentFit="contain" accessible={false} style={{ width: size, height: size }} />
      {held ? null : (
        <View style={{ position: 'absolute', right: -1, bottom: -1, width: chip, height: chip, borderRadius: chip / 2, backgroundColor: t.color.white, alignItems: 'center', justifyContent: 'center' }}>
          <Lock size={Math.round(chip * 0.56)} strokeWidth={2.6} color={t.color.content} />
        </View>
      )}
    </Animated.View>
  );
}

/** Words and button on one line, the badges lined up under them. */
function BadgeRow({ slide, width, stage, tall, words, come, clock }: { slide: HeroSlide; width: number; stage: number; tall: boolean; words: object; come: SharedValue<number>; clock: SharedValue<number> }) {
  const t = useTheme();
  const n = BADGES.length;
  const head = tall ? 54 : 42;
  const gap = tall ? 16 : 4;
  const size = Math.floor(Math.min((width - (n - 1) * 5) / n, (stage - head - gap) / 1.2));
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
      <View style={{ height: size * 1.16, flexDirection: 'row', justifyContent: 'space-between' }}>
        {BADGES.map((b, i) => <BadgeInRow key={b.key} badge={b} at={i} size={size} held={!!slide.badges?.includes(b.key)} come={come} clock={clock} />)}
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
        {slide.badges ? <BadgeRow slide={slide} width={room.width} stage={room.height} tall={tall} words={words} come={come} clock={clock} /> : <>
        <Animated.View style={[{ flex: 1, alignSelf: 'stretch', justifyContent: 'center' }, words]}>
          {slide.level && here ? <LevelWords level={slide.level} tall={tall} /> : <SlideWords slide={slide} wide={wide} tall={tall} />}
        </Animated.View>
        <Animated.View style={picture}>
          {here ? (
            <View ref={medal} collapsable={false}><Medal level={here.key} size={size} alive={on && playing} /></View>
          ) : slide.art ? (
            <Image source={slide.art} contentFit="contain" accessible={false} style={{ width: size, height: size }} />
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
  const seen = focused && !scroll.folded;
  const playing = seen && !still;
  const intro = useIntro((s) => s.playing);
  const turning = playing && !intro && !reader && slides.length > 1;

  const clock = useSharedValue(3);
  const frame = useFrameCallback((f) => {
    clock.value += Math.min(60, f.timeSincePreviousFrame ?? 0) / 1000;
  }, false);
  useEffect(() => {
    frame.setActive(playing);
    return () => frame.setActive(false);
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

  const fill = useSharedValue(0);
  const showing = current?.key;
  const hold = current?.level ? HOLD_LEVEL : HOLD;
  useEffect(() => {
    if (!turning) {
      fill.value = 1;
      return;
    }
    fill.value = 0;
    fill.value = withDelay(1, withTiming(1, { duration: hold, easing: Easing.linear }, (done) => {
      if (done) runOnJS(step)(1);
    }));
    return () => cancelAnimation(fill);
  }, [turning, showing, hold, step, fill]);

  // Taken here before the tab swipe behind it (tab-swipe.tsx) reaches its 28pt.
  const swipe = Gesture.Pan()
    .enabled(slides.length > 1)
    .activeOffsetX([-12, 12])
    .failOffsetY([-12, 12])
    .onEnd((e) => {
      if (Math.abs(e.translationX) > 30) runOnJS(step)(e.translationX < 0 ? 1 : -1);
    });

  const { y } = scroll;
  // Gone before it reaches the logo row it slides up behind.
  const leaving = useAnimatedStyle(() => ({
    opacity: interpolate(y.value, [0, 30], [1, 0], 'clamp'),
    transform: [{ translateY: Math.max(0, y.value) * 0.6 }],
  }));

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
          <Animated.View collapsable={false} style={[{ position: 'absolute', left: side, right: side, top: size.fold + drop, height: size.stage }, leaving]}>
            {current ? (
              slides
                .filter((s) => s.key === current.key || s.key === at.was)
                .map((s) => (
                  <Slide key={s.key} slide={s} on={s.key === current.key} clock={clock} playing={playing} still={still} size={art} room={{ width: width - side * 2, height: size.stage }} wide={width >= 375} tall={tall} onStep={step} />
                ))
            ) : loading ? (
              <LoadingSlide size={art} />
            ) : null}
          </Animated.View>
        </GestureDetector>
        {slides.length > 1 ? (
          <Animated.View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[{ position: 'absolute', left: 0, right: 0, bottom: HERO_FOOT / 2 - 1, flexDirection: 'row', justifyContent: 'center', gap: 5 }, leaving]}
          >
            {slides.map((s) => <Dot key={s.key} on={s.key === showing} fill={fill} />)}
          </Animated.View>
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
  const ground = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [travel - 44, travel - 12], [0, 1], 'clamp') }));
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: size.fold }}>
      <Animated.View
        pointerEvents="none"
        style={[{ position: 'absolute', left: 0, right: 0, top: 0, height: bar, borderBottomLeftRadius: 26, borderBottomRightRadius: 26, overflow: 'hidden', backgroundColor: look.deep }, ground]}
      >
        <HeroGround look={look} w={width} h={bar} />
      </Animated.View>
      {children}
    </View>
  );
}
