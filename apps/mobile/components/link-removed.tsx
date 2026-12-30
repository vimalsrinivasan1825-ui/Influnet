/** The pop-up for a creator whose Influnet link is gone from Instagram. See lib/link-removed.ts. */
import { useEffect, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { ArrowRight } from 'lucide-react-native';
import { linkMissingWords, nextCelebration, type LinkMissing } from '@influnet/core';
import { useLevelUp, useLevelUpPlayer } from '@/lib/level-up';
import { closeLinkPopup, linkPopupAway, linkPopupShown, useLinkRemoved } from '@/lib/link-removed';
import { SCENE_TINT } from '@/lib/home-art';
import { PopupOpen, usePopupBusy } from '@/lib/popup-busy';
import { useTheme } from '@/lib/theme';
import { useGuides } from '@/components/guides/use-guides';
import { MedalPopup } from '@/components/level-up/medal-popup';
import { TintGround } from '@/components/level-up/tint-ground';
import { InstagramIcon } from '@/components/social-icons';
import { Appear, Button, Txt } from '@/components/ui';

/** How long the day's star may keep this waiting for its answer. */
const STAR_WAIT = 4000;
/** Not over a chat or a form somebody is in the middle of. */
const TABS = ['/home', '/campaigns', '/requests', '/messages', '/projects'];

function Card({ link }: { link: LinkMissing }) {
  const t = useTheme();
  const router = useRouter();
  const size = useWindowDimensions().height < 640 ? 100 : 120;
  const words = linkMissingWords(link);
  useEffect(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    linkPopupShown();
    return linkPopupAway;
  }, []);
  return (
    <>
      <PopupOpen />
      <MedalPopup
        onClose={closeLinkPopup}
        medal={<InstagramIcon size={size} />}
        short={size}
        ground={<TintGround tint={SCENE_TINT.today} curve={22} />}
        head={
          <Appear index={4} distance={10} style={{ alignItems: 'center', gap: 6 }}>
            <Txt variant="title1" center accessibilityRole="header">{words.title}</Txt>
            <Txt variant="body" tone="soft" center>{words.body}</Txt>
            {words.deadline ? <Txt variant="bodyStrong" tone="brand" center style={{ marginTop: 4 }}>{words.deadline}</Txt> : null}
          </Appear>
        }
      >
        <View style={{ gap: 4 }}>
          <Button
            variant="brand"
            label={words.button}
            onPress={() => { closeLinkPopup(); router.navigate('/verification'); }}
            icon={<ArrowRight size={18} color={t.color.white} />}
            iconPosition="right"
          />
          <Button variant="ghost" label="Not now" onPress={closeLinkPopup} />
        </View>
      </MedalPopup>
    </>
  );
}

/** Waits for a pop-up that was up first. Once this one is up, it stays. */
function WhenClear({ link }: { link: LinkMissing }) {
  const [clear, setClear] = useState(() => usePopupBusy.getState().open === 0);
  useEffect(() => {
    if (clear) return;
    return usePopupBusy.subscribe((s) => { if (s.open === 0) setClear(true); });
  }, [clear]);
  return clear ? <Card link={link} /> : null;
}

export function LinkRemovedHost({ enabled }: { enabled: boolean }) {
  const { due, sure } = useLinkRemoved();
  const path = usePathname();
  const starCard = useLevelUp((s) => s.card);
  const celebrating = useLevelUp((s) => !!nextCelebration(s.levelUp));
  const guideOpen = useGuides((s) => !!s.openId);
  const player = useLevelUpPlayer();
  const starAsked = useLevelUp((s) => s.asked);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    setWaited(false);
    const timer = setTimeout(() => setWaited(true), STAR_WAIT);
    return () => clearTimeout(timer);
  }, [player]);
  // The star goes first, once a day. Without this wait it arrived a moment later and
  // took this one's place.
  if (player && !starAsked && !waited) return null;
  if (!enabled || !due || !sure || !TABS.includes(path)) return null;
  if (starCard || celebrating || guideOpen) return null;
  return <WhenClear link={due} />;
}
