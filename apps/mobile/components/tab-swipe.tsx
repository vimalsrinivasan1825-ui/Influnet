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
 * It is a fling, not a page you drag with your finger — a live-dragging pager
 * needs react-native-pager-view, a native module this binary doesn't have.
 *
 * Conflicts are settled by thresholds and by who activates first:
 *  - Vertical scrolling fails this gesture after 14pt of vertical travel, so
 *    the page scroll is never stolen.
 *  - Horizontal rails (chips, campaign cards, the pipeline strip) use the
 *    gesture-handler ScrollView, which activates on the first few points of
 *    movement — well before this needs 28pt — so a rail keeps its own drags.
 */
import type { ReactNode } from 'react';
import { useIsFocused } from 'expo-router';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { cubicBezier, runOnJS } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';

export const TAB_ORDER = ['home', 'requests', 'messages', 'projects', 'campaigns'] as const;

const tabIndex = (name?: string) => TAB_ORDER.indexOf(name as (typeof TAB_ORDER)[number]);

/** How far to the side a tab waits while another one is open. */
const REST_OFFSET = 24;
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

  const go = (dir: 1 | -1) => {
    const i = tabIndex(routeName);
    const next = TAB_ORDER[i + dir];
    if (i < 0 || !next) return;
    void Haptics.selectionAsync();
    onNavigate(next);
  };

  const pan = Gesture.Pan()
    .activeOffsetX([-28, 28])
    .failOffsetY([-14, 14])
    .onEnd((e) => {
      const far = Math.abs(e.translationX) > 80;
      const fast = Math.abs(e.velocityX) > 650;
      if (far || fast) runOnJS(go)(e.translationX < 0 ? 1 : -1);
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
          transitionDuration: focused ? 280 : 0,
          transitionTimingFunction: SLIDE,
        }}
      >
        {children}
      </Animated.View>
    </GestureDetector>
  );
}
