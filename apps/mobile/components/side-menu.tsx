/**
 * The menu that slides in from the left when the profile photo is tapped.
 *
 * Who you are and your badge on that badge's own moving colours, then the places
 * that are not tabs, then Settings and Switch account at the foot. The screen
 * behind does not move. A tap outside, a swipe left or Back closes it.
 *
 * It asks the server for nothing: its numbers are the ones Home already holds.
 */
import { useEffect, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useRouter, type Href } from 'expo-router';
import {
  AlarmClock, ArrowLeftRight, BadgeCheck, BookUser, Eye, Images, MousePointerClick,
  Search, Settings, Share2, Users, type LucideIcon,
} from 'lucide-react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, runOnJS, useAnimatedStyle, useFrameCallback, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { levelByNumber, LEVELS } from '@influnet/core';
import { formatCount } from '@/lib/format';
import { heroLook } from '@/lib/home-hero';
import { HOME_CACHE_KEY } from '@/lib/home-data';
import type { HomeData } from '@/lib/home-model';
import { peekFetchCache } from '@/lib/fetch-cache';
import { useLevelUp } from '@/lib/level-up';
import { useSession } from '@/lib/session';
import { useAccountSheet } from '@/lib/use-account-sheet';
import { closeSideMenu, menuAt, useSideMenu } from '@/lib/use-side-menu';
import { useIntro } from '@/lib/intro';
import { useTheme } from '@/lib/theme';
import { Avatar, Txt } from '@/components/ui';
import { HeroMotion } from './home-hero-motion';
import { Medal } from './level-up/medal';
import { ProBar } from './pro-bar';

const GLIDE = Easing.bezier(0.22, 1, 0.36, 1);
const PAD = 22;

function Row({ icon: Icon, title, hint, figure, onPress }: { icon: LucideIcon; title: string; hint?: string; figure?: string | null; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[title, figure, hint].filter(Boolean).join(', ')}
      style={({ pressed }) => ({
        minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: PAD, paddingVertical: 6,
        backgroundColor: pressed ? t.color.surfaceMuted : 'transparent',
      })}
    >
      <Icon size={22} color={t.color.content} />
      <View style={{ flex: 1 }}>
        <Txt variant="bodyStrong" numberOfLines={1}>{title}</Txt>
        {hint ? <Txt variant="footnote" tone="muted" numberOfLines={1}>{hint}</Txt> : null}
      </View>
      {figure ? <Txt variant="bodyStrong" style={{ color: t.color.brand, fontVariant: ['tabular-nums'] }}>{figure}</Txt> : null}
    </Pressable>
  );
}

function Rule() {
  const t = useTheme();
  return <View style={{ height: 1, marginHorizontal: PAD, marginVertical: 8, backgroundColor: t.color.hairline }} />;
}

export function SideMenu() {
  const open = useSideMenu((s) => s.open);
  const intro = useIntro((s) => s.playing);
  // Built a moment after the opening animation, when the phone is free, then kept.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (intro || ready) return;
    const timer = setTimeout(() => setReady(true), 600);
    return () => clearTimeout(timer);
  }, [intro, ready]);
  // Leaving the tabs (sign-out, another account) must not leave it open for the next time.
  useEffect(() => () => {
    menuAt.value = 0;
    useSideMenu.setState({ open: false, settled: false });
  }, []);
  return ready || open ? <Panel /> : null;
}

