/**
 * The bottom tab bar: a detached glass pill that floats above the page.
 *
 * ── THE GLASS, AND WHY THERE ARE THREE OF IT ───────────────────────────
 *
 * React Native is not a browser: there is no `backdrop-filter`, so a view
 * cannot blur what is behind it with a style. Lowering the background's
 * opacity alone only shows the page through, sharp and busy. Real blur needs
 * a native view, and which one depends on the phone:
 *
 *  1. iOS 26+ → `GlassView` (expo-glass-effect), Apple's own Liquid Glass.
 *  2. Everything else with expo-blur in the binary → `BlurView`. iOS draws it
 *     natively; Android blurs a `BlurTargetView`, which must WRAP the content
 *     and must not contain the bar — so every tab screen is wrapped in
 *     `TabBlurTarget` (see app/(tabs)/_layout.tsx) and the bar blurs the
 *     focused one.
 *  3. A binary built before expo-blur was added → translucent white, no blur.
 *     JS reaches those phones over the air, and rendering a native view the
 *     binary does not have would crash, so blur is used only when the module
 *     is actually present (`requireOptionalNativeModule`).
 *
 * Around the blur: a bright 70% white rim and a soft lifted shadow
 * (`boxShadow`, which like CSS draws only outside the box — an Android
 * `elevation` would show through the glass as a grey smudge). iOS adds a 45%
 * white wash over its native blur, like the landing page nav; Android keeps
 * its wash light so the blur actually shows — see Glass() for the numbers.
 *
 * ── MOTION ───────────────────────────────────────────────────────────
 *
 * Reanimated CSS transitions on `transform` and `opacity` only. The pink pill
 * slides to the open tab, the ones it passes move aside, and the label fades in
 * as it lands. Nothing animates a width: see the note at the layers below.
 *
 * Scrolling down slides the whole bar off the bottom; scrolling up, or reaching
 * the end of the page, slides it back (lib/tab-bar-visibility.ts). It only
 * moves, never fades: iOS drops the Liquid Glass effect from a view whose
 * parent is transparent.
 *
 * ── WHY IT IS ABSOLUTELY POSITIONED ───────────────────────────────────
 *
 * In normal flow the bar is a sibling of the scene container in the
 * navigator's column, so it reserves its own band of the screen — and that
 * band had to be painted an opaque page-grey, which is a strip, not a floating
 * bar. Taking it out of flow lets the scene fill the whole screen and the page
 * run underneath, so the only thing over the content is the pill itself.
 *
 * Two consequences handled here:
 *  - `pointerEvents="box-none"` on the container, or the transparent margin
 *    around the pill would swallow taps meant for the content behind it.
 *  - The real measured height is reported through
 *    BottomTabBarHeightCallbackContext, which is what feeds
 *    BottomTabBarHeightContext — ScreenScroll reads it to keep the last card
 *    clear of the bar. A custom tabBar that never reports leaves that context
 *    on the library's estimate for a bar we do not render.
 */
