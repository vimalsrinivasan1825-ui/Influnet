/**
 * "You're verified": the whole screen, once, on the way into the app.
 *
 * The badge is granted minutes to hours after the work that earned it, usually
 * while the app is closed, so Home is where the news is delivered. The blue badge
 * flies in turning, the phone ticks with every half turn and thumps when it lands,
 * then the words arrive and the places it now shows pop in one by one.
 *
 * A Modal, because Home cannot draw over the tab bar. The Verification screen
 * plays it again on request.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import { usePopupOpen } from '@/lib/popup-busy';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { Inbox, Search, UserRound, type LucideIcon } from 'lucide-react-native';
import { BADGE_ART } from '@/lib/level-up-art';
import { tileShadow, useTheme } from '@/lib/theme';
import { Button, Txt } from '@/components/ui';
import { VerifiedMark } from '@/components/ui/verified-mark';
import { Glint, GLINTS } from './level-up/medal';
import { PaperBurst, Rays } from './level-up/rays';

/** White, with a soft blue light behind the badge. Night blue only in the dark theme. */
const LIGHT = {
  top: '#FFFFFF', bottom: '#FFFFFF', glow: '#3B82F6', glowBy: 0.17, rays: '#8DBBFF', ring: '#5B9BFF', icon: '#2563EB',
  ink: '#111114', soft: '#5A5A6E', card: '#FFFFFF', line: 'rgba(17,17,20,0.06)', button: '#111114', onButton: '#FFFFFF',
  paper: ['#3B82F6', '#BBD6FF', '#FFC93C', '#1D4ED8', '#FF2E88'],
};
const NIGHT: typeof LIGHT = {
  top: '#0B1546', bottom: '#04071A', glow: '#2F6BFF', glowBy: 0.55, rays: '#7FB2FF', ring: '#9CC4FF', icon: '#9CC4FF',
  ink: '#FFFFFF', soft: 'rgba(255,255,255,0.74)', card: 'rgba(255,255,255,0.09)', line: 'rgba(255,255,255,0.14)', button: '#FFFFFF', onButton: '#04071A',
  paper: ['#3B82F6', '#FFFFFF', '#FFC93C', '#9CC4FF', '#FF2E88'],
};

/** Half speed: every time below is doubled, the vibration with it (owner, 2026-12-28). */
const PACE = 2;
const FLIGHT = 1700 * PACE;
const TURNS = 3;
/** The turn is as good as over here, a little before the easing ends. */
const LANDS = 1450 * PACE;
const WORDS = LANDS + 120 * PACE;
const PLACES_AT = WORDS + 480 * PACE;
const PLACES: { icon: LucideIcon; label: string }[] = [
  { icon: UserRound, label: 'Profile' },
  { icon: Search, label: 'Search' },
  { icon: Inbox, label: 'Requests' },
];

const HERE: ViewStyle = { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] };

/**
 * Rises and grows into place. Once in, being seen is its own plain style, because
 * Reanimated can forget a finished animation: see Appear in ui/motion.tsx.
 */
function Pop({ delay, still, from = 0.86, ms = 420 * PACE, style, children }: { delay: number; still: boolean; from?: number; ms?: number; style?: ViewStyle; children: ReactNode }) {
  const v = useSharedValue(still ? 1 : 0);
  const [here, setHere] = useState(still);
  useEffect(() => {
    if (still) return;
    v.value = withDelay(delay, withTiming(1, { duration: ms, easing: Easing.bezier(0.22, 1, 0.36, 1) }));
    const timer = setTimeout(() => {
      v.value = 1;
      setHere(true);
    }, delay + ms + 80);
    return () => {
      clearTimeout(timer);
      cancelAnimation(v);
    };
  }, [v, delay, ms, still]);
  const moving = useAnimatedStyle(() => ({
    opacity: Math.min(1, v.value * 1.6),
    transform: [{ translateY: (1 - v.value) * 18 }, { scale: from + v.value * (1 - from) }],
  }));
  return <Animated.View style={[moving, here ? HERE : null, style]}>{children}</Animated.View>;
}

/** A ring of light thrown out as the badge lands. */
function Shock({ size, delay, color }: { size: number; delay: number; color: string }) {
  const v = useSharedValue(0);
  useEffect(() => {
    v.value = withDelay(delay, withTiming(1, { duration: 1100 * PACE, easing: Easing.out(Easing.cubic) }));
    return () => cancelAnimation(v);
  }, [v, delay]);
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(v.value, [0, 0.08, 1], [0, 0.7, 0]),
    transform: [{ scale: 0.7 + v.value * 1.5 }],
  }));
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: color }, style]} />;
}

