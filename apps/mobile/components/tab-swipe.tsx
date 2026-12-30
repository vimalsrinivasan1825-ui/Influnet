/**
 * Swipe between tabs, like Instagram: swipe left for the next tab, right for
 * the previous one, and the new screen slides in from the side it sits on.
 *
 * The slide lives here, not in the navigator's `animation` option, because the
 * navigator's `shift` and `fade` hold a tab at opacity 0 until a native
 * animation finishes. When a redraw landed mid-animation the tab stayed at 0: a
 * blank page with only the tab bar, seen on Profile on an iPhone (2026-12-24).
 * This one only ever moves the page, never fades it, and the focused tab's own
 * style is always "in place, fully visible". Do not add opacity here.
 *
 * The page leans after the finger while it drags, so a swipe is felt from its
 * first moment, not only when the finger lifts. It leans a little and no more: the
 * next page cannot be drawn beside it without react-native-pager-view, a native
 * module this binary doesn't have.
 *
 * Conflicts are settled by thresholds and by who activates first:
 *  - Vertical scrolling fails this gesture after 14pt of vertical travel, so
 *    the page scroll is never stolen.
 *  - Horizontal rails (chips, campaign cards, the pipeline strip) use the
 *    gesture-handler ScrollView, which activates on the first few points of
 *    movement — well before this needs 20pt — so a rail keeps its own drags.
 */
import { useEffect, type ReactNode } from 'react';
import { useIsFocused } from 'expo-router';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { cubicBezier, runOnJS, useAnimatedStyle, useSharedValue, withDelay, withSequence, withTiming } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';

export const TAB_ORDER = ['home', 'requests', 'messages', 'projects', 'campaigns'] as const;

const tabIndex = (name?: string) => TAB_ORDER.indexOf(name as (typeof TAB_ORDER)[number]);

/** How far to the side a tab waits while another one is open. */
const REST_OFFSET = 36;
/** The furthest a page leans after the finger, and at the first and last tab. */
const LEAN = 64;
const LEAN_END = 18;
const SLIDE = cubicBezier(0.22, 1, 0.36, 1);

export function TabSwipe({
  routeName,
  activeRouteName,
  onNavigate,
  children,
}: {
  routeName: string;
  /** The open tab: decides which side this one waits on. */
  activeRouteName?: string;
  onNavigate: (name: string) => void;
  children: ReactNode;
}) {
  const focused = useIsFocused();
  const side = Math.sign(tabIndex(routeName) - tabIndex(activeRouteName));

  const i = tabIndex(routeName);
  const canNext = i >= 0 && i < TAB_ORDER.length - 1;
  const canPrev = i > 0;
  const go = (dir: 1 | -1) => {
    onNavigate(TAB_ORDER[i + dir]);
    void Haptics.selectionAsync();
  };

  const lean = useSharedValue(0);
  // Whatever became of the drag, a tab always opens straight.
  useEffect(() => {
    lean.value = 0;
  }, [focused, lean]);
  const leaning = useAnimatedStyle(() => ({ transform: [{ translateX: lean.value }] }));

  const pan = Gesture.Pan()
    .activeOffsetX([-20, 20])
    .failOffsetY([-14, 14])
    .onUpdate((e) => {
      const x = e.translationX;
      const most = (x < 0 ? canNext : canPrev) ? LEAN : LEAN_END;
      lean.value = Math.sign(x) * most * (1 - Math.exp(-Math.abs(x) / 130));
    })
    .onEnd((e) => {
      const far = Math.abs(e.translationX) > 64;
      const fast = Math.abs(e.velocityX) > 500 && e.velocityX * e.translationX > 0;
      const dir = e.translationX < 0 ? 1 : -1;
      if ((far || fast) && (dir === 1 ? canNext : canPrev)) {
        // Keeps going while the next tab opens, and comes back should it not.
        lean.value = withSequence(withTiming(-dir * LEAN * 1.3, { duration: 160 }), withDelay(500, withTiming(0, { duration: 160 })));
        runOnJS(go)(dir);
      } else {
        lean.value = withTiming(0, { duration: 200 });
      }
    })
    .onFinalize((_e, ok) => {
      if (!ok && lean.value !== 0) lean.value = withTiming(0, { duration: 200 });
    });

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        collapsable={false}
        style={{
          flex: 1,
          transform: [{ translateX: focused ? 0 : side * REST_OFFSET }],
          transitionProperty: 'transform',
          // Only the way in is animated; a tab goes to its side unseen.
          transitionDuration: focused ? 260 : 0,
          transitionTimingFunction: SLIDE,
        }}
      >
        <Animated.View style={[{ flex: 1 }, leaning]}>{children}</Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}
