/**
 * A card that comes up from the bottom with a medal standing on its top edge.
 * Used when the app opens ("You're at Level 3") and when a badge or level is
 * tapped. X, a tap outside, a swipe down or Back closes it.
 *
 * Fills its parent, so render it last, at the root of the screen.
 */
import { useEffect, type ReactNode } from 'react';
import { BackHandler, Pressable, StyleSheet, View } from 'react-native';
import { X } from 'lucide-react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, FadeIn, FadeOut, runOnJS, SlideInDown, SlideOutDown, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useTheme } from '@/lib/theme';

/** Fast, then settling, and never past the end: nothing here bounces. */
const GLIDE = Easing.bezier(0.22, 1, 0.36, 1);

/** How much of the medal rises above the card. */
const RISE = 104;

export function MedalPopup({ medal, short, ground, head, children, onClose }: {
  /** About 176 points tall, or give `short`. */
  medal: ReactNode;
  /** A picture this many points tall, under 156: it stands half on the card. */
  short?: number;
  /** The colour behind the heading, usually a TintGround. */
  ground: ReactNode;
  head: ReactNode;
  children: ReactNode;
  onClose: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const still = useReducedMotion();
  const drag = useSharedValue(0);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);

  const pan = Gesture.Pan()
    .activeOffsetY(12)
    .onUpdate((e) => {
      drag.value = Math.max(0, e.translationY);
    })
    .onEnd((e) => {
      if (e.translationY > 90 || e.velocityY > 800) runOnJS(onClose)();
      else drag.value = withTiming(0, { duration: 260, easing: GLIDE });
    });
  const moved = useAnimatedStyle(() => ({ transform: [{ translateY: drag.value }] }));

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Animated.View entering={FadeIn.duration(220)} exiting={FadeOut.duration(180)} style={StyleSheet.absoluteFill}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(12,12,18,0.45)' }} />
      </Animated.View>
      <Animated.View
        entering={still ? FadeIn : SlideInDown.duration(560).easing(GLIDE)}
        exiting={still ? FadeOut : SlideOutDown.duration(260).easing(Easing.in(Easing.cubic))}
        style={{ position: 'absolute', left: 14, right: 14, bottom: insets.bottom + 14 }}
      >
        <GestureDetector gesture={pan}>
          <Animated.View style={moved}>
            {/* The medal stands on the card's edge, so it sits outside the clip. */}
            <View pointerEvents="box-none" style={{ alignItems: 'center', height: RISE, paddingTop: short ? RISE - short / 2 : 0, zIndex: 2 }}>{medal}</View>
            <View style={{ borderRadius: 34, overflow: 'hidden', backgroundColor: t.color.surfaceCard }}>
              <View style={{ paddingTop: 78, paddingHorizontal: t.spacing.xl, paddingBottom: t.spacing.lg, alignItems: 'center' }}>
                {ground}
                {head}
              </View>
              <View style={{ padding: t.spacing.xl, paddingTop: t.spacing.md, gap: t.spacing.lg }}>{children}</View>
              <Pressable
                onPress={onClose}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Close"
                style={{ position: 'absolute', top: 14, right: 14, width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.85)' }}
              >
                <X size={18} strokeWidth={2.4} color={t.color.content} />
              </Pressable>
            </View>
          </Animated.View>
        </GestureDetector>
      </Animated.View>
    </View>
  );
}
