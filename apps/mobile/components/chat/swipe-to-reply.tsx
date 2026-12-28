/**
 * Drag a message to the right to answer it. The arrow fills in as you pull and
 * the phone taps once when letting go will reply.
 *
 * Up and down still scrolls: this gives up after 12pt of vertical travel. The
 * chat screen keeps the phone's swipe-back on the screen edge only
 * (`fullScreenGestureEnabled: false` in app/_layout.tsx), or iOS 26 would take
 * the same drag and leave the chat.
 */
import { memo, type ReactNode } from 'react';
import { View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { CornerUpLeft } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';

const START = 14;
const PULL = 52;
const MAX = 74;

const tick = () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

export const SwipeToReply = memo(function SwipeToReply({ disabled, onReply, children }: { disabled?: boolean; onReply: () => void; children: ReactNode }) {
  const t = useTheme();
  const x = useSharedValue(0);
  const armed = useSharedValue(false);

  const pan = Gesture.Pan()
    .enabled(!disabled)
    .activeOffsetX(START)
    .failOffsetX(-10)
    .failOffsetY([-12, 12])
    .onUpdate((e) => {
      x.value = Math.min(MAX, Math.max(0, (e.translationX - START) * 0.8));
      const ready = x.value >= PULL;
      if (ready && !armed.value) runOnJS(tick)();
      armed.value = ready;
    })
    .onEnd(() => {
      if (armed.value) runOnJS(onReply)();
    })
    .onFinalize(() => {
      armed.value = false;
      x.value = withTiming(0, { duration: 200, easing: Easing.out(Easing.cubic) });
    });

  const moved = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const arrow = useAnimatedStyle(() => ({ opacity: Math.min(1, x.value / PULL) }));

  return (
    <GestureDetector gesture={pan}>
      <View collapsable={false}>
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 4, top: 0, bottom: 0, justifyContent: 'center' }, arrow]}>
          <View style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.surfaceCard, borderWidth: 1, borderColor: t.color.hairline }}>
            <CornerUpLeft size={17} color={t.color.brand} />
          </View>
        </Animated.View>
        <Animated.View style={moved}>{children}</Animated.View>
      </View>
    </GestureDetector>
  );
});