import {
  createRef,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react';
import { Animated as Native, Easing, Platform, Pressable, StyleSheet, View, useWindowDimensions, type ViewStyle } from 'react-native';
import Animated, { cubicBezier } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { requireOptionalNativeModule } from 'expo';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { BlurTargetView, BlurView } from 'expo-blur';
import {
  BottomTabBarHeightCallbackContext,
  type BottomTabBarProps,
} from 'expo-router/js-tabs';
import { useIntro } from '@/lib/intro';
import { usePopupBusy } from '@/lib/popup-busy';
import { useTheme } from '@/lib/theme';
import { useTabBarVisibility } from '@/lib/tab-bar-visibility';
import { Txt } from '@/components/ui';
import { UpdateStrip } from '@/components/update-strip';

const SLOT = 48;
const GAP = 4;
const PAD = 9;
const ICON = 21;
const BAR_H = 66;
/** How far the bar sits above where it used to — the approved 6pt. */
const LIFT = 6;
/**
 * What the open tab needs for its longest label ("Campaigns": 78pt at 14 bold),
 * its icon and its padding. On a small phone the closed tabs give up width for
 * it; sharing out only what was left over cut the label to one letter.
 */
const OPEN_W = 138;
const SLOT_MIN = 28;
/** Below this width the bar also sits closer to the screen edges. */
const NARROW = 360;

const LIQUID = Platform.OS === 'ios' && isLiquidGlassAvailable();
const BLUR = requireOptionalNativeModule('ExpoBlur') != null;

const SLIDE = cubicBezier(0.22, 1, 0.36, 1);
const SLIDE_MS = 320;
/** Unselected tab circle: a neutral tint that reads on glass, not a solid grey. */
const IDLE_FILL = 'rgba(255,255,255,0.72)';
/** Idle icon: fully opaque so nothing scrolling underneath shows through it. */
const IDLE_ICON = '#4b4958';

// ── Blur targets (Android) ─────────────────────────────────────────────
// One per tab screen, keyed by route. The bar re-renders when one mounts or
// unmounts so a BlurView never points at a target that is not there yet.
const targets = new Map<string, RefObject<View | null>>();
const listeners = new Set<() => void>();
let version = 0;
const bump = () => {
  version += 1;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const getVersion = () => version;

/**
 * Wraps one tab screen so the bar can blur it on Android. A plain pass-through
 * where the blur does not need a target (iOS) or does not exist.
 */
export function TabBlurTarget({ routeKey, children }: { routeKey: string; children: ReactNode }) {
  const needed = BLUR && !LIQUID && Platform.OS === 'android';
  const [ref] = useState(() => {
    const r = createRef<View>();
    if (needed) targets.set(routeKey, r);
    return r;
  });
  useEffect(() => {
    if (!needed) return;
    targets.set(routeKey, ref);
    bump();
    return () => {
      if (targets.get(routeKey) === ref) targets.delete(routeKey);
      bump();
    };
  }, [needed, routeKey, ref]);

  if (!needed) return <>{children}</>;
  return (
    <BlurTargetView ref={ref} style={{ flex: 1 }} collapsable={false}>
      {children}
    </BlurTargetView>
  );
}

/** The glass behind the tabs, by what this phone can draw. See the top. */
function Glass({ routeKey }: { routeKey: string }) {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  const fill = [StyleSheet.absoluteFill, { borderRadius: BAR_H / 2, overflow: 'hidden' as const }];

  if (LIQUID) {
    return <GlassView style={fill} glassEffectStyle="regular" colorScheme="light" pointerEvents="none" />;
  }
  if (BLUR && Platform.OS === 'android') {
    /*
     * Android: expo-blur ties two things to `intensity` (ExpoBlurView.kt,
     * TintStyle.kt): the blur radius, in PIXELS, is intensity ÷
     * blurReductionFactor, and the tint is a white wash at intensity × a
     * per-tint alpha. The first version used tint "light" (0.78 → ~70% white)
     * at 90, plus a 45% white layer of our own: ~83% opaque white over a 22px
     * blur — on a 3× screen that's ~7pt of blur nobody could see.
     *
     * Now: tint "default" (0.44) at 60 → ~26% white and nothing on top, and
     * the radius set by the reduction factor instead of the intensity. On
     * Android 12+ the Dimezis view blurs through RenderEffect, which takes a
     * large radius: 60px. Below that it uses RenderScript, whose blur throws
     * past 25 — so 24px there.
     */
    const modernBlur = typeof Platform.Version === 'number' && Platform.Version >= 31;
    return (
      <View style={fill} pointerEvents="none">
        <BlurView
          style={StyleSheet.absoluteFill}
          tint="default"
          intensity={60}
          blurReductionFactor={modernBlur ? 1 : 2.5}
          blurMethod="dimezisBlurView"
          blurTarget={targets.get(routeKey)}
        />
      </View>
    );
  }
  if (BLUR) {
    return (
      <View style={fill} pointerEvents="none">
        <BlurView style={StyleSheet.absoluteFill} tint="light" intensity={60} />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(255,255,255,0.45)' }]} />
      </View>
    );
  }
  // The browser has a blur of its own.
  const web = Platform.OS === 'web' ? ({ backgroundColor: 'rgba(255,255,255,0.62)', backdropFilter: 'blur(22px)' } as ViewStyle) : null;
  return <View style={[fill, { backgroundColor: 'rgba(255,255,255,0.88)' }, web]} pointerEvents="none" />;
}

/**
 * Puts the other tabs' empty shells in place (components/tab-shell.tsx) once the
 * first is up, nothing covers it and the phone is idle, so there is something to slide in at once. The
 * screens themselves are built, and load, on their first visit.
 */
function usePreparedTabs(state: BottomTabBarProps['state'], navigation: BottomTabBarProps['navigation']) {
  // Kept outside the effect: each tab built is a navigator change, and starting
  // over on it would build the same one for ever.
  const left = useRef(state.routes.map((r) => r.name));
  const latest = useRef({ state, navigation });
  useEffect(() => {
    latest.current = { state, navigation };
  });
  const intro = useIntro((s) => s.playing);
  const covered = usePopupBusy((s) => s.open > 0);
  const opening = intro || covered;
  useEffect(() => {
    if (opening) return;
    let idle: number | undefined;
    let timer = setTimeout(function next() {
      const name = left.current[0];
      if (!name) return;
      const build = () => {
        left.current = left.current.slice(1);
        const { state: now, navigation: nav } = latest.current;
        if (now.routes[now.index].name !== name) nav.preload(name);
        timer = setTimeout(next, 350);
      };
      if (typeof requestIdleCallback === 'function') idle = requestIdleCallback(build, { timeout: 2000 });
      else build();
    }, 1500);
    return () => {
      clearTimeout(timer);
      if (idle !== undefined) cancelIdleCallback(idle);
    };
  }, [opening]);
}

/**
 * Slides the bar away and back. It hides at the start of every scroll down, so it
 * must cost that scroll nothing: no redraw of the bar (listened to, not read as
 * state), and moved by the native driver, which does not touch the layout tree.
 */
function SlidingBar({ onHeight, style, children }: { onHeight?: (height: number) => void; style: ViewStyle; children: ReactNode }) {
  const [away] = useState(() => new Native.Value(0));
  const height = useRef(0);
  useEffect(
    () =>
      useTabBarVisibility.subscribe(({ shown }) => {
        // Its own height, plus room for the shadow above it.
        Native.timing(away, {
          toValue: shown ? 0 : height.current + 24,
          duration: shown ? 320 : 240,
          easing: shown ? Easing.bezier(0.22, 1, 0.36, 1) : Easing.in(Easing.quad),
          useNativeDriver: true,
        }).start();
      }),
    [away],
  );
  return (
    <Native.View
      pointerEvents="box-none"
      onLayout={(e) => {
        height.current = e.nativeEvent.layout.height;
        onHeight?.(height.current);
      }}
      style={[style, { transform: [{ translateY: away }] }]}
    >
      {children}
    </Native.View>
  );
}

export function FloatingTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const reportHeight = useContext(BottomTabBarHeightCallbackContext);
  const [innerW, setInnerW] = useState(0);
  // A tab always opens with its bar, wherever the last one was left.
  useEffect(() => {
    useTabBarVisibility.getState().setShown(true);
  }, [state.index]);
  const n = state.routes.length;
  const { width: windowW } = useWindowDimensions();
  const room = innerW - (n - 1) * GAP;
  const slot = innerW && n > 1 ? Math.max(SLOT_MIN, Math.min(SLOT, Math.floor((room - OPEN_W) / (n - 1)))) : SLOT;
  const openW = Math.max(slot, room - (n - 1) * slot);

  // No transition for the first measurement — the focused tab should open at
  // launch already open, not grow in.
  const [animate, setAnimate] = useState(false);
  useEffect(() => {
    if (!innerW || animate) return;
    const id = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(id);
  }, [innerW, animate]);

  const edge = LIQUID ? 0 : 1;
  /** Where a tab starts: those after the open one stand aside for its label. */
  const at = (index: number) => index * (slot + GAP) + (index > state.index ? openW - slot : 0);
  const slide = (x: number) => ({
    transform: [{ translateX: x }],
    transitionProperty: 'transform' as const,
    transitionDuration: animate ? SLIDE_MS : 0,
    transitionTimingFunction: SLIDE,
  });
  usePreparedTabs(state, navigation);

  return (
    <SlidingBar
      onHeight={reportHeight}
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'transparent',
        paddingHorizontal: windowW < NARROW ? 10 : t.spacing.screen,
        paddingTop: t.spacing.sm,
        // The home-indicator gap on a notched phone (a fixed cushion
        // elsewhere), plus the lift.
        paddingBottom: (insets.bottom > 0 ? insets.bottom : t.spacing.md) + LIFT,
      }}
    >
      <UpdateStrip />
      <View
        onLayout={(e) => setInnerW(e.nativeEvent.layout.width - PAD * 2)}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: GAP,
          height: BAR_H,
          borderRadius: BAR_H / 2,
          paddingHorizontal: PAD,
          borderWidth: LIQUID ? 0 : 1,
          borderColor: 'rgba(255,255,255,0.7)',
          boxShadow: '0 12px 40px -12px rgba(23,20,29,0.28)',
        }}
      >
        <Glass routeKey={state.routes[state.index].key} />

        {/* Drawn in layers and moved with `transform` alone. The pink pill is one
            view that slides; growing a tab's width laid the bar out again on every
            frame, just while the page beside it was sliding. */}
        <View pointerEvents="none" style={{ position: 'absolute', left: PAD, top: (BAR_H - SLOT) / 2 - edge, right: PAD, height: SLOT, borderRadius: SLOT / 2, overflow: 'hidden' }}>
          {state.routes.map((route, index) => (
            <Animated.View key={route.key} style={[{ position: 'absolute', width: slot, height: SLOT, borderRadius: SLOT / 2, backgroundColor: IDLE_FILL }, slide(at(index))]} />
          ))}
          <Animated.View style={[{ position: 'absolute', width: openW, height: SLOT, borderRadius: SLOT / 2, backgroundColor: t.color.brand }, slide(state.index * (slot + GAP))]} />
          {state.routes.map((route, index) => {
            const { options } = descriptors[route.key];
            const focused = state.index === index;
            const badge = options.tabBarBadge;
            return (
              <Animated.View key={route.key} style={[{ position: 'absolute', width: openW, height: SLOT }, slide(at(index))]}>
                <TabFace
                  slot={slot}
                  animate={animate}
                  focused={focused}
                  label={typeof options.title === 'string' ? options.title : route.name}
                  badge={badge != null && badge !== '' ? String(badge) : null}
                  renderIcon={(color) => options.tabBarIcon?.({ focused, color, size: ICON })}
                />
              </Animated.View>
            );
          })}
        </View>

        {state.routes.map((route, index) => {
          const { options } = descriptors[route.key];
          const isFocused = state.index === index;
          const label = typeof options.title === 'string' ? options.title : route.name;
          const badge = options.tabBarBadge;

          const onPress = () => {
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!isFocused && !event.defaultPrevented) {
              navigation.navigate(route.name, route.params);
            }
          };

          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
              accessibilityRole="button"
              accessibilityState={{ selected: isFocused }}
              accessibilityLabel={badge != null && badge !== '' && !isFocused ? `${label}, ${badge} new` : label}
              hitSlop={4}
              style={{ width: isFocused ? openW : slot, height: SLOT }}
            />
          );
        })}
      </View>
    </SlidingBar>
  );
}

