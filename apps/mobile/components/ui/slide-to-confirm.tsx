/**
 * Slide to confirm: for the yes that moves a project on. A tap is too cheap a
 * gesture for "I approve this"; dragging the knob across makes it deliberate.
 *
 * At rest the knob keeps nudging to the right and three arrows run ahead of it, so
 * nobody has to guess the direction. It stops for good once touched, and never
 * starts for someone who has asked their phone for less motion.
 *
 * Releasing before 80% brings the knob back, and so does the end of a slide: what
 * follows is a card that can still be answered "no". Screen readers get a plain
 * "activate" action.
 */
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing, cancelAnimation, interpolate, runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue,
  withDelay, withRepeat, withSequence, withTiming, type SharedValue,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { ChevronRight, ChevronsRight } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { Txt } from './text';

const KNOB = 50;
const PAD = 4;
const NUDGE = 16;

/** One of the three arrows, lit as the wave passes it. */
function Arrow({ wave, at, color }: { wave: SharedValue<number>; at: number; color: string }) {
  const style = useAnimatedStyle(() => ({ opacity: interpolate(wave.value, [at - 0.25, at, at + 0.35], [0.25, 1, 0.25], 'clamp') }));
  return <Animated.View style={[{ marginLeft: at ? -9 : 0 }, style]}><ChevronRight size={19} strokeWidth={2.6} color={color} /></Animated.View>;
}

export function SlideToConfirm({ label, onConfirm, busy, disabled, tone = 'brand' }: {
  label: string;
  onConfirm: () => void;
  busy?: boolean;
  disabled?: boolean;
  /** `light`: a white track, for a coloured card. */
  tone?: 'brand' | 'light';
}) {
  const t = useTheme();
  const still = useReducedMotion();
  const [width, setWidth] = useState(0);
  const max = Math.max(0, width - KNOB - PAD * 2);
  const x = useSharedValue(0);
  const nudge = useSharedValue(0);
  const wave = useSharedValue(-0.4);
  const light = tone === 'light';
  const ink = light ? t.color.content : t.color.white;

  const fire = () => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onConfirm();
  };

  useEffect(() => {
    if (still || disabled || busy) return;
    nudge.value = withDelay(500, withRepeat(withSequence(
      withTiming(NUDGE, { duration: 520, easing: Easing.out(Easing.cubic) }),
      withTiming(0, { duration: 420, easing: Easing.inOut(Easing.quad) }),
      withTiming(0, { duration: 900 }),
    ), -1));
    wave.value = withDelay(500, withRepeat(withSequence(
      withTiming(1.4, { duration: 1100, easing: Easing.linear }), withTiming(-0.4, { duration: 0 }), withTiming(-0.4, { duration: 740 }),
    ), -1));
    return () => { cancelAnimation(nudge); cancelAnimation(wave); nudge.value = 0; wave.value = -0.4; };
  }, [still, disabled, busy, nudge, wave]);

  useEffect(() => { if (!busy) x.value = withTiming(0, { duration: 260 }); }, [busy, x]);

  const pan = Gesture.Pan()
    .enabled(!busy && !disabled && max > 0)
    .activeOffsetX(4)
    .failOffsetY([-16, 16])
    .hitSlop({ left: 12, right: 24, top: 10, bottom: 10 })
    .onStart(() => {
      cancelAnimation(nudge);
      nudge.value = withTiming(0, { duration: 120 });
    })
    .onUpdate((e) => { x.value = Math.min(max, Math.max(0, e.translationX)); })
    .onEnd(() => {
      if (x.value > max * 0.8) {
        x.value = withSequence(withTiming(max, { duration: 110 }), withDelay(260, withTiming(0, { duration: 280 })));
        runOnJS(fire)();
      } else {
        x.value = withTiming(0, { duration: 260 });
      }
    });

  const knobStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value + nudge.value }] }));
  const labelStyle = useAnimatedStyle(() => ({ opacity: max > 0 ? interpolate(x.value, [0, max * 0.6], [1, 0], 'clamp') : 1 }));
  const fillStyle = useAnimatedStyle(() => ({ width: x.value + nudge.value + KNOB + PAD * 2 }));
  const round = (KNOB + PAD * 2) / 2;

  return (
    <View
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled || !!busy, busy: !!busy }}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === 'activate' && !busy && !disabled) fire(); }}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ height: KNOB + PAD * 2, borderRadius: round, backgroundColor: light ? t.color.white : t.color.brand, justifyContent: 'center', overflow: 'hidden', opacity: disabled ? 0.45 : 1 }}
    >
      <Animated.View style={[{ position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: round, backgroundColor: light ? t.color.brandSoft : 'rgba(255,255,255,0.22)' }, fillStyle]} />
      <Animated.View style={[{ flexDirection: 'row', alignItems: 'center', paddingLeft: KNOB + PAD * 2 + NUDGE, paddingRight: 16 }, labelStyle]}>
        <Txt numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ flex: 1, color: ink, fontSize: 16, fontWeight: '600', textAlign: 'center' }}>{label}</Txt>
        {[0, 0.4, 0.8].map((at) => <Arrow key={at} wave={wave} at={at} color={light ? t.color.brand : t.color.white} />)}
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View style={[{ position: 'absolute', left: PAD, top: PAD, width: KNOB, height: KNOB, borderRadius: KNOB / 2, backgroundColor: light ? t.color.brand : t.color.white, alignItems: 'center', justifyContent: 'center', boxShadow: '0px 2px 8px rgba(17,17,20,0.2)' }, knobStyle]}>
          {busy ? <ActivityIndicator color={light ? t.color.white : t.color.brand} /> : <ChevronsRight size={25} color={light ? t.color.white : t.color.brand} strokeWidth={2.6} />}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}
