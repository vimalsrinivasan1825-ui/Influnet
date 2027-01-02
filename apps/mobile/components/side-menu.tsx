/**
 * The menu that slides in from the left when the profile photo is tapped.
 *
 * Who you are, then what you have earned (a creator's level and badges, a
 * business's numbers), then the places that are not tabs, then Settings and
 * Switch account at the foot. The cross, a tap outside, a swipe left or Back
 * closes it. A row waits for it to be out of sight before opening its screen.
 */
import { memo, useEffect, useLayoutEffect, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useRouter, type Href } from 'expo-router';
import {
  AlarmClock, ArrowLeftRight, BadgeCheck, BookUser, ChevronRight, CircleHelp, Eye, Images, Megaphone,
  Search, Settings, Share2, Star, Wallet, X, type LucideIcon,
} from 'lucide-react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { formatCompactCurrency, formatCount } from '@/lib/format';
import { campaignsKey, HOME_CACHE_KEY } from '@/lib/home-data';
import type { HomeData } from '@/lib/home-model';
import { peekFetchCache } from '@/lib/fetch-cache';
import { levelByNumber } from '@influnet/core';
import { useInstagramLocked } from '@/lib/app-cards';
import { rateApp, useAppRated } from '@/lib/app-rating';
import { useLevelUp } from '@/lib/level-up';
import { useSession } from '@/lib/session';
import { useAccountSheet } from '@/lib/use-account-sheet';
import { useEntitlements } from '@/lib/use-entitlements';
import { closeSideMenu, dropMenu, menuAt, resetSideMenu, slideMenu, useSideMenu } from '@/lib/use-side-menu';
import { useIntro } from '@/lib/intro';
import { usePopupBusy } from '@/lib/popup-busy';
import { useTheme } from '@/lib/theme';
import { Avatar, Txt, VerifiedBadge } from '@/components/ui';
import { ProBar } from './pro-bar';
import { ProChip } from './pro/gold';
import { ProRing } from './pro/pro-ring';
import { BusinessCard, LevelStrip, MenuGround, VerifyStrip, useMenuClock } from './side-menu-top';

const PAD = 22;

function Row({ icon: Icon, title, hint, figure, height, onPress }: { icon: LucideIcon; title: string; hint?: string; figure?: string | null; height: number; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[title, figure, hint].filter(Boolean).join(', ')}
      style={({ pressed }) => ({
        minHeight: height, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: PAD,
        backgroundColor: pressed ? t.color.hairline : 'transparent',
      })}
    >
      <Icon size={20} color={t.color.content} />
      <Txt variant="callout" numberOfLines={1} style={{ flexShrink: 1, fontWeight: '600' }}>{title}</Txt>
      {hint ? <Txt variant="caption" tone="muted" numberOfLines={1} style={{ marginLeft: -6 }}>{hint}</Txt> : null}
      <View style={{ flex: 1 }} />
      {figure ? <Txt variant="callout" style={{ color: t.color.brand, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{figure}</Txt> : null}
    </Pressable>
  );
}

function Rule() {
  const t = useTheme();
  return <View style={{ height: 1, marginHorizontal: PAD, marginVertical: 5, backgroundColor: t.color.hairlineStrong }} />;
}

export function SideMenu() {
  const shown = useSideMenu((s) => s.shown);
  const intro = useIntro((s) => s.playing);
  const covered = usePopupBusy((s) => s.open > 0);
  // Built a moment after the opening animation or a pop-up, when the phone is free, then kept.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (intro || covered || ready) return;
    const timer = setTimeout(() => setReady(true), 600);
    return () => clearTimeout(timer);
  }, [intro, covered, ready]);
  // Leaving the tabs (sign-out, another account) must not leave it open for the next time.
  useEffect(() => resetSideMenu, []);
  return ready || shown ? <Panel /> : null;
}

