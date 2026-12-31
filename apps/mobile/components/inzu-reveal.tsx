/**
 * The first time someone meets Inzu (owner, 2026-12-31): only his shadow, a few words that
 * ask who it is, and a ribbon across him. Touch the ribbon and it flies off to the right, he
 * pops into colour and says hi. Once on a phone, on Welcome or on Home.
 *
 * Fills its parent, so render it last, at the root.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, BackHandler, Easing, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import Reanimated, { FadeIn, FadeOut, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { InzuTalkCard } from '@/lib/inzu';
import { useTheme } from '@/lib/theme';
import { Burst, spring, track, useMoment, useRise } from '@/components/landing';
import { InzuPicture, InzuShadow, onTouch, useHop } from '@/components/inzu';
import { TalkBubble, TalkButtons } from '@/components/inzu-talk';
import { Txt } from '@/components/ui/text';

const TEASE = ['Psst… someone is here!', 'Can you guess who?', 'Your new companion!'];
const TEASE_MS = 1700;

/** The ribbon is off him, and he pops. */
const POP = 230;
const NATIVE = Platform.OS !== 'web';

function Ribbon({ width }: { width: number }) {
  const loop = { position: 'absolute' as const, top: -13, width: 58, height: 44, borderRadius: 22, backgroundColor: '#FF5FA8', borderWidth: 9, borderColor: '#D9006F' };
  const tail = { position: 'absolute' as const, top: 26, width: 21, height: 54, backgroundColor: '#C10063', borderRadius: 4 };
  const mid = width / 2;
  return (
    <View style={{ width, height: 56, justifyContent: 'center' }}>
      <View style={{ position: 'absolute', left: 0, right: 0, top: 4, bottom: 4, backgroundColor: '#FF2E88' }} />
      <View style={{ position: 'absolute', left: 0, right: 0, top: 9, height: 3, backgroundColor: '#FF8FC0' }} />
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 9, height: 3, backgroundColor: '#FF8FC0' }} />
      <View style={[tail, { left: mid - 31, transform: [{ rotate: '20deg' }] }]} />
      <View style={[tail, { left: mid + 10, transform: [{ rotate: '-20deg' }] }]} />
      <View style={{ position: 'absolute', left: 0, right: 0, top: 6, height: 44 }}>
        <View style={[loop, { top: 0, left: mid - 62, transform: [{ rotate: '14deg' }] }]} />
        <View style={[loop, { top: 0, left: mid + 4, transform: [{ rotate: '-14deg' }] }]} />
      </View>
      <View style={{ position: 'absolute', left: mid - 16, width: 32, height: 36, borderRadius: 11, backgroundColor: '#FF2E88', borderWidth: 3, borderColor: '#D9006F' }} />
    </View>
  );
}

export function InzuReveal({ card, onClose }: { card: InzuTalkCard; onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const still = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [line, setLine] = useState(0);
  const size = Math.round(Math.min(270, height * 0.32));
  const dark = t.scheme === 'dark';
  const hop = useHop(size, still);
  const { jump } = hop;
  const { clock } = useMoment({ length: 1500, still, ready: open, beats: [[POP, () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)]] });
  const [fly] = useState(() => ({
    off: track(clock, 0, 460, (p) => p * p),
    shade: track(clock, POP, 90, (p) => 1 - p),
    him: track(clock, POP, 60, (p) => p),
    pop: track(clock, POP, 640, (p) => 0.72 + 0.28 * spring(p)),
  }));
  const words = useRise(clock, POP + 220, 14, 0.7);
  const buttons = useRise(clock, POP + 420, 30);

  // He shifts a little under the ribbon with every message, and the ribbon asks to be touched.
  const nudge = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (open) return;
    if (line < TEASE.length - 1) {
      const timer = setTimeout(() => setLine((l) => l + 1), TEASE_MS);
      if (line) jump();
      return () => clearTimeout(timer);
    }
    jump();
    if (still) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(700),
      Animated.timing(nudge, { toValue: 1, duration: 260, easing: Easing.out(Easing.quad), useNativeDriver: NATIVE }),
      Animated.spring(nudge, { toValue: 0, speed: 14, bounciness: 14, useNativeDriver: NATIVE }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [line, open, still, jump, nudge]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);

  const pull = useCallback(() => {
    if (open) return jump();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setOpen(true);
  }, [open, jump]);

  const long = width * 1.3;
  return (
    <Reanimated.View entering={FadeIn.duration(220)} exiting={FadeOut.duration(180)} style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      {/* Takes the touches: the page behind is not for now. */}
      <Pressable accessible={false} style={[StyleSheet.absoluteFill, { backgroundColor: dark ? 'rgba(24,8,17,0.97)' : 'rgba(255,232,243,0.985)' }]} />
      <View pointerEvents="box-none" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 70 }}>
        <View pointerEvents="none" style={{ height: 124, justifyContent: 'flex-end', marginBottom: 20 }}>
          {open ? (
            <Animated.View style={words}><TalkBubble say={card.say} more={card.more} /></Animated.View>
          ) : (
            <Reanimated.View key={line} entering={FadeIn.duration(200)} accessibilityLiveRegion="polite"><TalkBubble say={TEASE[line]} /></Reanimated.View>
          )}
        </View>
        <Pressable {...onTouch(pull)} accessibilityRole="button" accessibilityLabel={open ? 'Inzu' : 'Take the ribbon off'} style={{ width: size, height: size, alignItems: 'center' }}>
          <Animated.View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 0, opacity: hop.near, transform: [{ scaleX: hop.near }] }}>
            <InzuShadow size={size} />
          </Animated.View>
          {open ? <View style={{ position: 'absolute', top: size / 2, left: size / 2 }}><Burst clock={clock} at={POP} size={size * 0.78} colors={['#FF2E88', '#FFC93C', '#7B4DFF', '#FF8FC0']} /></View> : null}
          <Animated.View style={{ transformOrigin: '50% 100%', width: size, height: size, transform: [{ translateY: hop.y }, { scaleY: hop.tall }] }}>
            <Animated.View style={{ position: 'absolute', opacity: open ? fly.shade : 1 }}><InzuPicture mood={card.mood} size={size} shade={dark ? '#000000' : '#4A1230'} /></Animated.View>
            <Animated.View style={{ position: 'absolute', transformOrigin: '50% 100%', opacity: open ? fly.him : 0, transform: [{ scale: open ? fly.pop : 1 }] }}><InzuPicture mood={card.mood} size={size} /></Animated.View>
          </Animated.View>
          <Animated.View
            style={{
              position: 'absolute', top: size * 0.56, left: (size - long) / 2,
              transform: [
                { translateX: open ? fly.off.interpolate({ inputRange: [0, 1], outputRange: [0, width * 1.25] }) : nudge.interpolate({ inputRange: [0, 1], outputRange: [0, 16] }) },
                { rotate: '-5deg' },
              ],
            }}
          >
            <Ribbon width={long} />
          </Animated.View>
        </Pressable>
      </View>
      {open ? (
        <TalkButtons card={card} onClose={onClose} style={buttons} />
      ) : (
        <View pointerEvents="none" style={{ position: 'absolute', left: 20, right: 20, bottom: insets.bottom + 52 }}>
          <Txt center style={{ fontSize: 18, fontWeight: '700', letterSpacing: -0.3, color: t.color.brand }}>Tap the ribbon</Txt>
        </View>
      )}
    </Reanimated.View>
  );
}
