/**
 * Mobile v3 step shell (docs/design/mobile-v3: `sx` + `wiz` + the `.kb` rules).
 *
 * One layout for sign-in, forgot password and every sign-up step: a tinted hero
 * that runs to the very top of the screen (no white band behind the status
 * bar), a back button + progress bar over it, a centred title, the fields, and
 * a black button that rides on the keyboard.
 *
 * Keyboard behaviour, as in the prototype: focus a field and the illustration
 * fades up and out, the title moves to the top and shrinks, the subtitle
 * hides, and the button sits straight on the keyboard. Tap anywhere that is
 * not a field and everything glides back. The lift is driven by one animated
 * value that follows the keyboard's own duration, so nothing blocks or jumps.
 *
 * The picture never costs the form its space. The words, the fields and the
 * button are measured, and the picture gets what is left, up to the prototype's
 * size: on a short phone, or with large text, it is smaller, and nothing has to
 * hide behind the button.
 *
 * The button is in the flow, inside KeyboardAvoider, which measures the real
 * keyboard top, so it is never covered on iOS or Android.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Heart, Sparkles, Star } from 'lucide-react-native';
import { Animated, Easing, Keyboard, Platform, Pressable, ScrollView, TextInput, View, useWindowDimensions } from 'react-native';
import RAnimated, { Easing as REasing, LayoutAnimationConfig, makeMutable, runOnUI, withTiming, type EntryExitAnimationFunction } from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowRight, ChevronLeft } from 'lucide-react-native';
import { InzuStay } from '@/components/inzu';
import { touchInzu, useInzu, type InzuCue } from '@/lib/inzu';
import { Button, EdgeFade, Txt } from '@/components/ui';
import { KeyboardAvoider, RevealFocusedInputProvider, useScrollFocusedInputIntoView } from '@/components/ui/keyboard-avoider';
import { useKeyboard } from '@/lib/use-keyboard';
import { V3Context } from '@/lib/v3-context';
import { CREATOR_PINK, Hero, Rise, mix, useV3 } from './v3-hero';

const slideDir = makeMutable<number>(1);

/** The least room the picture is given before the form scrolls instead. */
const MIN_GAP = 72;

/** Little 2D shapes that drift at the edges while the keyboard is up, so the empty
 *  space around a short step feels designed rather than bare. Sides only: the
 *  centre column belongs to the title and the field. */
const FLOATERS: { Icon: typeof Heart; x: number; y: number; size: number; delay: number; op: number; side: 'l' | 'r' }[] = [
  { Icon: Heart, x: 18, y: 6, size: 26, delay: 0, op: 0.5, side: 'l' },
  { Icon: Sparkles, x: 30, y: 44, size: 24, delay: 500, op: 0.55, side: 'r' },
  { Icon: Star, x: 16, y: 130, size: 20, delay: 900, op: 0.4, side: 'r' },
  { Icon: Sparkles, x: 14, y: 250, size: 22, delay: 300, op: 0.4, side: 'l' },
  { Icon: Heart, x: 20, y: 330, size: 20, delay: 1200, op: 0.35, side: 'r' },
  { Icon: Star, x: 12, y: 400, size: 24, delay: 700, op: 0.4, side: 'l' },
];

function Floater({ Icon, x, y, size, delay, op, side, accent }: (typeof FLOATERS)[number] & { accent: string }) {
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(t, { toValue: 1, duration: 2400, delay, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(t, { toValue: 0, duration: 2400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [t, delay]);
  return (
    <Animated.View
      style={{
        position: 'absolute',
        top: y,
        [side === 'l' ? 'left' : 'right']: x,
        opacity: op,
        transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, -10] }) }, { rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['-6deg', '8deg'] }) }],
      }}
    >
      <Icon size={size} color={accent} fill={accent} strokeWidth={1.5} />
    </Animated.View>
  );
}

function Floaters({ accent, top }: { accent: string; top: number }) {
  return (
    <View style={{ position: 'absolute', top, left: 0, right: 0, bottom: 0 }}>
      {FLOATERS.map((f, i) => (
        <Floater key={i} {...f} accent={accent} />
      ))}
    </View>
  );
}

export function V3Progress({ step, total, compact }: { step: number; total: number; compact?: boolean }) {
  const v = useV3();
  return (
    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ flex: 1, flexDirection: 'row', gap: 6 }} accessibilityLabel={`Step ${step + 1} of ${total}`}>
        {Array.from({ length: total }).map((_, i) => (
          <View key={i} style={{ flex: 1, height: 4, borderRadius: 3, backgroundColor: i <= step ? v.ink : v.dark ? 'rgba(255,255,255,0.22)' : compact ? v.ink + '29' : '#FFFFFF' }} />
        ))}
      </View>
      <Txt style={{ width: 34, textAlign: 'right', fontSize: 12.5, color: v.ink3 }}>{`${step + 1}/${total}`}</Txt>
    </View>
  );
}

