/**
 * The explanation shown BEFORE the OS notification prompt (see lib/push-prompt.ts
 * for why). Rendered once from the root layout. It shows after a meaningful action
 * called maybeAskForPush(), and to a creator at each opening until notifications are
 * on (PushAskHost). The button triggers the real OS prompt, or opens the phone's
 * Settings once the phone has been told no.
 */
import { useEffect, useState } from 'react';
import { AppState, Keyboard, Platform, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { usePathname } from 'expo-router';
import { Bell } from 'lucide-react-native';
import { nextCelebration, PUSH_SETTINGS_STEP, pushPromptLead, type PushAsk, type PushMoment } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { useAppCards } from '@/lib/app-cards';
import { SCENE_TINT } from '@/lib/home-art';
import { useLevelUp, useLevelUpPlayer } from '@/lib/level-up';
import { useHeldForLink } from '@/lib/link-removed';
import { PopupOpen, usePopupBusy } from '@/lib/popup-busy';
import { pushRegistered, syncPushToken } from '@/lib/push';
import { acceptPushPrompt, askForPushSoon, askIfPushOff, dismissPushPrompt, usePushPromptStore } from '@/lib/push-prompt';
import { AWAY_MS } from '@/lib/today';
import { ART } from '@/lib/topic-art';
import { useGuides } from '@/components/guides/use-guides';
import { MedalPopup } from '@/components/level-up/medal-popup';
import { TintGround } from '@/components/level-up/tint-ground';
import { Appear, Button, Txt } from '@/components/ui';

/** Not over a chat or a form somebody is in the middle of. */
const TABS = ['/home', '/campaigns', '/requests', '/messages', '/projects'];
/** Let the screen settle, and a pop-up that was about to show go first. */
const SETTLE = 1200;
/** Offline, the day's star never answers. */
const STAR_WAIT = 4000;

/** Asks a creator at each opening, after any pop-up that is already up. Draws nothing. */
export function PushAskHost({ enabled }: { enabled: boolean }) {
  const player = useLevelUpPlayer();
  const due = usePushPromptStore((s) => s.due);
  const path = usePathname();
  const starAsked = useLevelUp((s) => s.asked);
  const starCard = useLevelUp((s) => !!s.card || !!nextCelebration(s.levelUp));
  const guideOpen = useGuides((s) => !!s.openId);
  const busy = usePopupBusy((s) => s.open > 0);
  const appCard = useAppCards((s) => !!s.card);
  const held = useHeldForLink();
  const [waited, setWaited] = useState(false);

  useEffect(() => {
    usePushPromptStore.getState().hide();
    askForPushSoon('opened');
    setWaited(false);
    const timer = setTimeout(() => setWaited(true), STAR_WAIT);
    return () => clearTimeout(timer);
  }, [player]);

  useEffect(() => {
    if (!player || Platform.OS === 'web') return;
    let left: number | null = null;
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') left = Date.now();
      else if (next === 'active') {
        // They may be back from the phone's Settings with notifications on.
        if (!pushRegistered()) void syncPushToken();
        if (left && Date.now() - left > AWAY_MS) askForPushSoon('opened');
        left = null;
      }
    });
    return () => sub.remove();
  }, [player]);

  const ready =
    enabled && Platform.OS !== 'web' && !!player && !!due && (starAsked || waited) && TABS.includes(path) &&
    !starCard && !guideOpen && !busy && !appCard && !held;
  useEffect(() => {
    if (!ready) return;
    let live = true;
    const timer = setTimeout(() => void askIfPushOff(() => live), SETTLE);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [ready]);
  return null;
}

function PromptCard({ moment, how }: { moment: PushMoment; how: PushAsk }) {
  const t = useTheme();
  const size = useWindowDimensions().height < 640 ? 132 : 160;
  const brand = moment === 'opened' || moment === 'verified';
  const close = () => void dismissPushPrompt();
  useEffect(() => Keyboard.dismiss(), []);
  return (
    <>
      <PopupOpen />
      <MedalPopup
        onClose={close}
        medal={<Image source={ART.chat} contentFit="contain" accessible={false} style={{ width: size, height: size }} />}
        ground={<TintGround tint={SCENE_TINT.today} curve={22} />}
        head={
          <Appear index={4} distance={10} style={{ alignItems: 'center', gap: 6 }}>
            <Txt variant="title1" center accessibilityRole="header">{brand ? 'Don’t miss a brand' : 'Know when it’s your move'}</Txt>
            <Txt variant="body" tone="soft" center>{pushPromptLead(moment)}</Txt>
          </Appear>
        }
      >
        <Txt variant="footnote" tone="muted" center>
          {how === 'settings' ? PUSH_SETTINGS_STEP : 'Messages, requests, project steps and payments.'}
        </Txt>
        <View style={{ gap: 4 }}>
          <Button
            variant="brand"
            label={how === 'settings' ? 'Open Settings' : 'Turn on notifications'}
            onPress={() => void acceptPushPrompt()}
            icon={<Bell size={18} color={t.color.white} />}
          />
          <Button variant="ghost" label="Not now" onPress={close} />
        </View>
      </MedalPopup>
    </>
  );
}

/** Not a Modal: a second one over another pop-up never opens on iPhone, and would hold everything else back. */
export function PushPrompt() {
  const { moment, how } = usePushPromptStore();
  return moment ? <PromptCard moment={moment} how={how} /> : null;
}
