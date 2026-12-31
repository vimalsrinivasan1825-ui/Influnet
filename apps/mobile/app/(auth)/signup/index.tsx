/**
 * Creator or business — mobile v3 (docs/design/mobile-v3: `role`).
 *
 * Exactly two large choices. Each card is a flat illustration on its role's
 * tint, fading into a white caption: pink creator filming on a ring light,
 * purple brand owner at his shop counter. The pink/purple meaning is learned
 * here once and carried through the rest of sign-up.
 *
 * Tapping a card goes on to the sign-up options screen (./start) for that role.
 */
import { Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { ArrowRight, ChevronLeft } from 'lucide-react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { SchemeThemeProvider } from '@/lib/theme';
import { touchInzu, type InzuCue } from '@/lib/inzu';
import { InzuStay } from '@/components/inzu';
import { Txt } from '@/components/ui';
import { LOGO_SOURCE } from '@/components/brand/logo';
import { BuildStrip } from '@/components/build-strip';
import { BUSINESS_PURPLE, CREATOR_PINK, Rise, mix, useV3 } from '@/components/onboarding/v3-hero';

type Role = 'creator' | 'business';

const OPTIONS: { role: Role; title: string; sub: string; art: number; aspect: number; color: string }[] = [
  {
    role: 'creator',
    title: "I'm a creator",
    sub: 'Manage your brand deals, get paid',
    art: require('../../../assets/onboarding/v3/il-role-c.png'),
    aspect: 900 / 660,
    color: '#FF068E',
  },
  {
    role: 'business',
    title: "I'm a business",
    sub: 'Find creators, run campaigns',
    art: require('../../../assets/onboarding/v3/il-role-b.png'),
    aspect: 900 / 660,
    color: BUSINESS_PURPLE,
  },
];

const WHO: InzuCue = { key: 'who', mood: 'point', say: 'Which one?' };

function RoleChoice() {
  const v = useV3();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <View style={{ flex: 1, backgroundColor: v.bg }} onTouchStart={touchInzu}>
      <StatusBar style={v.dark ? 'light' : 'dark'} />
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: 20, paddingBottom: insets.bottom + 24 }} showsVerticalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 44 }}>
          {router.canGoBack() ? (
            <Pressable
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel="Back"
              style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: v.surface, alignItems: 'center', justifyContent: 'center' }}
            >
              <ChevronLeft size={22} color={v.ink} />
            </Pressable>
          ) : (
            <View style={{ width: 42 }} />
          )}
          <Image source={LOGO_SOURCE} style={{ width: 30, height: 30 }} contentFit="contain" accessibilityLabel="Influnet" />
          <View style={{ width: 42 }} />
        </View>

        <Rise delay={0} dy={12}>
          <Txt style={{ marginTop: 16, fontSize: 30, lineHeight: 34, fontWeight: '700', letterSpacing: -0.9, color: v.ink }}>{'Who are you\nhere as?'}</Txt>
          <Txt style={{ marginTop: 8, fontSize: 14.5, lineHeight: 22, color: v.ink2 }}>You can add the other side later.</Txt>
          <InzuStay cue={WHO} size={104} bottom={-20} inset={0} above />
        </Rise>

        {OPTIONS.map((o, i) => (
          <Rise key={o.role} delay={120 + i * 90} dy={14}>
            <Pressable
              onPress={() => {
                void Haptics.selectionAsync();
                router.push({ pathname: '/signup/start', params: { role: o.role } });
              }}
              accessibilityRole="button"
              accessibilityLabel={`${o.title}. ${o.sub}`}
              style={({ pressed }) => ({
                marginTop: i ? 14 : 22,
                borderRadius: 30,
                overflow: 'hidden',
                backgroundColor: v.card,
                borderWidth: 1,
                borderColor: v.line,
                shadowColor: '#10101C',
                shadowOpacity: v.dark ? 0.5 : 0.1,
                shadowRadius: 14,
                shadowOffset: { width: 0, height: 8 },
                elevation: 3,
                transform: [{ scale: pressed ? 0.98 : 1 }],
              })}
            >
              <View style={{ height: 208, alignItems: 'center', justifyContent: 'center' }}>
                <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
                  <Svg width="100%" height="100%">
                    <Defs>
                      <LinearGradient id={`rc${i}`} x1="0" y1="0" x2="0" y2="1">
                        <Stop offset="0" stopColor={mix(o.color, v.card, 0.24)} />
                        <Stop offset="0.7" stopColor={mix(o.color, v.card, 0.1)} />
                        <Stop offset="1" stopColor={v.card} />
                      </LinearGradient>
                    </Defs>
                    <Rect x={0} y={0} width="100%" height="100%" fill={`url(#rc${i})`} />
                  </Svg>
                </View>
                <Image source={o.art} style={{ height: 190, width: 190 * o.aspect, marginTop: 12 }} contentFit="contain" />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingTop: 6, paddingBottom: 18 }}>
                <View>
                  <Txt style={{ fontSize: 18, fontWeight: '700', letterSpacing: -0.3, color: v.ink }}>{o.title}</Txt>
                  <Txt style={{ marginTop: 4, fontSize: 13, color: v.ink3 }}>{o.sub}</Txt>
                </View>
                <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: o.color, alignItems: 'center', justifyContent: 'center' }}>
                  <ArrowRight size={20} color="#fff" />
                </View>
              </View>
            </Pressable>
          </Rise>
        ))}

        <Pressable onPress={() => router.push('/login')} hitSlop={8} accessibilityRole="button" style={{ alignItems: 'center', paddingVertical: 16 }}>
          <Txt style={{ fontSize: 14, color: v.ink2 }}>
            Already have an account? <Txt style={{ fontSize: 14, fontWeight: '600', color: v.ink }}>Log in</Txt>
          </Txt>
        </Pressable>
        <BuildStrip />
      </ScrollView>
    </View>
  );
}

export default function SignupRoleFork() {
  return (
    <SchemeThemeProvider>
      <RoleChoice />
    </SchemeThemeProvider>
  );
}
