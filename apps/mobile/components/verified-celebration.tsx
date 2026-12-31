/**
 * "You're verified": the whole screen, once, on the way into the app.
 *
 * The badge is granted minutes to hours after the work that earned it, usually
 * while the app is closed, so Home is where the news is delivered. The blue badge
 * drops in, lands with a thump and a hop, one burst goes out from under it, then the
 * words and the places it now shows. About a second and a half, and a tap anywhere
 * brings it all home. How it stays smooth is in landing.tsx.
 *
 * A Modal, because Home cannot draw over the tab bar. The Verification screen
 * plays it again on request.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Modal, Pressable, ScrollView, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BadgeCheck, Inbox, Search, UserRound, type LucideIcon } from 'lucide-react-native';
import { BADGE_ART } from '@/lib/level-up-art';
import { usePopupOpen } from '@/lib/popup-busy';
import { useTheme } from '@/lib/theme';
import { Button, Txt } from '@/components/ui';
import { Burst, FALL, fall, Ground, RESTED, TOUCH, track, useMoment, useRise, type Clock } from './landing';

/** White, with the badge on a pale blue circle. Night blue only in the dark theme. */
const LIGHT = {
  page: '#FFFFFF', disc: '#E6F0FF', wave: '#BBD6FF', shade: '#163EAA', shadeBy: 0.2, icon: '#2563EB',
  ink: '#111114', soft: '#5A5A6E', tile: '#F2F7FF', button: '#111114', onButton: '#FFFFFF',
  burst: ['#2563EB', '#FFC93C', '#7DB2FF', '#FF2E88'],
};
const NIGHT: typeof LIGHT = {
  page: '#070D2E', disc: '#14245F', wave: '#2F5FD6', shade: '#02051A', shadeBy: 0.55, icon: '#9CC4FF',
  ink: '#FFFFFF', soft: 'rgba(255,255,255,0.74)', tile: '#111B4A', button: '#FFFFFF', onButton: '#070D2E',
  burst: ['#5B9BFF', '#FFC93C', '#FFFFFF', '#FF5CA3'],
};

const PLACES: { icon: LucideIcon; label: string }[] = [
  { icon: UserRound, label: 'Profile' },
  { icon: Search, label: 'Search' },
  { icon: Inbox, label: 'Requests' },
];

/** All in milliseconds from the start of the fall. */
const TITLE = FALL + 250;
const LINE = TITLE + 110;
const PLACE = LINE + 160;
const PLACE_GAP = 80;
const BUTTONS = PLACE + PLACE_GAP * PLACES.length + 60;
const LENGTH = Math.max(BUTTONS + 460, RESTED);
/** The window fades in for about this long, and a fall nobody can see is wasted. */
const WINDOW = 180;

const { ImpactFeedbackStyle: Hit, NotificationFeedbackType: Say } = Haptics;
const BEATS: [number, () => Promise<void>][] = [
  [FALL, () => Haptics.impactAsync(Hit.Heavy)],
  [TOUCH, () => Haptics.notificationAsync(Say.Success)],
];

function Rise({ clock, at, from, style, children }: { clock: Clock; at: number; from?: number; style?: ViewStyle; children: ReactNode }) {
  return <Animated.View style={[style, useRise(clock, at, 26, from)]}>{children}</Animated.View>;
}

