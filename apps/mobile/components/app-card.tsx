/**
 * One card when the app opens: verify your Instagram, set a price, see the
 * campaigns. Which one, and how often, is set in the console (App cards & signup).
 *
 * It goes last. It waits for the daily star to close, and if "things need you", a
 * broadcast or the Pro card showed, it leaves Home alone until a later look.
 */
import { useEffect, useRef, useState } from 'react';
import { AppState, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { usePathname, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { ArrowRight } from 'lucide-react-native';
import { nextCelebration, type AppCard } from '@influnet/core';
import { designById } from '@/lib/page-designs/catalog';
import { askAppCards, setAppCardsUser, setupOpen, useAppCards } from '@/lib/app-cards';
import { endpoints } from '@/lib/api';
import { SCENE_TINT } from '@/lib/home-art';
import { useLevelUp, useLevelUpPlayer } from '@/lib/level-up';
import { BADGE_ART, STAR_ART } from '@/lib/level-up-art';
import { toMobileHref } from '@/lib/notification-link';
import { usePopupBusy } from '@/lib/popup-busy';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { greets, useToday } from '@/lib/today';
import { ART } from '@/lib/topic-art';
import { useGuides } from '@/components/guides/use-guides';
import { InstagramIcon } from '@/components/social-icons';
import { MedalPopup } from '@/components/level-up/medal-popup';
import { NewLook } from '@/components/page-designs/new-look';
import { TintGround } from '@/components/level-up/tint-ground';
import { Appear, Button, Txt } from '@/components/ui';

/** Another pop-up showed, or we just asked: leave Home alone this long. */
const QUIET = 10 * 60_000;
/** The design they just earned waits this long after another pop-up, not ten minutes. */
const BREATH = 45_000;
/** Let Home settle, and the other pop-ups speak up, before asking. */
const SETTLE = 1500;
/** Offline, Home and the star never answer. */
const GIVE_UP = 6000;

const artFor = (key: string) => (key === 'badge' ? BADGE_ART.verified : (ART as Record<string, (typeof ART)['rocket']>)[key] ?? ART.rocket);

function Card({ card, onClose }: { card: AppCard; onClose: () => void }) {
  const t = useTheme();
  const router = useRouter();
  const tall = useWindowDimensions().height;
  const size = tall < 640 ? 140 : 172;
  // The design for their topic: their own page in it, instead of an object.
  const look = card.need === 'niche_design' ? designById(card.design) : null;
  useEffect(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void endpoints.markAppCard(card.id, 'shown');
  }, [card.id]);
  const go = () => {
    void endpoints.markAppCard(card.id, 'tapped');
    onClose();
    const href = toMobileHref(card.link);
    if (href) router.navigate(href);
  };
  return (
    <MedalPopup
      onClose={onClose}
      medal={look ? <NewLook design={look.id} height={Math.round(Math.min(300, tall * 0.34))} /> : card.need === 'verify' ? <InstagramIcon size={size * 0.68} /> : <Image source={artFor(card.art)} contentFit="contain" accessible={false} style={{ width: size, height: size }} />}
      short={card.need === 'verify' ? size * 0.68 : undefined}
      ground={<TintGround tint={SCENE_TINT.today} curve={22} />}
      head={
        <Appear index={4} distance={10} style={{ alignItems: 'center', gap: 6 }}>
          <Txt variant="title1" center accessibilityRole="header">{card.title}</Txt>
          <Txt variant="body" tone="soft" center>{card.body}</Txt>
          {card.stars > 0 ? (
            <View
              accessible
              accessibilityLabel={`You get ${card.stars} stars`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6, marginBottom: 4, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, backgroundColor: t.color.surfaceCard }}
            >
              <Image source={STAR_ART} contentFit="contain" style={{ width: 20, height: 20 }} />
              <Txt variant="bodyStrong">+{card.stars} stars</Txt>
            </View>
          ) : null}
        </Appear>
      }
    >
      <View style={{ gap: 4 }}>
        <Button variant="brand" label={card.button} onPress={go} icon={<ArrowRight size={18} color={t.color.white} />} iconPosition="right" />
        <Button variant="ghost" label="Not now" onPress={onClose} />
      </View>
    </MedalPopup>
  );
}

export function AppCardHost({ enabled }: { enabled: boolean }) {
  const userId = useSession((s) => (s.profile ? s.session?.user.id ?? null : null));
  const card = useAppCards((s) => s.card);
  const gift = useAppCards((s) => s.gift);
  const path = usePathname();
  const player = useLevelUpPlayer();
  const starAsked = useLevelUp((s) => s.asked);
  const starCard = useLevelUp((s) => s.card);
  const celebrating = useLevelUp((s) => !!nextCelebration(s.levelUp));
  const guideOpen = useGuides((s) => !!s.openId);
  const today = useToday(greets);
  const homeKnown = useToday((s) => !!s.now);
  const busy = usePopupBusy((s) => s.open > 0);
  const [waited, setWaited] = useState(false);
  const [looks, setLooks] = useState(0);
  const quietUntil = useRef(0);
  const passedAt = useRef(0);
  const setupAsked = useRef(0);

  useEffect(() => {
    // At once, not with the first card: the lock is needed on any screen.
    void setAppCardsUser(userId).then(() => { if (userId) void askAppCards(); });
    quietUntil.current = 0;
    setWaited(false);
    const timer = setTimeout(() => setWaited(true), GIVE_UP);
    return () => clearTimeout(timer);
  }, [userId]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') setLooks((n) => n + 1);
    });
    return () => sub.remove();
  }, []);

  // The daily star and a celebration are only waited for. A list of things that
  // need them, a broadcast or the Pro card is enough for one opening.
  const waiting = starCard || celebrating || guideOpen;
  const passed = today || busy;
  const other = waiting || passed;
  useEffect(() => {
    if (!passed) return;
    quietUntil.current = Date.now() + QUIET;
    useAppCards.setState({ card: null });
    // From when it closes, however long they looked at it.
    return () => { passedAt.current = Date.now(); };
  }, [passed]);

  const ready = enabled && !!userId && path === '/home' && !other && !card && (waited || ((!player || starAsked) && homeKnown));
  useEffect(() => {
    if (!ready || Date.now() < quietUntil.current) return;
    let live = true;
    const timer = setTimeout(async () => {
      quietUntil.current = Date.now() + QUIET;
      setupAsked.current = Date.now();
      const due = await askAppCards();
      if (live && due) useAppCards.setState({ card: due });
    }, SETTLE);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [ready, looks]);

  useEffect(() => {
    if (!ready || !gift) return;
    const timer = setTimeout(() => {
      quietUntil.current = Date.now() + QUIET;
      useAppCards.setState({ card: gift, gift: null });
    }, Math.max(SETTLE, passedAt.current + BREATH - Date.now()));
    return () => clearTimeout(timer);
  }, [ready, gift]);

  // A creator who just verified must not keep seeing the lock.
  useEffect(() => {
    if (!enabled || !userId || !['/home', '/campaigns', '/requests'].includes(path)) return;
    if (!setupOpen(useAppCards.getState().setup) || Date.now() - setupAsked.current < 30_000) return;
    setupAsked.current = Date.now();
    void askAppCards();
  }, [enabled, userId, path, looks]);

  if (!card || other || path !== '/home') return null;
  return <Card key={card.id} card={card} onClose={() => useAppCards.setState({ card: null })} />;
}
