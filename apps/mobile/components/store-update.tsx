/** The card for an iPhone that has to update in the App Store. See lib/store-update.ts. */
import { useEffect } from 'react';
import { AppState, Keyboard, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { usePathname } from 'expo-router';
import { ArrowRight } from 'lucide-react-native';
import { nextCelebration } from '@influnet/core';
import { useAppCards } from '@/lib/app-cards';
import { SCENE_TINT } from '@/lib/home-art';
import { useLevelUp } from '@/lib/level-up';
import { PopupOpen, usePopupBusy } from '@/lib/popup-busy';
import { askForStoreUpdate, closeStoreUpdate, openAppStore, showStoreUpdate, storeUpdateAway, storeUpdateNeeded, useStoreUpdate } from '@/lib/store-update';
import { useTheme } from '@/lib/theme';
import { AWAY_MS } from '@/lib/today';
import { ART } from '@/lib/topic-art';
import { useGuides } from '@/components/guides/use-guides';
import { MedalPopup } from '@/components/level-up/medal-popup';
import { TintGround } from '@/components/level-up/tint-ground';
import { Appear, Button, Txt } from '@/components/ui';

/** Not over a chat or a form somebody is in the middle of. */
const TABS = ['/home', '/campaigns', '/requests', '/messages', '/projects'];

function Card() {
  const t = useTheme();
  const size = useWindowDimensions().height < 640 ? 132 : 160;
  useEffect(() => Keyboard.dismiss(), []);
  return (
    <>
      <PopupOpen />
      <MedalPopup
        onClose={closeStoreUpdate}
        medal={<Image source={ART.rocket} contentFit="contain" accessible={false} style={{ width: size, height: size }} />}
        ground={<TintGround tint={SCENE_TINT.today} curve={22} />}
        head={
          <Appear index={4} distance={10} style={{ alignItems: 'center', gap: 6 }}>
            <Txt variant="title1" center accessibilityRole="header">Update Influnet</Txt>
            <Txt variant="body" tone="soft" center>
              A new version is in the App Store. This one no longer gets the latest features and fixes.
            </Txt>
          </Appear>
        }
      >
        <Txt variant="footnote" tone="muted" center>Free, in about a minute. You stay logged in.</Txt>
        <View style={{ gap: 4 }}>
          <Button
            variant="brand"
            label="Open the App Store"
            onPress={openAppStore}
            icon={<ArrowRight size={18} color={t.color.white} />}
            iconPosition="right"
          />
          <Button variant="ghost" label="Not now" onPress={closeStoreUpdate} />
        </View>
      </MedalPopup>
    </>
  );
}

/** The first pop-up of an opening. */
function Host() {
  const { due, up } = useStoreUpdate();
  const path = usePathname();
  const starCard = useLevelUp((s) => !!s.card || !!nextCelebration(s.levelUp));
  const guideOpen = useGuides((s) => !!s.openId);
  const busy = usePopupBusy((s) => s.open > 0 || s.asking);
  const appCard = useAppCards((s) => !!s.card);

  useEffect(() => {
    let left: number | null = null;
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') left = Date.now();
      else if (next === 'active') {
        if (left && Date.now() - left > AWAY_MS) askForStoreUpdate();
        left = null;
      }
    });
    return () => sub.remove();
  }, []);

  const ready = due && !up && TABS.includes(path) && !starCard && !guideOpen && !busy && !appCard;
  useEffect(() => {
    if (ready) showStoreUpdate();
  }, [ready]);
  // Signed out, or somewhere that is not a tab: it does not stay over that screen.
  useEffect(() => {
    if (up && !TABS.includes(path)) storeUpdateAway();
  }, [up, path]);

  return up ? <Card /> : null;
}

export function StoreUpdateHost({ enabled }: { enabled: boolean }) {
  return storeUpdateNeeded && enabled ? <Host /> : null;
}