/** Falls, lands, then floats a little. A tap makes it jump and turn once. */
function Badge({ clock, size, far, resting, still, shade, shadeBy, onLoad }: {
  clock: Clock;
  size: number;
  /** How far above its place it starts: off the screen. */
  far: number;
  resting: boolean;
  still: boolean;
  shade: string;
  shadeBy: number;
  onLoad: () => void;
}) {
  const float = useRef(new Animated.Value(0)).current;
  const jump = useRef(new Animated.Value(0)).current;
  const jumping = useRef(false);

  useEffect(() => {
    if (!resting || still) return;
    const loop = Animated.loop(Animated.timing(float, { toValue: 1, duration: 3200, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [resting, still, float]);

  const { body, shadow } = useMemo(() => {
    const drop = fall(clock, size, far);
    const lift = Animated.add(track(float, 0, 1, (p) => -size * 0.02 * (1 - Math.cos(p * Math.PI * 2)), 32), track(jump, 0, 1, (p) => -size * 0.9 * p * (1 - p), 24));
    const turn = jump.interpolate({ inputRange: [0, 0.1, 0.9, 1], outputRange: ['0deg', '0deg', '360deg', '360deg'] });
    return {
      body: { transform: [{ perspective: 900 }, { translateY: Animated.add(drop.y, lift) }, { rotate: drop.tilt }, { rotateY: turn }, { scaleX: drop.scaleX }, { scaleY: drop.scaleY }] },
      shadow: { opacity: Animated.multiply(drop.near, shadeBy), transform: [{ scaleY: 0.11 }, { scale: drop.near }] },
    };
  }, [clock, float, jump, size, far, shadeBy]);

  return (
    // A layer of its own, or iOS cuts the circle behind it as it turns: see medal.tsx.
    <View collapsable={false} style={{ width: size, height: size }}>
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: size * 0.22, bottom: -size * 0.33, width: size * 0.56, height: size * 0.56, borderRadius: size, backgroundColor: shade }, shadow]} />
      <Pressable
        accessible={false}
        importantForAccessibility="no"
        disabled={!resting || still}
        onPress={() => {
          if (jumping.current) return;
          jumping.current = true;
          void Haptics.impactAsync(Hit.Light);
          Animated.timing(jump, { toValue: 1, duration: 720, easing: Easing.linear, useNativeDriver: true }).start(({ finished }) => {
            jumping.current = false;
            if (!finished) return;
            jump.setValue(0);
            void Haptics.impactAsync(Hit.Medium);
          });
        }}
      >
        <Animated.View style={body}>
          <Image source={BADGE_ART.verified} contentFit="contain" accessible={false} onLoad={onLoad} onError={onLoad} style={{ width: size, height: size }} />
        </Animated.View>
      </Pressable>
    </View>
  );
}

function Moment({ name, onDashboard, onSeeProfile }: { name?: string | null; onDashboard: () => void; onSeeProfile: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const still = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const small = height < 700;
  const c = t.scheme === 'dark' ? NIGHT : LIGHT;
  const badge = Math.min(width * 0.5, height * (small ? 0.2 : 0.25), 240);
  const stage = badge * 1.5;

  const [ready, setReady] = useState(false);
  const [resting, setResting] = useState(still);
  const wait = useRef<ReturnType<typeof setTimeout> | null>(null);
  const go = useCallback((ms: number) => {
    if (wait.current) clearTimeout(wait.current);
    wait.current = setTimeout(() => setReady(true), ms);
  }, []);
  useEffect(() => {
    // A picture that never reports must not hold the news back.
    go(900);
    return () => {
      if (wait.current) clearTimeout(wait.current);
    };
  }, [go]);
  const onLoad = useCallback(() => go(still ? 0 : WINDOW), [go, still]);
  const onRest = useCallback(() => setResting(true), []);
  const { clock, skip } = useMoment({ length: LENGTH, still, ready, beats: BEATS, onRest });
  /** Until the buttons can be seen, a tap where one will be only brings them in. */
  const then = (leave: () => void) => () => {
    if (!skip()) leave();
  };

  return (
    <View accessibilityViewIsModal onStartShouldSetResponder={() => true} onResponderRelease={() => void skip()} style={{ flex: 1, backgroundColor: c.page }}>
      <StatusBar style={t.scheme === 'dark' ? 'light' : 'dark'} />
      <ScrollView
        bounces={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingTop: insets.top + 12, paddingHorizontal: t.spacing['2xl'], paddingBottom: t.spacing.md }}
      >
        <View style={{ width: stage, height: stage, alignItems: 'center', justifyContent: 'center' }}>
          <Ground clock={clock} at={FALL} size={stage} color={c.disc} wave={c.wave} />
          <Burst clock={clock} at={FALL} size={badge} colors={c.burst} />
          <Badge clock={clock} size={badge} far={height * 0.32 + badge * 0.6} resting={resting} still={still} shade={c.shade} shadeBy={c.shadeBy} onLoad={onLoad} />
        </View>

        <Rise clock={clock} at={TITLE} style={{ marginTop: small ? t.spacing.md : t.spacing['2xl'], alignItems: 'center', gap: small ? 6 : 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <BadgeCheck size={18} color={c.icon} strokeWidth={2.2} />
            <Txt variant="callout" style={{ color: c.icon, fontWeight: '600' }}>Verified by Influnet</Txt>
          </View>
          <Txt variant={small ? 'title1' : 'display'} center accessibilityRole="header" style={{ color: c.ink }}>{name ? `You're verified, ${name}` : "You're verified"}</Txt>
        </Rise>
        <Rise clock={clock} at={LINE} style={{ marginTop: small ? 4 : 8, maxWidth: 310 }}>
          <Txt variant={small ? 'callout' : 'body'} center style={{ color: c.soft }}>Brands now know it is really you. Your verified tick shows on:</Txt>
        </Rise>
        <View style={{ flexDirection: 'row', alignSelf: 'stretch', justifyContent: 'center', gap: small ? 8 : 10, marginTop: small ? t.spacing.md : t.spacing.xl }}>
          {PLACES.map(({ icon: Icon, label }, i) => (
            <Rise key={label} clock={clock} at={PLACE + i * PLACE_GAP} from={0.7} style={{ flex: 1, maxWidth: 126, alignItems: 'center', gap: 7, borderRadius: 20, paddingVertical: small ? 10 : 15, paddingHorizontal: 4, backgroundColor: c.tile }}>
              <Icon size={22} color={c.icon} strokeWidth={2.2} />
              <Txt variant="footnote" center numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: c.ink, fontWeight: '600' }}>{label}</Txt>
            </Rise>
          ))}
        </View>
      </ScrollView>

      <Rise clock={clock} at={BUTTONS} style={{ paddingHorizontal: t.spacing['2xl'], paddingBottom: insets.bottom + 12, gap: 4 }}>
        <Button label="Go to dashboard" onPress={then(onDashboard)} labelColor={c.onButton} style={{ backgroundColor: c.button }} />
        <Button label="See my profile" variant="ghost" size="md" onPress={then(onSeeProfile)} labelColor={c.ink} />
      </Rise>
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
