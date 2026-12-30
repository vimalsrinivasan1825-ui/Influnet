/**
 * The two Pro cards that come up by themselves, in any screen: "Pay for Influnet
 * Pro" when the team has sent a payment card (migration 236), and "You are on
 * Pro" once, when it is switched on. The Plan screen holds the same facts.
 */
import { useEffect, useRef, useState } from 'react';
import { AppState, useWindowDimensions, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { usePathname, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { nextCelebration, planPerks, type Entitlements } from '@influnet/core';
import { useGuides } from '@/components/guides/use-guides';
import { MedalPopup } from '@/components/level-up/medal-popup';
import { TintGround } from '@/components/level-up/tint-ground';
import { FloatingCrown, day, monthsText, PerkRow, rupees } from '@/components/pro/parts';
import { Button, Txt } from '@/components/ui';
import { useLevelUp } from '@/lib/level-up';
import { useNotificationToast } from '@/lib/notification-toast';
import { GOLD_TINT } from '@/lib/pro-art';
import { loadProRequest, openProPayment, resetProRequest, useProRequest, type ProRequest } from '@/lib/pro-request';
import { PopupOpen } from '@/lib/popup-busy';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { greets, useToday } from '@/lib/today';
import { useEntitlements } from '@/lib/use-entitlements';

/** Stands on the card's top edge at either size. */
function PopupCrown({ short }: { short: boolean }) {
  return <View style={{ paddingTop: short ? 34 : 0 }}><FloatingCrown size={short ? 132 : 196} /></View>;
}

/** The whole card has to fit: a short phone gets a smaller crown and fewer rows. */
const useShort = () => useWindowDimensions().height < 640;
const ground = <TintGround tint={GOLD_TINT} curve={20} />;

function PayCard({ request, onClose }: { request: ProRequest; onClose: () => void }) {
  const t = useTheme();
  const short = useShort();
  const pay = request.payment!;
  const amount = rupees(pay.amount_paise);
  return (
    <MedalPopup
      onClose={onClose}
      medal={<PopupCrown short={short} />}
      ground={ground}
      head={
        <View style={{ alignItems: 'center', gap: 2, paddingBottom: 6 }}>
          <Txt variant="callout" tone="soft" center>Influnet Pro for {monthsText(request.months)}</Txt>
          <Txt variant="display" center accessibilityRole="header">{amount}</Txt>
        </View>
      }
    >
      {pay.problem ? (
        <View style={{ backgroundColor: t.color.dangerSoft, borderRadius: 16, padding: 14, gap: 2 }}>
          <Txt variant="footnote" style={{ color: t.color.danger, fontWeight: '600' }}>We could not confirm your last receipt</Txt>
          <Txt variant="footnote" style={{ color: t.color.danger }}>{pay.problem}</Txt>
        </View>
      ) : (
        <Txt variant="callout" tone="soft" center>
          {pay.message || 'Pay by UPI or bank transfer, then add your receipt. Pro turns on once we confirm it.'}
        </Txt>
      )}
      <View style={{ gap: t.spacing.xs }}>
        <Button
          variant="brand"
          label={pay.problem ? 'Open payment page' : `Pay ${amount}`}
          onPress={() => {
            onClose();
            void openProPayment(pay.pay_path);
          }}
        />
        <Button label="Not now" variant="ghost" size="md" onPress={onClose} />
      </View>
    </MedalPopup>
  );
}

function WelcomeCard({ ent, onClose }: { ent: Entitlements; onClose: () => void }) {
  const router = useRouter();
  const path = usePathname();
  const short = useShort();
  const until = day(ent.currentPeriodEnd);
  useEffect(() => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }, []);
  return (
    <MedalPopup
      onClose={onClose}
      medal={<PopupCrown short={short} />}
      ground={ground}
      head={
        <View style={{ alignItems: 'center', gap: 2, paddingBottom: 6 }}>
          <Txt variant="display" center accessibilityRole="header">You are on Pro</Txt>
          <Txt variant="callout" tone="soft" center>{until ? `Everything is unlocked until ${until}.` : 'Everything is unlocked.'}</Txt>
        </View>
      }
    >
      <View style={{ marginTop: -8 }}>
        {planPerks(ent.freeLimits).slice(0, short ? 2 : 3).map((p, i) => <PerkRow key={p.key} perk={p} first={i === 0} />)}
      </View>
      <Button
        variant="brand"
        label={path === '/billing' ? 'Done' : 'See your plan'}
        onPress={() => {
          onClose();
          if (path !== '/billing') router.push('/billing');
        }}
      />
    </MedalPopup>
  );
}

/** An approval older than this is not news any more. */
const NEWS_MS = 3 * 86_400_000;
const seenKey = (userId: string) => `influnet:pro-welcome:${userId}`;

/** The plan to welcome them to: Pro that began while the app was open, or was approved in the last days. Once for each period. */
function useWelcome(userId: string | undefined, request: ProRequest | null | undefined) {
  const { entitlements: ent, isPro } = useEntitlements();
  const wasFree = useRef<string | null>(null);
  const [show, setShow] = useState<string | null>(null);
  const period = ent?.currentPeriodEnd ?? 'on';

  useEffect(() => {
    if (!userId || !ent) return;
    // "unknown" is a plan the server could not read, not a Free one.
    if (!isPro) {
      if (ent.subscriptionsEnabled && ent.status !== 'unknown') wasFree.current = userId;
      setShow(null);
      return;
    }
    const approved = request?.status === 'approved' && !!request.handled_at && Date.now() - new Date(request.handled_at).getTime() < NEWS_MS;
    if (wasFree.current !== userId && !approved) return;
    let gone = false;
    void AsyncStorage.getItem(seenKey(userId)).catch(() => null).then((seen) => {
      if (!gone && seen !== period) setShow(period);
    });
    return () => {
      gone = true;
    };
  }, [userId, ent, isPro, request, period]);

  const close = () => {
    setShow(null);
    if (!userId) return;
    wasFree.current = null;
    void AsyncStorage.setItem(seenKey(userId), period).catch(() => {});
  };
  return { ent: isPro && show === period ? ent : null, close };
}

export function ProPaymentHost({ waiting }: { waiting: boolean }) {
  const userId = useSession((s) => s.session?.user.id);
  const isCreator = useSession((s) => s.profile?.role) === 'influencer';
  const request = useProRequest((s) => s.request);
  const { refresh } = useEntitlements();
  const welcome = useWelcome(isCreator ? userId : undefined, request);
  // A card that arrives while the app is open comes with this notification.
  const news = useNotificationToast((s) => s.queue.find((n) => n.link === '/dashboard/billing')?.id);
  const path = usePathname();
  const todayCard = useToday(greets) && path === '/home';
  const starCard = useLevelUp((s) => !!s.card || !!nextCelebration(s.levelUp));
  const guideOpen = useGuides((s) => !!s.openId);
  // Once for each card each time the app starts: a reminder, not a wall.
  const [closed, setClosed] = useState<string | null>(null);

  useEffect(() => resetProRequest, [userId]);
  useEffect(() => {
    if (!userId || !isCreator) return;
    // The plan too: "Pro is on" arrives as the same notification, and the gold
    // should show without opening the Plan screen.
    const look = () => {
      void loadProRequest();
      void refresh();
    };
    look();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') look();
    });
    return () => sub.remove();
  }, [userId, isCreator, news, refresh]);

  // One card at a time is enough.
  if (!isCreator || waiting || todayCard || starCard || guideOpen) return null;
  if (welcome.ent) return <><PopupOpen /><WelcomeCard ent={welcome.ent} onClose={welcome.close} /></>;

  const pay = request?.payment;
  const key = pay ? pay.sent_at + (pay.problem ?? '') : null;
  // The Plan screen already shows it.
  if (pay?.step !== 'pay' || closed === key || path === '/billing') return null;
  return <><PopupOpen /><PayCard request={request!} onClose={() => setClosed(key)} /></>;
}