function Panel() {
  const open = useSideMenu((s) => s.open);
  const settled = useSideMenu((s) => s.settled);
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const still = useReducedMotion();
  const { width: screen, height } = useWindowDimensions();
  const width = Math.min(Math.round(screen * 0.86), 360);

  const profile = useSession((s) => s.profile);
  const levelUp = useLevelUp((s) => s.levelUp);
  const isCreator = profile?.role === 'influencer';
  const name = (isCreator ? null : profile?.company_name) ?? profile?.name ?? 'Your profile';
  const level = isCreator && levelUp ? levelByNumber(levelUp.level) : null;
  const verified = !isCreator && !!profile?.verified_badge;
  const look = heroLook(isCreator, level?.key);
  const numbers = peekFetchCache<HomeData>(HOME_CACHE_KEY);
  const views = numbers?.home?.attention?.profile_views;
  const taps = numbers?.home?.reach?.clicks;

  // ── In, out, and following a finger ──────────────────────────────
  const panel = useAnimatedStyle(() => ({ transform: [{ translateX: (menuAt.value - 1) * (width + 40) }] }));
  const dim = useAnimatedStyle(() => ({ opacity: menuAt.value }));
  const drag = Gesture.Pan()
    .activeOffsetX(-14)
    .failOffsetY([-14, 14])
    .onUpdate((e) => {
      menuAt.value = Math.min(1, Math.max(0, 1 + e.translationX / width));
    })
    .onEnd((e) => {
      if (e.translationX < -width * 0.25 || e.velocityX < -600) runOnJS(closeSideMenu)();
      else menuAt.value = withTiming(1, { duration: 220, easing: GLIDE });
    });

  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeSideMenu();
      return true;
    });
    return () => sub.remove();
  }, [open]);

  // ── The badge's own background, moving once the menu is in ─
  const clock = useSharedValue(3);
  const frame = useFrameCallback((f) => {
    clock.value += Math.min(60, f.timeSincePreviousFrame ?? 0) / 1000;
  }, false);
  useEffect(() => {
    frame.setActive(settled && !still);
    return () => frame.setActive(false);
  }, [frame, settled, still]);

  const go = (href: Href) => {
    router.push(href);
    closeSideMenu();
  };
  const switchAccount = () => {
    closeSideMenu();
    useAccountSheet.getState().open();
  };

  const small = screen < 350 || height < 640;
  const art = small ? 96 : 120;
  const top = insets.top + 12;
  const headH = top + (small ? 142 : 162);

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 50 }]} accessibilityViewIsModal={open} accessibilityElementsHidden={!open} importantForAccessibility={open ? 'yes' : 'no-hide-descendants'} pointerEvents={open ? 'auto' : 'none'}>
      {open ? <StatusBar style="light" /> : null}
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(12,12,18,0.5)' }, dim]}>
        <Pressable style={{ flex: 1 }} onPress={closeSideMenu} accessibilityRole="button" accessibilityLabel="Close menu" />
      </Animated.View>

      <GestureDetector gesture={drag}>
        <Animated.View
          collapsable={false}
          style={[{ position: 'absolute', left: 0, top: 0, bottom: 0, width, backgroundColor: t.color.surface, boxShadow: '10px 0 36px -10px rgba(0,0,0,0.4)' }, panel]}
        >
          <View style={{ height: headH, borderBottomRightRadius: 30, overflow: 'hidden', backgroundColor: look.deep }}>
            <HeroMotion key={look.key} clock={clock} look={look} w={width} h={headH} x={width - 14 - art / 2} y={top + art / 2} />
            <View style={{ position: 'absolute', left: PAD, right: 14, top, bottom: 14, flexDirection: 'row' }}>
              <Pressable
                onPress={() => go('/profile')}
                accessibilityRole="button"
                accessibilityLabel={`${name}. View profile`}
                style={({ pressed }) => ({ flex: 1, justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}
              >
                <View style={{ alignSelf: 'flex-start', borderRadius: 40, borderWidth: 2.5, borderColor: t.color.white, marginBottom: 10 }}>
                  <Avatar uri={isCreator ? profile?.avatar_url : profile?.logo_url} name={name} size={small ? 56 : 68} />
                </View>
                <Txt variant="title2" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ color: t.color.white, fontWeight: '800' }}>{name}</Txt>
                <Txt variant="footnote" style={{ color: t.color.white, fontWeight: '600' }}>View profile</Txt>
              </Pressable>
              {level ? (
                <Pressable
                  onPress={() => go('/level' as Href)}
                  accessibilityRole="button"
                  accessibilityLabel={`${level.name}. Level ${level.level} of ${LEVELS.length}`}
                  style={{ width: art + 8, alignItems: 'center' }}
                >
                  <Medal level={level.key} size={art} alive paused={!settled} />
                  <Txt variant="footnote" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: t.color.white, fontWeight: '800' }}>{level.name}</Txt>
                  <Txt variant="caption" style={{ color: t.color.white, fontWeight: '600' }}>Level {level.level}</Txt>
                </Pressable>
              ) : verified ? (
                <View style={{ width: art + 8, alignItems: 'center' }}>
                  <Medal badge="verified" size={art} alive paused={!settled} />
                  <Txt variant="footnote" style={{ color: t.color.white, fontWeight: '800' }}>Verified</Txt>
                </View>
              ) : null}
            </View>
          </View>

          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingVertical: 10 }} showsVerticalScrollIndicator={false}>
            <Row
              icon={Eye}
              title={isCreator ? 'Profile views' : 'Page views'}
              hint="Last 30 days"
              figure={views == null ? null : formatCount(views)}
              onPress={() => go(isCreator ? '/profile-viewers' : { pathname: '/insights', params: { show: 'profile' } })}
            />
            {isCreator ? (
              <>
                <Row icon={MousePointerClick} title="Link taps" figure={taps == null ? null : formatCount(taps)} onPress={() => go({ pathname: '/insights', params: { show: 'visitors' } })} />
                <Rule />
                <Row icon={Images} title="Portfolio" onPress={() => go('/portfolio')} />
                <Row icon={Share2} title="Social accounts" onPress={() => go('/social-accounts')} />
                <Row icon={BookUser} title="Contacts" onPress={() => go('/contacts')} />
                <Row icon={AlarmClock} title="Reminders" onPress={() => go('/reminders')} />
              </>
            ) : (
              <>
                <Rule />
                <Row icon={Search} title="Find a creator" onPress={() => go('/search')} />
                <Row icon={Users} title="Connections" onPress={() => go('/connections')} />
                <Row icon={BadgeCheck} title="Verify business email" onPress={() => go('/verify-business-email' as Href)} />
              </>
            )}
            <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 14 }}>
              <ProBar onOpen={closeSideMenu} paused={!settled} />
            </View>
          </ScrollView>

          <View style={{ borderTopWidth: 1, borderTopColor: t.color.hairline, paddingTop: 6, paddingBottom: Math.max(insets.bottom, 10) }}>
            <Row icon={Settings} title="Settings and privacy" onPress={() => go('/settings')} />
            <Row icon={ArrowLeftRight} title="Switch account" onPress={switchAccount} />
          </View>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}
