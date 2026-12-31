/**
 * The signed-out front door — mobile v3 (docs/design/mobile-v3: intro1-3).
 *
 * Three illustrated cards, each a tinted hero fading into the page, a glossy
 * object on the seam, then eyebrow / title / sub and one black Next button.
 * Back button and tappable progress segments let people re-read a card; Skip
 * jumps to the creator/business choice. A small "Log in" link stays under the
 * button for returning users.
 *
 * Follows the phone's light/dark setting (SchemeThemeProvider).
 */
import { useMemo, useRef, useState } from 'react';
import Animated, { SlideInLeft, SlideInRight, SlideOutLeft, SlideOutRight } from 'react-native-reanimated';
import { PanResponder, Pressable, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { ArrowRight, ChevronLeft } from 'lucide-react-native';
import { SchemeThemeProvider } from '@/lib/theme';
import { inzuSeen, useInzu, type InzuTalkCard } from '@/lib/inzu';
import { useIntro } from '@/lib/intro';
import { InzuReveal } from '@/components/inzu-reveal';
import { Button, Txt } from '@/components/ui';
import { CREATOR_PINK, Hero, Pop, Rise, useV3 } from '@/components/onboarding/v3-hero';

// What Influnet is for (owner, 2026-12-31): it manages the deals you get and shows
// you well to brands. It does not hand out projects, so nothing here may promise one.
const SLIDES = [
  {
    eyebrow: 'Your creator page',
    title: 'Show brands your\nbest side',
    sub: 'Your real numbers, your work and your price, all on one link.',
    art: require('../../assets/onboarding/v3/il-ob1.png'),
    aspect: 900 / 757,
    obj: require('../../assets/onboarding/v3/ob2.png'),
  },
  {
    eyebrow: 'Your brand deals',
    title: 'A brand wants you?\nSend your link',
    sub: 'They send the request there. Then you agree, shoot and deliver, step by step.',
    art: require('../../assets/onboarding/v3/il-ob2.png'),
    aspect: 900 / 757,
    obj: require('../../assets/onboarding/v3/ob5.png'),
  },
  {
    eyebrow: 'Your payment',
    title: 'Get paid inside\nthe project',
    sub: 'An advance before you shoot, the rest when the brand approves.',
    art: require('../../assets/onboarding/v3/il-ob3.png'),
    aspect: 900 / 757,
    obj: require('../../assets/onboarding/v3/ic5.png'),
  },
] as const;

const HELLO: InzuTalkCard = { mood: 'hello', say: "Hi, I'm Inzu!", more: "I'll help you set up.", options: [{ label: 'Say hi!', onPress: () => {} }] };
const metInzu = () => inzuSeen('met');

function Intro() {
  const v = useV3();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height: windowH } = useWindowDimensions();
  // The real box: on Android it can be shorter than the window by the system bars.
  const [frameH, setFrameH] = useState(0);
  const height = frameH || windowH;
  const [index, setIndex] = useState(0);
  const last = index === SLIDES.length - 1;
  const slide = SLIDES[index];
  // Said once on this phone, when the logo has gone.
  const intro = useIntro((s) => s.playing);
  const seen = useInzu((s) => s.seen);
  const on = useInzu((s) => s.on);
  const meet = on && !intro && !!seen && !seen.includes('met');

  // The prototype is drawn at 390x844: hero 470 of 844, copy starting 86 below
  // it. The hero then gives up whatever the copy and buttons really need, so a
  // larger text size or a shorter phone never pushes the copy under the button.
  // Both start as estimates and only ever grow, so changing slide cannot jump.
  const [copyH, setCopyH] = useState(156);
  const [footerH, setFooterH] = useState(insets.bottom + 112);
  const tall = height >= 760;
  const designH = tall ? Math.min(520, Math.max(400, height * 0.557)) : Math.max(330, height * 0.47);
  // What the copy and the buttons leave for the picture and the object on its edge.
  const top = height - footerH - 20 - copyH;
  // Under this there is no room for both, so the object goes and the picture stays.
  const showObj = top >= 300;
  const seam = showObj ? (tall ? 86 : 64) : 14;
  const heroH = Math.round(Math.max(insets.top + 120, Math.min(designH, top - seam)));
  const copyTop = heroH + seam;
  const artTop = insets.top + 44;
  const artH = heroH - artTop - (showObj ? 56 : 0);

  const indexRef = useRef(index);
  indexRef.current = index;
  const [dir, setDir] = useState<1 | -1>(1);
  const go = (i: number) => {
    void Haptics.selectionAsync();
    setDir(i >= indexRef.current ? 1 : -1);
    setIndex(Math.max(0, Math.min(SLIDES.length - 1, i)));
  };
  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 18 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
        onPanResponderRelease: (_, g) => {
          if (g.dx < -40 && indexRef.current < SLIDES.length - 1) go(indexRef.current + 1);
          else if (g.dx > 40 && indexRef.current > 0) go(indexRef.current - 1);
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  return (
    <View style={{ flex: 1, backgroundColor: v.bg }} onLayout={(e) => setFrameH(Math.round(e.nativeEvent.layout.height))} {...swipe.panHandlers}>
      <StatusBar style={v.dark ? 'light' : 'dark'} />
      <Animated.View key={index} entering={(dir === 1 ? SlideInRight : SlideInLeft).duration(320)} exiting={(dir === 1 ? SlideOutLeft : SlideOutRight).duration(320)} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
      <Hero accent={CREATOR_PINK} height={heroH} art={slide.art} artTop={artTop} artHeight={artH} artAspect={slide.aspect} glowTop={Math.round(heroH * 0.32)} />

      {/* Glossy object on the seam */}
      {showObj ? (
        <Pop style={{ position: 'absolute', alignSelf: 'center', top: heroH - 52, width: 110, height: 110, zIndex: 4 }}>
          <Image source={slide.obj} style={{ width: 110, height: 110 }} contentFit="contain" />
        </Pop>
      ) : null}

      {/* Copy */}
      <View
        onLayout={(e) => { const h = Math.ceil(e.nativeEvent.layout.height); setCopyH((p) => Math.max(p, h)); }}
        style={{ position: 'absolute', left: 0, right: 0, top: copyTop, paddingHorizontal: 28, alignItems: 'center' }}
      >
        <Rise delay={80} dy={10} noScale><Txt style={{ fontSize: 11, fontWeight: '600', letterSpacing: 1.3, textTransform: 'uppercase', color: CREATOR_PINK }}>{slide.eyebrow}</Txt></Rise>
        <Rise delay={140} dy={10} noScale><Txt style={{ marginTop: 12, fontSize: 30, lineHeight: 34, fontWeight: '700', letterSpacing: -0.9, textAlign: 'center', color: v.ink }}>{slide.title}</Txt></Rise>
        <Rise delay={200} dy={10} noScale><Txt style={{ marginTop: 12, fontSize: 14.5, lineHeight: 22, textAlign: 'center', color: v.ink2 }}>{slide.sub}</Txt></Rise>
      </View>

      </Animated.View>

      {/* Back · progress · skip */}
      <View style={{ position: 'absolute', top: insets.top + 8, left: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 12, zIndex: 5 }}>
        {index > 0 ? (
          <Pressable
            onPress={() => go(index - 1)}
            accessibilityRole="button"
            accessibilityLabel="Back"
            style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: v.card, borderWidth: 1, borderColor: v.line, alignItems: 'center', justifyContent: 'center' }}
          >
            <ChevronLeft size={22} color={v.ink} />
          </Pressable>
        ) : null}
        <View style={{ flex: 1, flexDirection: 'row', gap: 6 }} accessibilityLabel={`Step ${index + 1} of ${SLIDES.length}`}>
          {SLIDES.map((s, i) => (
            <Pressable key={s.eyebrow} onPress={() => go(i)} hitSlop={{ top: 8, bottom: 8 }} style={{ flex: 1, height: 18, justifyContent: 'center' }}>
              <View style={{ height: 4, borderRadius: 3, overflow: 'hidden', backgroundColor: v.ink + '24' }}>
                {i <= index ? <View style={{ flex: 1, backgroundColor: v.ink }} /> : null}
              </View>
            </Pressable>
          ))}
        </View>
        <Pressable onPress={() => router.push('/signup')} hitSlop={12} accessibilityRole="button" style={{ paddingVertical: 8, paddingHorizontal: 4 }}>
          <Txt style={{ fontSize: 13.5, fontWeight: '600', color: v.ink2 }}>Skip</Txt>
        </Pressable>
      </View>

      <View
        onLayout={(e) => { const h = Math.ceil(e.nativeEvent.layout.height) + insets.bottom + 14; setFooterH((p) => Math.max(p, h)); }}
        style={{ position: 'absolute', left: 20, right: 20, bottom: insets.bottom + 14, gap: 10 }}
      >
        <Button
          label={last ? 'Get started' : 'Next'}
          icon={<ArrowRight size={18} color={v.onInk} />}
          iconPosition="right"
          onPress={() => (last ? router.push('/signup') : go(index + 1))}
        />
        <Pressable onPress={() => router.push('/login')} hitSlop={8} accessibilityRole="button" style={{ alignItems: 'center', paddingVertical: 4 }}>
          <Txt style={{ fontSize: 14, color: v.ink2 }}>
            Already have an account? <Txt style={{ fontSize: 14, fontWeight: '600', color: v.ink }}>Log in</Txt>
          </Txt>
        </Pressable>
      </View>

      {meet ? <InzuReveal card={HELLO} onClose={metInzu} /> : null}
    </View>
  );
}

export default function Welcome() {
  return (
    <SchemeThemeProvider>
      <Intro />
    </SchemeThemeProvider>
  );
}