/** Flies in turning, then turns once more every few seconds. A tap turns it too. */
function Badge({ size, still, shadow }: { size: number; still: boolean; shadow: boolean }) {
  const turn = useSharedValue(0);
  const rest = () => {
    'worklet';
    return withRepeat(
      withSequence(withTiming(0, { duration: 1 }), withDelay(2600 * PACE, withTiming(1, { duration: 2200 * PACE, easing: Easing.inOut(Easing.cubic) }))),
      -1,
    );
  };
  useEffect(() => {
    if (still) return;
    turn.value = withTiming(TURNS, { duration: FLIGHT, easing: Easing.out(Easing.cubic) }, (done) => {
      if (done) turn.value = rest();
    });
    return () => cancelAnimation(turn);
    // Thrown once, when it mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const turning = useAnimatedStyle(() => ({ transform: [{ perspective: 800 }, { rotateY: `${turn.value * 360}deg` }] }));
  return (
    <Pop delay={0} ms={FLIGHT - 250 * PACE} from={0.12} still={still}>
      {shadow ? (
        // Drawn, not a style: a style shadow follows the box on Android, not the badge.
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: size * 0.14, width: size, height: size }}>
          <Svg width={size} height={size}>
            <Defs>
              <RadialGradient id="badgeShadow" cx="50%" cy="50%" r="50%">
                <Stop offset="0.6" stopColor="#163EAA" stopOpacity={0.34} />
                <Stop offset="1" stopColor="#163EAA" stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Rect width={size} height={size} fill="url(#badgeShadow)" />
          </Svg>
        </View>
      ) : null}
      {/* A layer of its own, or iOS cuts the light behind it: see medal.tsx. */}
      <Pressable
        collapsable={false}
        accessible={false}
        importantForAccessibility="no"
        onPress={() => {
          if (still) return;
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft);
          turn.value = 0;
          turn.value = withTiming(1, { duration: 1000 * PACE, easing: Easing.out(Easing.cubic) }, (done) => {
            if (done) turn.value = rest();
          });
        }}
        style={{ width: size, height: size }}
      >
        <Animated.View style={turning}>
          <Image source={BADGE_ART.verified} contentFit="contain" accessible={false} style={{ width: size, height: size }} />
          {still ? null : GLINTS.map((g) => <Glint key={g.delay} {...g} delay={g.delay + LANDS} box={size} />)}
        </Animated.View>
      </Pressable>
    </Pop>
  );
}

/** The phone follows the badge: a tick each half turn, a thump as it lands, one for each place. */
function useBuzz(still: boolean) {
  useEffect(() => {
    const { ImpactFeedbackStyle: Hit, NotificationFeedbackType: Say } = Haptics;
    if (still) {
      void Haptics.notificationAsync(Say.Success);
      return;
    }
    const halves = TURNS * 2;
    const beats: [number, () => Promise<void>][] = [];
    for (let i = 1; i < halves; i++) {
      // When the ease-out above has gone i half turns.
      const at = FLIGHT * (1 - Math.cbrt(1 - i / halves));
      beats.push([at, () => Haptics.impactAsync(i < halves - 2 ? Hit.Light : Hit.Medium)]);
    }
    beats.push([LANDS, () => Haptics.impactAsync(Hit.Heavy)]);
    beats.push([LANDS + 170 * PACE, () => Haptics.notificationAsync(Say.Success)]);
    PLACES.forEach((_, i) => beats.push([PLACES_AT + (i * 150 + 60) * PACE, () => Haptics.impactAsync(Hit.Light)]));
    const timers = beats.map(([at, hit]) => setTimeout(() => void hit().catch(() => {}), at));
    return () => timers.forEach(clearTimeout);
  }, [still]);
}

