/**
 * Inzu comes to the middle of Home when the app opens and says the first thing that is
 * waiting, with one button that goes there (owner, 2026-12-31; it was a list of up to four
 * before, and the rest are on the shortcuts below). Draws nothing unless something waiting
 * is new, he has never been met on this phone, or it is New Year. While he is switched
 * off it is the list it was before him (today-list.tsx).
 */
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { usePathname } from 'expo-router';
import { nextCelebration } from '@influnet/core';
import { useLevelUp, useLevelUpPlayer } from '@/lib/level-up';
import { useHeldForLink } from '@/lib/link-removed';
import { PopupOpen } from '@/lib/popup-busy';
import { useSession } from '@/lib/session';
import { inzuSeen, isNewYear, openingTalk, useInzu, type InzuTalkCard } from '@/lib/inzu';
import { AWAY_MS, greets, openedAgain, shownToday, startToday, useToday } from '@/lib/today';
import { useGuides } from '@/components/guides/use-guides';
import { InzuReveal } from '@/components/inzu-reveal';
import { InzuTalk } from '@/components/inzu-talk';
import { TodayList } from '@/components/today-list';

/** How long the star is given to go first. Offline it never answers. */
const STAR_WAIT = 4000;

export function TodayHost({ enabled }: { enabled: boolean }) {
  const userId = useSession((s) => s.session?.user.id);
  const name = useSession((s) => s.profile?.name);
  const role = useSession((s) => s.profile?.role);
  const { items, now, due, close, pass } = useToday();
  const news = useToday(greets);
  const seen = useInzu((s) => s.seen);
  const on = useInzu((s) => s.on);
  const asked = useInzu((s) => s.card);
  const player = useLevelUpPlayer();
  const starAsked = useLevelUp((s) => s.asked);
  const starCard = useLevelUp((s) => s.card);
  const celebrating = useLevelUp((s) => !!nextCelebration(s.levelUp));
  const guideOpen = useGuides((s) => !!s.openId);
  const path = usePathname();
  const held = useHeldForLink();
  const [waited, setWaited] = useState(false);

  useEffect(() => {
    void startToday(userId ?? null);
    setWaited(false);
    const timer = setTimeout(() => setWaited(true), STAR_WAIT);
    return () => clearTimeout(timer);
  }, [userId]);

  useEffect(() => {
    let left: number | null = null;
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') left = Date.now();
      else if (next === 'active' && left) {
        if (Date.now() - left > AWAY_MS) openedAgain();
        left = null;
      }
    });
    return () => sub.remove();
  }, []);

  // The star goes first, once a day; this waits for it, then for it to close.
  const starFirst = !!player && !starAsked && !waited;
  const first = name?.trim().split(/\s+/)[0] ?? null;
  const said = on && seen && now && due && role ? openingTalk({ items: news ? items : [], name: first, isCreator: role === 'influencer', seen }) : null;
  const meeting = !asked && !!said?.reveal;
  const done = useCallback(() => {
    useInzu.setState({ card: null });
    inzuSeen(...(isNewYear() ? (['met', 'ny27'] as const) : (['met'] as const)));
    // They have said hi. What is waiting is what he says next.
    if (meeting && news) return;
    if (news) close();
    else pass();
  }, [meeting, news, close, pass]);
  const free = enabled && !!userId && path === '/home' && !starFirst && !starCard && !celebrating && !guideOpen && !held;
  const open = on && free && (!!asked || !!said);
  useEffect(() => {
    if (open && news && !meeting) shownToday();
    // Only when it comes up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, meeting]);

  if (!on && free && news) return <><PopupOpen /><TodayList items={items} name={first} onClose={close} /></>;
  if (!open) return null;
  if (meeting) return <><PopupOpen /><InzuReveal card={{ ...said!, options: [{ label: 'Say hi!', onPress: () => {} }] }} onClose={done} /></>;
  const go = news ? items[0] : undefined;
  const card: InzuTalkCard = asked ?? { ...said!, options: [go ? { label: go.button, onPress: go.onPress } : { label: 'Thanks, Inzu!', onPress: () => {} }], later: go ? 'Later' : undefined };
  return <><PopupOpen /><InzuTalk card={card} onClose={done} /></>;
}
