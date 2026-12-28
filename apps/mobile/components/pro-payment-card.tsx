/**
 * "Your Influnet Pro is ready": the payment card the team sends for a Pro
 * request (migration 236). It pops up when the app opens or the card arrives,
 * and stays on the Plan screen until Pro is on.
 */
import { useEffect, useState } from 'react';
import { AppState, Modal, View } from 'react-native';
import { usePathname } from 'expo-router';
import { Clock, Crown } from 'lucide-react-native';
import { nextCelebration } from '@influnet/core';
import { useGuides } from '@/components/guides/use-guides';
import { Button, Card, Txt } from '@/components/ui';
import { useLevelUp } from '@/lib/level-up';
import { useNotificationToast } from '@/lib/notification-toast';
import { loadProRequest, openProPayment, resetProRequest, useProRequest, type ProRequest } from '@/lib/pro-request';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { greets, useToday } from '@/lib/today';

const length = (n: number) => (n === 12 ? '1 year' : `${n} month${n === 1 ? '' : 's'}`);

/** What to pay and the button, shared by the pop-up and the Plan screen. */
export function ProPaymentBody({ request, onOpened }: { request: ProRequest; onOpened?: () => void }) {
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  const pay = request.payment!;
  const amount = `₹${(pay.amount_paise / 100).toLocaleString('en-IN')}`;
  const checking = pay.step === 'checking';
  const Icon = checking ? Clock : Crown;

  return (
    <View style={{ gap: t.spacing.md }}>
      <View style={{ width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: checking ? t.color.surfaceMuted : t.color.brandSoft }}>
        <Icon size={22} color={checking ? t.color.contentSoft : t.color.brand} />
      </View>
      {checking ? (
        <View style={{ gap: 4 }}>
          <Txt variant="title3" accessibilityRole="header">We are checking your payment</Txt>
          <Txt variant="footnote" tone="soft">
            We have your receipt for {amount}. Pro switches on as soon as the payment is confirmed.
          </Txt>
        </View>
      ) : (
        <>
          <View style={{ gap: 2 }}>
            <Txt variant="footnote" tone="soft">Influnet Pro for {length(request.months)}</Txt>
            <Txt variant="display" accessibilityRole="header">{amount}</Txt>
          </View>
          {pay.problem ? (
            <View style={{ backgroundColor: t.color.dangerSoft, borderRadius: 12, padding: 12, gap: 2 }}>
              <Txt variant="footnote" style={{ color: t.color.danger, fontWeight: '700' }}>We could not confirm your last receipt</Txt>
              <Txt variant="footnote" style={{ color: t.color.danger }}>{pay.problem}</Txt>
            </View>
          ) : (
            <Txt variant="footnote" tone="soft">
              {pay.message || 'Pay by UPI or bank transfer, then add your receipt. Pro switches on once we confirm it.'}
            </Txt>
          )}
          <Button
            label={pay.problem ? 'Open payment page' : `Pay ${amount}`}
            loading={busy}
            onPress={async () => {
              setBusy(true);
              onOpened?.();
              await openProPayment(pay.pay_path);
              setBusy(false);
            }}
          />
        </>
      )}
    </View>
  );
}

export function ProPaymentHost({ waiting }: { waiting: boolean }) {
  const userId = useSession((s) => s.session?.user.id);
  const isCreator = useSession((s) => s.profile?.role) === 'influencer';
  const request = useProRequest((s) => s.request);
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
    void loadProRequest();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void loadProRequest();
    });
    return () => sub.remove();
  }, [userId, isCreator, news]);

  const pay = request?.payment;
  if (!isCreator || pay?.step !== 'pay' || closed === pay.sent_at + (pay.problem ?? '')) return null;
  // The Plan screen already shows it, and one card at a time is enough.
  if (waiting || path === '/billing' || todayCard || starCard || guideOpen) return null;
  const close = () => setClosed(pay.sent_at + (pay.problem ?? ''));

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <View accessibilityViewIsModal style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 }}>
        <Card style={{ gap: 8 }}>
          <ProPaymentBody request={request!} onOpened={close} />
          <Button label="Not now" variant="ghost" onPress={close} />
        </Card>
      </View>
    </Modal>
  );
}