function Moment({ name, onDashboard, onSeeProfile }: { name?: string | null; onDashboard: () => void; onSeeProfile: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const still = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const small = height < 700;
  const dark = t.scheme === 'dark';
  const c = dark ? NIGHT : LIGHT;
  const badge = Math.min(width * 0.6, height * (small ? 0.235 : 0.29), 260);
  const stage = badge * 1.42;
  const [landed, setLanded] = useState(still);
  useBuzz(still);
  useEffect(() => {
    if (still) return;
    const timer = setTimeout(() => setLanded(true), LANDS);
    return () => clearTimeout(timer);
  }, [still]);

  return (
    <View accessibilityViewIsModal style={{ flex: 1, backgroundColor: c.bottom }}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Svg width={width} height="100%" style={StyleSheet.absoluteFill} pointerEvents="none">
        <Defs>
          <LinearGradient id="night" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={c.top} />
            <Stop offset="1" stopColor={c.bottom} />
          </LinearGradient>
          <RadialGradient id="nightGlow" cx="50%" cy="34%" r="52%">
            <Stop offset="0" stopColor={c.glow} stopOpacity={c.glowBy} />
            <Stop offset="1" stopColor={c.glow} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#night)" />
        <Rect width="100%" height="100%" fill="url(#nightGlow)" />
      </Svg>

      <ScrollView
        bounces={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingTop: insets.top + 12, paddingHorizontal: t.spacing['2xl'], paddingBottom: t.spacing.md }}
      >
        <View style={{ width: stage, height: badge * (small ? 1.08 : 1.22), alignItems: 'center', justifyContent: 'center' }}>
          <Rays size={badge * 1.9} color={c.rays} halo={false} pace={PACE} />
          {landed && !still ? <><Shock size={badge} delay={0} color={c.ring} /><Shock size={badge} delay={180 * PACE} color={c.ring} /></> : null}
          <Badge size={badge} still={still} shadow={!dark} />
        </View>

        <Pop delay={WORDS} still={still} style={{ marginTop: small ? 6 : t.spacing.lg }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 999, paddingLeft: 9, paddingRight: 14, paddingVertical: 6, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, ...(dark ? null : tileShadow()) }}>
            <VerifiedMark size={19} />
            <Txt variant="callout" style={{ color: c.ink, fontWeight: '600' }}>Verified by Influnet</Txt>
          </View>
        </Pop>
        <Pop delay={WORDS + 110 * PACE} still={still} style={{ marginTop: small ? 6 : t.spacing.md }}>
          <Txt variant={small ? 'title1' : 'display'} center accessibilityRole="header" style={{ color: c.ink }}>{name ? `You're verified, ${name}` : "You're verified"}</Txt>
        </Pop>
        <Pop delay={WORDS + 220 * PACE} still={still} style={{ marginTop: small ? 4 : 8, maxWidth: 310 }}>
          <Txt variant={small ? 'callout' : 'body'} center style={{ color: c.soft }}>Brands now know it is really you. Your pink tick shows on:</Txt>
        </Pop>
        <View style={{ flexDirection: 'row', alignSelf: 'stretch', maxWidth: 400, gap: small ? 8 : 10, marginTop: small ? 10 : t.spacing.lg }}>
          {PLACES.map(({ icon: Icon, label }, i) => (
            <Pop key={label} delay={PLACES_AT + i * 150 * PACE} from={0.6} still={still} style={{ flex: 1 }}>
              <View style={{ alignItems: 'center', gap: 7, borderRadius: 20, paddingVertical: small ? 9 : 13, paddingHorizontal: 4, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, ...(dark ? null : tileShadow()) }}>
                <Icon size={21} color={c.icon} strokeWidth={2} />
                <Txt variant="footnote" center numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: c.ink, fontWeight: '600' }}>{label}</Txt>
              </View>
            </Pop>
          ))}
        </View>
      </ScrollView>

      <Pop delay={PLACES_AT + 520 * PACE} still={still} style={{ paddingHorizontal: t.spacing['2xl'], paddingBottom: insets.bottom + 12, gap: 4 }}>
        <Button label="Go to dashboard" onPress={onDashboard} labelColor={c.onButton} style={{ backgroundColor: c.button }} />
        <Button label="See my profile" variant="ghost" size="md" onPress={onSeeProfile} labelColor={c.ink} />
      </Pop>

      {landed ? <PaperBurst colors={c.paper} top={insets.top + height * 0.28} pace={PACE} /> : null}
    </View>
  );
}

export function VerifiedCelebration({ visible, name, onDashboard, onSeeProfile }: {
  visible: boolean;
  /** First name, for the one line that should feel addressed to a person. */
  name?: string | null;
  /** Also what the Back button does. */
  onDashboard: () => void;
  onSeeProfile: () => void;
}) {
  usePopupOpen(visible);
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onDashboard}>
      {visible ? <Moment name={name} onDashboard={onDashboard} onSeeProfile={onSeeProfile} /> : null}
    </Modal>
  );
}
