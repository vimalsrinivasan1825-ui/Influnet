/**
 * Level Up for the whole app, mounted once in the root layout: follows the
 * signed-in creator, collects the daily star, and shows the celebrations and the
 * "+5 stars" pill over whatever screen is open.
 */
import { useCallback, useEffect } from 'react';
import { AppState, View } from 'react-native';
import { Image } from 'expo-image';
import { usePathname } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeInDown, FadeOutDown, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withTiming } from 'react-native-reanimated';
import { nextCelebration } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { usePopupBusy } from '@/lib/popup-busy';
import { useSession } from '@/lib/session';
import { STAR_ART } from '@/lib/level-up-art';
import { noteGoodMoment } from '@/lib/app-rating';
import { checkInLevelUp, markLevelUpSeen, setLevelUpUser, useLevelUp, useLevelUpPlayer, type StarToast } from '@/lib/level-up';
import { shareLevelUp } from '@/lib/share-level';
import { Txt } from '@/components/ui';
import { useGuides } from '@/components/guides/use-guides';
import { CelebrationView } from './celebration';
import { StreakPopup } from './streak-popup';

/** Never over a chat, a form or a payment: only where the creator is looking around. */
const CELEBRATE_ON = new Set(['/home', '/profile', '/level', '/social-accounts', '/verification']);
const TOAST_MS = 2800;

function StarPill({ toast }: { toast: StarToast }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const still = useReducedMotion();
  const clear = useLevelUp((s) => s.clearToast);
  const pop = useSharedValue(1);
  const turn = useSharedValue(0);

  useEffect(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (!still) {
      turn.value = withTiming(1, { duration: 900 });
      pop.value = withDelay(160, withSequence(withTiming(1.2, { duration: 220 }), withTiming(1, { duration: 320 })));
    }
    const timer = setTimeout(() => clear(toast.id), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast.id, clear, pop, turn, still]);

  const star = useAnimatedStyle(() => ({ transform: [{ perspective: 400 }, { scale: pop.value }, { rotateY: `${turn.value * 360}deg` }] }));

  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: insets.bottom + 92, alignItems: 'center' }}>
      <Animated.View
        entering={still ? undefined : FadeInDown.duration(320)}
        exiting={FadeOutDown.duration(220)}
        accessibilityLiveRegion="polite"
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10, maxWidth: '86%', backgroundColor: t.color.content, borderRadius: t.radii.pill, paddingLeft: 10, paddingRight: 20, paddingVertical: 9, ...t.shadows.pop }}
      >
        {/* A layer of its own, or iOS cuts the text beside it: see medal.tsx. */}
        <View collapsable={false}>
          <Animated.View style={star}>
            <Image source={STAR_ART} contentFit="contain" accessible={false} style={{ width: 36, height: 36 }} />
          </Animated.View>
        </View>
        <View style={{ flexShrink: 1 }}>
          <Txt variant="bodyStrong" tone="inverse">+{toast.points} {toast.points === 1 ? 'star' : 'stars'}</Txt>
          <Txt variant="footnote" numberOfLines={1} style={{ color: 'rgba(255,255,255,0.72)' }}>{toast.reason}</Txt>
        </View>
      </Animated.View>
    </View>
  );
}

export function LevelUpHost({ enabled }: { enabled: boolean }) {
  const player = useLevelUpPlayer();
  const username = useSession((s) => s.profile?.username);
  const levelUp = useLevelUp((s) => s.levelUp);
  const toast = useLevelUp((s) => s.toast);
  const card = useLevelUp((s) => s.card);
  const closeCard = useLevelUp((s) => s.closeCard);
  const guideOpen = useGuides((s) => !!s.openId);
  // The notifications card goes first (components/push-prompt.tsx).
  const asking = usePopupBusy((s) => s.asking);
  const path = usePathname();

  useEffect(() => {
    void setLevelUpUser(player).then(() => {
      if (player) return checkInLevelUp();
    });
  }, [player]);

  useEffect(() => {
    if (!player) return;
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void checkInLevelUp();
    });
    return () => sub.remove();
  }, [player]);

  const item = enabled && !guideOpen && !asking && CELEBRATE_ON.has(path) ? nextCelebration(levelUp) : null;
  const close = useCallback(() => {
    if (!item) return;
    void noteGoodMoment();
    markLevelUpSeen({ level: item.kind === 'badge' ? undefined : item.level, badges: item.badges });
  }, [item]);

  if (!enabled || !levelUp) return null;
  return (
    <>
      {item ? (
        <CelebrationView
          // A level-up can be followed by a badge: a new key plays it from the start.
          key={item.kind === 'badge' ? item.badges.join() : `${item.kind}${item.level}`}
          item={item}
          levelUp={levelUp}
          onShare={username ? () => void shareLevelUp(username, item.kind === 'badge' ? { badge: item.badges[0] } : { level: item.level }) : null}
          onClose={close}
        />
      ) : card && path === '/home' && !guideOpen && !asking ? (
        <StreakPopup levelUp={levelUp} onClose={closeCard} />
      ) : toast ? (
        <StarPill key={toast.id} toast={toast} />
      ) : null}
    </>
  );
}
