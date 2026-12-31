/**
 * Sign-up options — mobile v3 (docs/design/mobile-v3: `auth`).
 *
 * The role's hero (creator steps out of the phone to take a gift, pink; brand
 * owner sends a paper plane to the creator, purple) with the logo tile on the
 * seam. One black primary (Create account), one soft secondary for returning
 * users, and chips that set expectations: email + mobile, about 2 minutes.
 * Apple / Google tiles come back here when they ship.
 */
import { useState } from 'react';
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowRight, Check, ChevronLeft, Mail, Phone } from 'lucide-react-native';
import { SchemeThemeProvider } from '@/lib/theme';
import { touchInzu, type InzuCue } from '@/lib/inzu';
import { InzuStay } from '@/components/inzu';
import { Button, Txt } from '@/components/ui';
import { LOGO_SOURCE } from '@/components/brand/logo';
import { BUSINESS_PURPLE, CREATOR_PINK, Hero, Rise, SeamTile, mix, useV3 } from '@/components/onboarding/v3-hero';

const CREATOR_ART = require('../../../assets/onboarding/v3/illus-phone.png');
const BUSINESS_ART = require('../../../assets/onboarding/v3/il-auth-b.png');

function Chip({ icon, label, accent }: { icon: React.ReactNode; label: string; accent?: string }) {
  const v = useV3();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        height: 32,
        paddingHorizontal: 13,
        borderRadius: 16,
        backgroundColor: accent ? mix(accent, v.bg, v.dark ? 0.18 : 0.12) : v.surface,
      }}
    >
      {icon}
      <Txt style={{ fontSize: 13, fontWeight: '600', color: accent ?? v.ink2 }}>{label}</Txt>
    </View>
  );
}

const START: InzuCue = { key: 'start', mood: 'hello', say: "I'll do it with you!" };

function Start() {
  const v = useV3();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height: windowH } = useWindowDimensions();
  // Measured, not guessed: the picture takes what the words and both buttons leave.
  const [frameH, setFrameH] = useState(0);
  const [copyH, setCopyH] = useState(0);
  const { role: param } = useLocalSearchParams<{ role?: string }>();
  const business = param === 'business';
  const accent = business ? BUSINESS_PURPLE : CREATOR_PINK;

  const room = (frameH || windowH) - insets.bottom - (copyH || 314) - 16;
  const heroH = Math.round(Math.max(insets.top + 190, Math.min(440, room)));
  const artTop = insets.top + 54;
  // The logo tile needs its own space under the picture. On a short phone it would
  // sit on the faces, so it goes and the picture takes the room.
  const withTile = Math.min(236, heroH - 94 - artTop + 6);
  const showTile = withTile >= 170;
  const artH = showTile ? withTile : Math.min(236, heroH - artTop);

  return (
    <View style={{ flex: 1, backgroundColor: v.bg }} onTouchStart={touchInzu} onLayout={(e) => setFrameH(Math.round(e.nativeEvent.layout.height))}>
      <StatusBar style={v.dark ? 'light' : 'dark'} />
      <ScrollView bounces={false} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: heroH, paddingBottom: insets.bottom + 16 }}>
      <Hero accent={accent} height={heroH} art={business ? BUSINESS_ART : CREATOR_ART} artTop={artTop} artHeight={artH} artAspect={business ? 900 / 661 : 900 / 701} glowTop={Math.round(heroH * 0.3)} />

      {showTile ? (
        <SeamTile top={heroH - 94}>
          <Image source={LOGO_SOURCE} style={{ width: 58, height: 58 }} contentFit="contain" accessibilityLabel="Influnet" />
        </SeamTile>
      ) : null}

      <Rise delay={0} dy={14}>
        <View onLayout={(e) => setCopyH(Math.ceil(e.nativeEvent.layout.height))} style={{ paddingTop: 16, paddingHorizontal: 20 }}>
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: 10 }}>
          <InzuStay cue={START} size={92} inset={16} above />
        </View>
        <Txt style={{ fontSize: 30, lineHeight: 34, fontWeight: '700', letterSpacing: -0.9, textAlign: 'center', color: v.ink }}>
          {business ? 'Your next campaign\nstarts here' : 'Your next brand deal\nstarts here'}
        </Txt>
        <View style={{ marginTop: 20 }}>
          <Button
            label="Create account"
            icon={<ArrowRight size={18} color={v.onInk} />}
            iconPosition="right"
            onPress={() => router.push(business ? '/signup/business' : '/signup/creator')}
          />
        </View>
        <View style={{ marginTop: 12 }}>
          <Button label="I already have an account" variant="secondary" style={{ borderWidth: 0, backgroundColor: v.surface }} onPress={() => router.push('/login')} />
        </View>
        <View style={{ marginTop: 16, flexDirection: 'row', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
          <Chip icon={<Mail size={14} color={v.ink2} />} label="Email" />
          <Chip icon={<Phone size={14} color={v.ink2} />} label="Mobile" />
          <Chip icon={<Check size={14} color={accent} strokeWidth={3} />} label="About 2 min" accent={accent} />
        </View>
        <Txt style={{ marginTop: 12, fontSize: 12.5, textAlign: 'center', color: v.ink3 }}>By continuing you accept the Terms & Privacy Policy</Txt>
        </View>
      </Rise>
      </ScrollView>

      <View style={{ position: 'absolute', top: insets.top + 8, left: 16, right: 16, flexDirection: 'row', alignItems: 'center', zIndex: 5 }}>
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: v.card, borderWidth: 1, borderColor: v.line, alignItems: 'center', justifyContent: 'center' }}
        >
          <ChevronLeft size={22} color={v.ink} />
        </Pressable>
        <Txt style={{ flex: 1, textAlign: 'center', fontSize: 12.5, color: v.ink3 }}>Step 2 of 2</Txt>
        <View style={{ width: 42 }} />
      </View>
    </View>
  );
}

export default function SignupStart() {
  return (
    <SchemeThemeProvider>
      <Start />
    </SchemeThemeProvider>
  );
}