/** A tab's icon, label and count. The bar puts it in place. */
function TabFace({
  slot,
  animate,
  focused,
  label,
  badge,
  renderIcon,
}: {
  /** Width of a closed tab. */
  slot: number;
  animate: boolean;
  focused: boolean;
  label: string;
  badge: string | null;
  renderIcon: (color: string) => ReactNode;
}) {
  const t = useTheme();
  const on = focused ? 1 : 0;
  const ms = (d: number) => (animate ? d : 0);

  return (
    <>
      <Animated.View
        style={{
          position: 'absolute',
          top: (SLOT - ICON) / 2,
          left: (slot - ICON) / 2,
          width: ICON,
          height: ICON,
          transform: [{ translateX: on * (15 - (slot - ICON) / 2) }],
          transitionProperty: 'transform',
          transitionDuration: ms(SLIDE_MS),
          transitionTimingFunction: SLIDE,
        }}
      >
        <Animated.View style={{ position: 'absolute', opacity: 1 - on, transitionProperty: 'opacity', transitionDuration: ms(180) }}>
          {renderIcon(IDLE_ICON)}
        </Animated.View>
        <Animated.View style={{ position: 'absolute', opacity: on, transitionProperty: 'opacity', transitionDuration: ms(180) }}>
          {renderIcon(t.color.white)}
        </Animated.View>
      </Animated.View>
      <Animated.View
        style={{
          position: 'absolute',
          left: 15 + ICON + 8,
          top: 0,
          bottom: 0,
          justifyContent: 'center',
          opacity: on,
          transitionProperty: 'opacity',
          transitionDuration: ms(focused ? 180 : 80),
          transitionDelay: focused ? ms(110) : 0,
        }}
      >
        <Txt numberOfLines={1} maxFontSizeMultiplier={1} style={{ fontSize: 14, lineHeight: 18, fontWeight: '700', color: t.color.white }}>
          {label}
        </Txt>
      </Animated.View>
      {badge && !focused ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 3,
            left: slot - 20,
            minWidth: 17,
            height: 17,
            paddingHorizontal: 4,
            borderRadius: 9,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: t.color.brand2,
            borderWidth: 2,
            borderColor: t.color.surfaceCard,
          }}
        >
          <Txt style={{ color: t.color.white, fontSize: 9, lineHeight: 11, fontWeight: '800' }}>{badge}</Txt>
        </View>
      ) : null}
    </>
  );
}
