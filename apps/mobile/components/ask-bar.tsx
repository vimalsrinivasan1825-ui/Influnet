/**
 * Home's search. A light runs round its edge and real questions type themselves in
 * it, so people see that it works and what it can answer (owner, 2026-12-30).
 * Tapping it opens app/ask.tsx, where the typing happens.
 *
 * The light is React Native's own Animated on the native driver, like
 * network-strip.tsx: it moves a picture and costs a scroll nothing. Only the words
 * draw again, and only while Home is open. With Reduce Motion both stand still.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, useWindowDimensions, View } from 'react-native';
import { useIsFocused } from 'expo-router';
import { Search } from 'lucide-react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useReducedMotion } from 'react-native-reanimated';
import { HELP_QUESTIONS, HELP_TYPED } from '@influnet/core';
import { pillPath } from '@/lib/pill-path';
import { useTheme } from '@/lib/theme';
import { useGround } from '@/components/home-cards';
import { PressableScale, Txt } from '@/components/ui';

const HEIGHT = 56;
const EDGE = 2;
/** The light's width. Under twice the height, or it would reach the far edge too. */
const LIGHT = 110;
/** Once round, in ms. */
const LAP = 5200;

const LABEL = 'What do you want to do?';
const LINES = HELP_TYPED.map((k) => HELP_QUESTIONS.find((q) => q.key === k)?.ask ?? '').filter(Boolean);
const TYPE = 55;
const ERASE = 24;
const READ = 1700;
const GAP = 350;

function Typed() {
  const t = useTheme();
  const moving = useIsFocused() && !useReducedMotion();
  const [at, setAt] = useState({ line: 0, n: 0, back: false });
  useEffect(() => {
    if (!moving) return;
    const line = LINES[at.line];
    const wait = at.back ? (at.n === 0 ? GAP : ERASE) : at.n === line.length ? READ : TYPE;
    const timer = setTimeout(() => setAt((a) => {
      if (!a.back) return a.n < line.length ? { ...a, n: a.n + 1 } : { ...a, back: true };
      return a.n > 0 ? { ...a, n: a.n - 1 } : { line: (a.line + 1) % LINES.length, n: 0, back: false };
    }), wait);
    return () => clearTimeout(timer);
  }, [moving, at]);
  return (
    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}>
      <Txt variant="callout" tone="muted" numberOfLines={1} style={{ flexShrink: 1, fontWeight: '500' }}>{moving ? LINES[at.line].slice(0, at.n) : LABEL}</Txt>
      {moving ? <View style={{ width: 2, height: 19, marginLeft: 2, borderRadius: 1, backgroundColor: t.color.brand }} /> : null}
    </View>
  );
}

/** The light itself: one picture carried round the pill at an even pace. */
function Runner({ width }: { width: number }) {
  const t = useTheme();
  const moving = useIsFocused() && !useReducedMotion();
  const lap = useRef(new Animated.Value(0)).current;
  const path = useMemo(() => pillPath(width, HEIGHT), [width]);
  useEffect(() => {
    if (!moving) return;
    lap.setValue(0);
    const run = Animated.loop(Animated.timing(lap, { toValue: 1, duration: LAP, easing: Easing.linear, useNativeDriver: true }));
    run.start();
    return () => run.stop();
  }, [moving, lap]);
  if (!moving) return null;
  return (
    <Animated.View
      style={{
        position: 'absolute', left: -LIGHT / 2, top: -LIGHT / 2, width: LIGHT, height: LIGHT,
        transform: [
          { translateX: lap.interpolate({ inputRange: path.at, outputRange: path.x }) },
          { translateY: lap.interpolate({ inputRange: path.at, outputRange: path.y }) },
        ],
      }}
    >
      <Svg width={LIGHT} height={LIGHT}>
        <Defs>
          <RadialGradient id="ask-light" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={t.color.brand} stopOpacity={1} />
            <Stop offset="0.45" stopColor={t.color.brand} stopOpacity={0.85} />
            <Stop offset="1" stopColor={t.color.brand} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width={LIGHT} height={LIGHT} fill="url(#ask-light)" />
      </Svg>
    </Animated.View>
  );
}

export function AskBar({ onPress }: { onPress: () => void }) {
  const t = useTheme();
  const ground = useGround();
  const width = useWindowDimensions().width - t.spacing.screen * 2;
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel={`Search. ${LABEL}`}>
      {/* The line under the light is always there, so it reads as a field standing still too. */}
      <View style={{ height: HEIGHT, borderRadius: HEIGHT / 2, overflow: 'hidden', backgroundColor: t.scheme === 'dark' ? 'rgba(255,79,163,0.28)' : '#F9CFE3' }}>
        <Runner width={width} />
        <View style={{ position: 'absolute', left: EDGE, right: EDGE, top: EDGE, bottom: EDGE, borderRadius: HEIGHT / 2 - EDGE, backgroundColor: t.scheme === 'dark' ? ground.backgroundColor : t.color.surfaceCard, flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 17 }}>
          <Search size={21} strokeWidth={2.4} color={t.color.brand} />
          <Typed />
        </View>
      </View>
    </PressableScale>
  );
}