export function V3Screen({
  art,
  artAspect,
  artHeight = 190,
  accent = CREATOR_PINK,
  title,
  sub,
  children,
  progress,
  onBack,
  cta,
  below,
  error,
  notice,
  inzu,
  inzuSide,
  hideBack,
  stepKey = 'one',
  dir = 1,
}: {
  art: number;
  artAspect: number;
  artHeight?: number;
  accent?: string;
  /** Use \n for the prototype's line break. */
  title: string;
  sub?: string;
  children: ReactNode;
  progress?: { step: number; total: number };
  onBack?: () => void;
  cta: { label: string; onPress: () => void; disabled?: boolean; loading?: boolean };
  /** Under the button, hidden while the keyboard is up (e.g. "New here? Create account"). */
  below?: ReactNode;
  error?: string | null;
  /** Pinned above the button, so it is seen however far the form is scrolled. */
  notice?: ReactNode;
  /** What Inzu says here. He stands on the button, over the free space above it. */
  inzu?: InzuCue | null;
  /** The side with nothing to press on this screen. */
  inzuSide?: 'left' | 'right';
  hideBack?: boolean;
  /** Changes when the step changes: the content slides, the header and button stay. */
  stepKey?: string | number;
  /** 1 = forward (slides in from the right), -1 = back. */
  dir?: 1 | -1;
}) {
  const v = useV3();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height: windowH } = useWindowDimensions();
  // The real box, not the window: on Android the two can differ by the system bars.
  // The largest seen, so a keyboard that resizes the window does not count. A browser
  // also changes size when its own bars come and go, and there the keyboard is known
  // before the size changes, so the size it has now is the right one.
  const [frameH, setFrameH] = useState(0);
  const H = frameH || windowH;
  // Both measured with the keyboard down, which is the only time the picture shows.
  const [footerH, setFooterH] = useState(0);
  const [form, setForm] = useState<{ key: string | number; h: number } | null>(null);
  const kb = useKeyboard();
  // The empty band between the form and the button, which is where Inzu fits.
  const [view, setView] = useState({ port: 0, form: 0 });
  const spare = Math.floor((view.port - view.form) / 2);
  const inzuOn = useInzu((s) => s.on);
  // Small where the form needs the room; it can then be scrolled clear of him.
  const inzuSize = Math.max(58, Math.min(118, spare + 4));
  const lift = useRef(new Animated.Value(0)).current;
  // The first step arrives with the navigator's own slide, so it only reveals;
  // later steps slide in as well.
  const first = useRef(true);
  useEffect(() => {
    first.current = false;
  }, []);

  // A new step starts with the keyboard down so its picture shows first; the step's
  // first field then takes focus a moment later and the keyboard rises on its own.
  const shownStep = useRef(stepKey);
  useEffect(() => {
    if (shownStep.current === stepKey) return;
    shownStep.current = stepKey;
    TextInput.State.currentlyFocusedInput?.()?.blur?.();
    Keyboard.dismiss();
  }, [stepKey]);

  useEffect(() => {
    Animated.timing(lift, { toValue: kb.shown ? 1 : 0, duration: kb.duration || 250, useNativeDriver: false }).start();
  }, [kb.shown, kb.duration, lift]);

  // Proportions of the 390x844 prototype, scaled to this phone.
  const s = Math.max(0.9, Math.min(1.2, H / 844));
  const headerH = insets.top + 50;
  const designGap = Math.round(336 * s - 84);
  const formH = form?.key === stepKey ? form.h : 0;
  const room = H - headerH - (footerH || insets.bottom + 78);
  const free = Math.floor(room - formH - 16);
  let rest = designGap;
  if (formH) {
    if (free >= MIN_GAP) rest = Math.min(designGap, free);
    // A long list scrolls whatever the picture does, so it keeps a picture and
    // gets close to half the screen. A form that only just misses gets the space.
    else rest = MIN_GAP - free > H * 0.25 ? Math.max(MIN_GAP, Math.min(designGap, Math.round(room - H * 0.46))) : MIN_GAP;
  }
  const heroH = headerH + rest + 34;
  const artTop = insets.top + (rest < 160 ? 52 : 76);
  // Down to the title. Only where there is air above the title does the faded edge
  // of the picture run on a little; on a tight screen it stops before the words.
  const slack = Math.max(0, free - rest) / 2;
  const artH = Math.round(Math.min(artHeight * 1.28 * s, headerH + rest + slack + Math.min(12, slack) - artTop));
  const restAnim = useRef(new Animated.Value(rest)).current;
  const settled = useRef<string | number | null>(null);
  useEffect(() => {
    // The first measurement lands before anything has faded in. Later ones (a code
    // box appearing, an error) glide.
    if (settled.current !== stepKey) {
      restAnim.setValue(rest);
      if (formH) settled.current = stepKey;
    } else {
      Animated.timing(restAnim, { toValue: rest, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
    }
  }, [rest, formH, stepKey, restAnim]);
  const gap = Animated.add(
    Animated.multiply(restAnim, lift.interpolate({ inputRange: [0, 1], outputRange: [1, 0] })),
    // With no back button and no progress bar, their row goes to the form.
    lift.interpolate({ inputRange: [0, 1], outputRange: [0, hideBack && !progress ? -14 : 22] }),
  );
  // Keyboard up: the picture goes, but a pink band stays so the top is never bare white.
  // Covers a quarter of the screen, fading softly into the page.
  const bandH = Math.round(H * 0.25);
  const heroOpacity = lift.interpolate({ inputRange: [0, 0.6], outputRange: [1, 0], extrapolate: 'clamp' });
  const bandOpacity = lift.interpolate({ inputRange: [0.2, 1], outputRange: [0, 1], extrapolate: 'clamp' });

  const scrollRef = useRef<ScrollView>(null);
  const viewportRef = useRef<View>(null);
  const offsetRef = useRef(0);
  const reveal = useScrollFocusedInputIntoView(scrollRef, viewportRef, offsetRef);

  const back = onBack ?? (() => router.back());
  // The slide direction lives in a shared value written during render, before the
  // keyed view is swapped. The OLD view's exit animation is read at removal, and
  // its props are from the previous render, so a plain `dir` prop made going back
  // exit the wrong way (both screens moved left): forward looked smooth, back
  // glitched. A worklet reading the shared value always sees the current direction.
  // Entering bakes `dir` into the worklet (the new view is rendered with the right
  // one). Leaving reads the shared value, written on the UI thread itself so it is
  // ordered before the exit animation starts; a JS-thread write raced it and made
  // the second forward step slide in from the left.
  useMemo(() => {
    runOnUI(() => {
      'worklet';
      slideDir.value = dir;
    })();
  }, [dir]);
  const enter: EntryExitAnimationFunction | undefined = first.current
    ? undefined
    : (values: any) => {
        'worklet';
        return {
          initialValues: { originX: values.targetOriginX + dir * values.windowWidth },
          animations: { originX: withTiming(values.targetOriginX, { duration: 330, easing: REasing.out(REasing.cubic) }) },
        };
      };
  const exit: EntryExitAnimationFunction = (values: any) => {
    'worklet';
    return {
      initialValues: { originX: values.currentOriginX },
      animations: { originX: withTiming(values.currentOriginX - slideDir.value * values.windowWidth, { duration: 330, easing: REasing.out(REasing.cubic) }) },
    };
  };

  return (
    <V3Context.Provider value={{ accent, compact: kb.shown }}>
      <View
        style={{ flex: 1, backgroundColor: v.bg }}
        onTouchStart={inzu !== undefined ? touchInzu : undefined}
        onLayout={(e) => {
          const h = Math.round(e.nativeEvent.layout.height);
          setFrameH((p) => (Platform.OS === 'web' && !kb.shown ? h : Math.max(p, h)));
        }}
      >
        <StatusBar style={v.dark ? 'light' : 'dark'} />
        <KeyboardAvoider>
          <View style={{ flex: 1 }}>
            {/* A step slides out when the next one comes, never when the whole sign-up leaves:
                a page kept on screen for that slide could stay there, white, over the next screen. */}
            <LayoutAnimationConfig skipExiting>
            <RAnimated.View key={stepKey} entering={enter} exiting={exit} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: v.bg }}>
              {/* Hero: a gradient from the very top of the screen that melts into the page. */}
              <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: heroH, opacity: heroOpacity }}>
                <Hero accent={accent} height={heroH} art={art} artTop={artTop} artHeight={artH} fadeArt artAspect={artAspect} glowTop={Math.round(heroH * 0.12)} />
              </Animated.View>
              <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: bandH, opacity: bandOpacity }}>
                <Svg width="100%" height={bandH}>
                  <Defs>
                    <LinearGradient id="band" x1="0" y1="0" x2="0" y2="1">
                      <Stop offset="0" stopColor={mix(accent, v.bg, 0.3)} />
                      <Stop offset="0.5" stopColor={mix(accent, v.bg, 0.16)} />
                      <Stop offset="0.8" stopColor={mix(accent, v.bg, 0.05)} />
                      <Stop offset="1" stopColor={v.bg} />
                    </LinearGradient>
                  </Defs>
                  <Rect x="0" y="0" width="100%" height={bandH} fill="url(#band)" />
                </Svg>
              </Animated.View>
              <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: bandOpacity }}>
                <Floaters accent={accent} top={headerH + 8} />
              </Animated.View>

              <Animated.View style={{ flex: 1, marginTop: Animated.add(gap, headerH) }}>
                <Pressable style={{ flex: 1 }} onPress={Keyboard.dismiss} accessible={false}>
                  <View ref={viewportRef} collapsable={false} style={{ flex: 1 }} onLayout={(e) => { const h = Math.round(e.nativeEvent.layout.height); setView((p) => (p.port === h ? p : { ...p, port: h })); }}>
                    <RevealFocusedInputProvider value={reveal}>
                      <ScrollView
                        ref={scrollRef}
                        onScroll={(e) => (offsetRef.current = e.nativeEvent.contentOffset.y)}
                        scrollEventThrottle={16}
                        keyboardShouldPersistTaps="handled"
                        showsVerticalScrollIndicator={false}
                        // Short content sits in the middle of the space between the
                        // art and the button, so nothing is left stranded at the top.
                        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, paddingBottom: inzuOn && inzu !== undefined && spare < inzuSize ? inzuSize : 16 }}
                      >
                        <View
                          onLayout={(e) => {
                            const h = Math.ceil(e.nativeEvent.layout.height);
                            setView((p) => (p.form === h ? p : { ...p, form: h }));
                            if (!kb.shown) setForm((p) => (p?.key === stepKey && p.h === h ? p : { key: stepKey, h }));
                          }}
                        >
                        <Rise delay={40} dy={22} noScale>
                          <Txt style={{ fontSize: kb.shown ? 28 : 32, lineHeight: kb.shown ? 32 : 36, fontWeight: '700', letterSpacing: -0.9, textAlign: 'center', color: v.ink }}>{title.replace(/[.,]/g, '')}</Txt>
                        </Rise>
                        {sub && !kb.shown ? (
                          <Rise delay={100} dy={22} noScale>
                            <Txt style={{ marginTop: 8, fontSize: 15.5, lineHeight: 23, textAlign: 'center', color: v.ink2 }}>{sub}</Txt>
                          </Rise>
                        ) : null}
                        <Rise delay={160} dy={26} noScale style={{ marginTop: kb.shown ? 12 : 20 }}>
                          {children}
                        </Rise>
                        {error ? (
                          <View style={{ marginTop: 14, backgroundColor: v.dark ? 'rgba(220,38,38,0.16)' : '#FDECEC', borderRadius: 14, padding: 12 }}>
                            <Txt style={{ fontSize: 13.5, lineHeight: 19, color: '#D93636', fontWeight: '500' }}>{error}</Txt>
                          </View>
                        ) : null}
                        </View>
                      </ScrollView>
                      <EdgeFade color={v.bg} height={16} />
                    </RevealFocusedInputProvider>
                  </View>
                </Pressable>
              </Animated.View>
            </RAnimated.View>
            </LayoutAnimationConfig>

            {/* Back + progress stay put while the content slides under them. */}
            <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: headerH, paddingTop: insets.top + 8, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12, zIndex: 5 }}>
              {!hideBack ? (
                <Pressable
                  onPress={back}
                  accessibilityRole="button"
                  accessibilityLabel="Back"
                  style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: v.card, borderWidth: 1, borderColor: v.line, alignItems: 'center', justifyContent: 'center' }}
                >
                  <ChevronLeft size={22} color={v.ink} />
                </Pressable>
              ) : null}
              {progress ? <V3Progress step={progress.step} total={progress.total} compact={kb.shown} /> : <View style={{ flex: 1 }} />}
            </View>

            {inzu !== undefined && view.port ? (
              <InzuStay cue={inzu} bottom={-9} size={inzuSize} side={inzuSide} inset={18} />
            ) : null}
          </View>

          <View
            onLayout={(e) => {
              const h = Math.ceil(e.nativeEvent.layout.height);
              if (!kb.shown) setFooterH(h);
            }}
            style={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: kb.shown ? 12 : insets.bottom + 14, gap: 12 }}
          >
            {notice}
            <Button
              label={cta.label}
              onPress={cta.onPress}
              disabled={cta.disabled}
              loading={cta.loading}
              icon={<ArrowRight size={18} color={v.onInk} />}
              iconPosition="right"
            />
            {!kb.shown ? below : null}
          </View>
        </KeyboardAvoider>
      </View>
    </V3Context.Provider>
  );
}