function Panel() {
  const open = useSideMenu((s) => s.open);
  const shown = useSideMenu((s) => s.shown);
  const t = useTheme();
  const { width: screen } = useWindowDimensions();
  const width = Math.min(Math.round(screen * 0.86), 360);

  // ── In, out, and following a finger ──────────────────────────────
  const panel = useAnimatedStyle(() => ({ transform: [{ translateX: (menuAt.value - 1) * (width + 40) }] }));
  const dim = useAnimatedStyle(() => ({ opacity: menuAt.value }));
  useLayoutEffect(() => {
    if (shown) slideMenu(open);
  }, [open, shown]);

  const dragging = useSharedValue(false);
  const drag = Gesture.Pan()
    .activeOffsetX(-14)
    .failOffsetY([-14, 14])
    .onUpdate((e) => {
      dragging.value = true;
      menuAt.value = Math.min(1, Math.max(0, 1 + e.translationX / width));
    })
    // Also when the system takes the touch away, or it would stop half way.
    .onFinalize((e) => {
      if (!dragging.value) return;
      dragging.value = false;
      runOnJS(dropMenu)(e.translationX < -width * 0.25 || e.velocityX < -600);
    });

  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeSideMenu();
      return true;
    });
    return () => sub.remove();
  }, [open]);

  return (
    <GestureDetector gesture={drag}>
      {/* One switch for being seen and for taking taps. See lib/use-side-menu.ts. */}
      <View
        collapsable={false}
        style={[StyleSheet.absoluteFill, { zIndex: 50, opacity: shown ? 1 : 0 }]}
        pointerEvents={shown ? 'auto' : 'none'}
        accessibilityViewIsModal={open}
        accessibilityElementsHidden={!open}
        importantForAccessibility={open ? 'yes' : 'no-hide-descendants'}
      >
        {open ? <StatusBar style="dark" /> : null}
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(12,12,18,0.5)' }, dim]}>
          <Pressable style={{ flex: 1 }} onPress={() => closeSideMenu()} accessibilityRole="button" accessibilityLabel="Close menu" />
        </Animated.View>
        <Animated.View
          collapsable={false}
          style={[{ position: 'absolute', left: 0, top: 0, bottom: 0, width, backgroundColor: t.color.surface, boxShadow: '10px 0 36px -10px rgba(0,0,0,0.4)' }, panel]}
        >
          <Inside width={width} />
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

/** Drawn again only once the menu is in, never while it slides. */
const Inside = memo(function Inside({ width }: { width: number }) {
  const settled = useSideMenu((s) => s.settled);
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();

  const profile = useSession((s) => s.profile);
  const approved = profile?.approval_status === 'approved';
  const levelUp = useLevelUp((s) => s.levelUp);
  const locked = useInstagramLocked();
  const toVerify = locked || (!!levelUp && !levelByNumber(levelUp.level));
  const { isPro, enabled, entitlements } = useEntitlements();
  const isCreator = profile?.role === 'influencer';
  const name = (isCreator ? null : profile?.company_name) ?? profile?.name ?? 'Your profile';
  // The numbers Home already holds: nothing more is asked for here.
  const numbers = peekFetchCache<HomeData>(HOME_CACHE_KEY);
  const home = numbers?.home;
  const verified = !!profile?.verified_badge || !!home?.profile?.verified;
  const views = home?.attention?.profile_views;
  const live = peekFetchCache<{ campaigns?: { status?: string }[] }>(campaignsKey(!isCreator))?.campaigns?.filter((c) => c.status === 'live').length;
  const paid = home?.money?.settled_payments_exist ? home.money.earned : null;

  const go = (href: Href) => closeSideMenu(() => router.push(href));
  const seeLevel = () => go('/level' as Href);
  const clock = useMenuClock(settled);

  // ── Everything fits without scrolling: the rows share what is left ──
  // Larger system text can still outgrow it, and then the middle scrolls.
  const small = width < 300 || height < 680;
  const photo = small ? 62 : 76;
  const strip = small ? 68 : 82;
  const top = insets.top + 12;
  const foot = Math.max(insets.bottom, 8);
  const plans = enabled && entitlements?.billingApplies !== false;
  const card = isCreator ? (levelUp || toVerify ? strip : 0) : (home?.counts.your_turn ? 102 : 62);
  // Gone once they have been to the store. Settings keeps it.
  const askRating = useAppRated((s) => s.rated) === false;
  const rows = (isCreator || paid ? 6 : 5) + (askRating ? 1 : 0);
  const taken = top + photo + 58 + (card + 20) + 11 + (plans ? 66 : 0) + 5 + foot;
  const row = Math.max(36, Math.min(50, Math.floor((height - taken) / (rows + 2))));

  return (
    <>
      <MenuGround width={width} height={top + photo + 150} />
      <ScrollView style={{ flex: 1 }} alwaysBounceVertical={false} contentContainerStyle={{ paddingTop: top }} showsVerticalScrollIndicator={false}>
        <Pressable
          onPress={() => go('/profile')}
          accessibilityRole="button"
          accessibilityLabel={`${name}${verified ? ', verified' : ''}${isPro ? ', Influnet Pro' : ''}. View profile`}
          style={({ pressed }) => ({ alignItems: 'center', paddingHorizontal: PAD, opacity: pressed ? 0.7 : 1 })}
        >
          <ProRing size={photo} idle={t.color.white} paused={!settled}>
            {(inner) => <Avatar uri={isCreator ? profile?.avatar_url : profile?.logo_url} name={name} size={inner} />}
          </ProRing>
          <View style={{ maxWidth: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 8, minHeight: 28 }}>
            <Txt variant="title2" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ flexShrink: 1, fontWeight: '700' }}>{name}</Txt>
            {verified ? <VerifiedBadge size={20} /> : null}
            {isPro ? <ProChip paused={!settled} /> : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
            <Txt variant="footnote" style={{ color: t.color.brand, fontWeight: '600' }}>View profile</Txt>
            <ChevronRight size={14} strokeWidth={2.4} color={t.color.brand} />
          </View>
        </Pressable>

        <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 }}>
          {isCreator ? (
            toVerify ? <VerifyStrip height={strip} onPress={() => go('/verification')} />
            : levelUp ? <LevelStrip levelUp={levelUp} width={width - 32} height={strip} clock={clock} paused={!settled} onPress={seeLevel} /> : null
          ) : (
            <BusinessCard home={home} go={go} />
          )}
        </View>

        <Row
          height={row}
          icon={Eye}
          title={isCreator ? 'Profile views' : 'Page views'}
          hint={width < 300 ? undefined : '30 days'}
          figure={views == null ? null : formatCount(views)}
          onPress={() => go(isCreator ? '/profile-viewers' : { pathname: '/insights', params: { show: 'profile' } })}
        />
        {isCreator ? (
          <>
            <Rule />
            <Row height={row} icon={Images} title="Portfolio" onPress={() => go('/portfolio')} />
            <Row height={row} icon={Share2} title="Social accounts" onPress={() => go('/social-accounts')} />
            <Row height={row} icon={BookUser} title="Contacts" onPress={() => go('/contacts')} />
            <Row height={row} icon={AlarmClock} title="Reminders" onPress={() => go('/reminders')} />
          </>
        ) : (
          <>
            <Row height={row} icon={Megaphone} title="Live campaigns" figure={live == null ? null : String(live)} onPress={() => go('/campaigns')} />
            {paid ? <Row height={row} icon={Wallet} title="Paid to creators" figure={formatCompactCurrency(paid)} onPress={() => go({ pathname: '/insights', params: { show: 'money' } })} /> : null}
            <Rule />
            <Row height={row} icon={Search} title="Find a creator" onPress={() => go('/search')} />
            {approved ? null : <Row height={row} icon={BadgeCheck} title="Verify your business" onPress={() => go('/business-verification')} />}
          </>
        )}
        <Row height={row} icon={CircleHelp} title="How Influnet works" onPress={() => go('/how-it-works')} />
        <View style={{ paddingHorizontal: 16, paddingTop: 6, paddingBottom: 10 }}>
          <ProBar compact onOpen={closeSideMenu} paused={!settled} />
        </View>
      </ScrollView>

      <View style={{ borderTopWidth: 1, borderTopColor: t.color.hairlineStrong, paddingTop: 4, paddingBottom: foot }}>
        {askRating ? <Row height={row} icon={Star} title="Rate Influnet" onPress={() => closeSideMenu(() => void rateApp())} /> : null}
        <Row height={row} icon={Settings} title="Settings and privacy" onPress={() => go('/settings')} />
        <Row height={row} icon={ArrowLeftRight} title="Switch account" onPress={() => closeSideMenu(() => useAccountSheet.getState().open())} />
      </View>

      <Pressable
        onPress={() => closeSideMenu()}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Close"
        style={({ pressed }) => ({
          position: 'absolute', top: insets.top + 10, right: 12, width: 36, height: 36, borderRadius: 18,
          alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.white, opacity: pressed ? 0.6 : 1,
          boxShadow: '0 4px 14px -4px rgba(17,17,20,0.22)',
        })}
      >
        <X size={20} strokeWidth={2.2} color={t.color.content} />
      </Pressable>
    </>
  );
});
