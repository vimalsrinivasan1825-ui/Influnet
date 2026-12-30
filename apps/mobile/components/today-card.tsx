/**
 * "4 things need you": comes up from the bottom when the app opens, with the list
 * scene standing on it, one row per thing and a button for the first. Closed the
 * same ways as the star card. Draws nothing unless something waiting is new.
 */
import { useEffect, useState } from 'react';
import { AppState, Pressable, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { usePathname } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { ArrowRight, ChevronRight } from 'lucide-react-native';
import { nextCelebration } from '@influnet/core';
import { SCENE_TINT } from '@/lib/home-art';
import { useLevelUp, useLevelUpPlayer } from '@/lib/level-up';
import { useHeldForLink } from '@/lib/link-removed';
import { PopupOpen } from '@/lib/popup-busy';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { AWAY_MS, greets, openedAgain, shownToday, startToday, useToday, type TodayItem } from '@/lib/today';
import { useGuides } from '@/components/guides/use-guides';
import { FloatingScene } from '@/components/insight-hero';
import { MedalPopup } from '@/components/level-up/medal-popup';
import { TintGround } from '@/components/level-up/tint-ground';
import { Appear, Button, Txt } from '@/components/ui';

const NUMBER = ['', 'One thing needs', 'Two things need', 'Three things need', 'Four things need'];
/** How long the star is given to go first. Offline it never answers. */
const STAR_WAIT = 4000;

function TodayCard({ items, name, onClose }: { items: TodayItem[]; name: string | null; onClose: () => void }) {
  const t = useTheme();
  const [first] = items;
  // The whole card has to fit: on a short phone everything in it is smaller.
  const short = useWindowDimensions().height < 640;
  const art = short ? 36 : 50;
  useEffect(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    shownToday();
  }, []);
  const go = (item: TodayItem) => {
    onClose();
    item.onPress();
  };
  return (
    <MedalPopup
      onClose={onClose}
      medal={<FloatingScene scene="today" size={short ? 150 : 188} />}
      ground={<TintGround tint={SCENE_TINT.today} curve={22} />}
      head={
        <Appear index={4} distance={10} style={{ alignItems: 'center' }}>
          <Txt variant={short ? 'title1' : 'display'} center numberOfLines={2} accessibilityRole="header">{NUMBER[items.length] ?? `${items.length} things need`} you</Txt>
          <Txt variant="body" tone="soft" center style={{ marginTop: 2, marginBottom: 8 }}>
            {items.length > 1 ? `${name ? `${name}, start` : 'Start'} with the first one.` : `${name ? `${name}, someone` : 'Someone'} is waiting on you.`}
          </Txt>
        </Appear>
      }
    >
      <View style={{ marginTop: -6 }}>
        {items.map((item, i) => (
          <Appear key={item.key} index={5 + i}>
            <Pressable
              onPress={() => go(item)}
              accessibilityRole="button"
              accessibilityLabel={`${item.title}. ${item.body}`}
              style={({ pressed }) => ({
                flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: short ? 5 : 9,
                borderTopWidth: i ? 1 : 0, borderTopColor: t.color.hairline, opacity: pressed ? 0.5 : 1,
              })}
            >
              <Image source={item.art} contentFit="contain" accessible={false} style={{ width: art, height: art }} />
              <View style={{ flex: 1, gap: 1 }}>
                <Txt variant="bodyStrong" numberOfLines={1}>{item.title}</Txt>
                <Txt variant="footnote" tone="muted" numberOfLines={1}>{item.body}</Txt>
              </View>
              <ChevronRight size={18} color={t.color.contentMuted} />
            </Pressable>
          </Appear>
        ))}
      </View>
      <Button variant="brand" size={short ? 'md' : undefined} label={first.button} onPress={() => go(first)} icon={<ArrowRight size={18} color={t.color.white} />} iconPosition="right" />
    </MedalPopup>
  );
}

export function TodayHost({ enabled }: { enabled: boolean }) {
  const userId = useSession((s) => s.session?.user.id);
  const name = useSession((s) => s.profile?.name);
  const { items, close } = useToday();
  const news = useToday(greets);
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
  if (!enabled || !userId || !news || path !== '/home') return null;
  if (starFirst || starCard || celebrating || guideOpen || held) return null;
  return <><PopupOpen /><TodayCard items={items} name={name?.trim().split(/\s+/)[0] ?? null} onClose={close} /></>;
}
