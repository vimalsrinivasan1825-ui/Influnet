/** An open request to the team, on the Plan screen: what is done, what happens now, and the one thing to press. */
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { Image } from 'expo-image';
import { endpoints } from '@/lib/api';
import { PRO_ART } from '@/lib/pro-art';
import { loadProRequest, openProPayment, type ProRequest } from '@/lib/pro-request';
import { useTheme } from '@/lib/theme';
import { Button, Card, Txt } from '@/components/ui';
import { day, monthsText, Progress, rupees, StateLine } from './parts';

export function RequestCard({ request, switchingOn }: { request: ProRequest; switchingOn: boolean }) {
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const pay = request.payment;
  const at = switchingOn ? 3 : pay?.step === 'checking' ? 2 : pay?.step === 'pay' ? 1 : 0;
  const amount = pay ? rupees(pay.amount_paise) : '';
  const state = (i: number) => (i < at ? 'done' as const : i === at ? 'now' as const : 'later' as const);

  const head = [
    { art: PRO_ART.wait, title: 'We have your request', body: `${monthsText(request.months)} of Pro. Your payment card is next.` },
    { art: PRO_ART.card, title: `Pay ${amount}`, body: `For ${monthsText(request.months)} of Influnet Pro` },
    { art: PRO_ART.check, title: 'We are checking your payment', body: `We have your receipt for ${amount}. There is nothing more to do.` },
    { art: PRO_ART.on, title: 'Your payment is confirmed', body: 'We are switching Pro on now.' },
  ][at];

  const openPay = async () => {
    if (!pay) return;
    setBusy(true);
    await openProPayment(pay.pay_path);
    setBusy(false);
  };
  const withdraw = () =>
    Alert.alert('Withdraw your request?', 'You can ask again at any time.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Withdraw', style: 'destructive',
        onPress: async () => {
          setBusy(true);
          setProblem(null);
          const res = await endpoints.cancelSubscriptionRequest();
          setBusy(false);
          if (!res.ok) setProblem(res.error || 'Could not withdraw. Please try again.');
          void loadProRequest();
        },
      },
    ]);

  return (
    <Card style={{ gap: t.spacing.lg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Image source={head.art} contentFit="contain" accessible={false} style={{ width: 64, height: 64 }} />
        <View style={{ flex: 1, gap: 2 }}>
          <Txt variant="title2" accessibilityRole="header">{head.title}</Txt>
          <Txt variant="footnote" tone="soft">{head.body}</Txt>
        </View>
      </View>

      {pay?.problem && at === 1 ? (
        <View style={{ backgroundColor: t.color.dangerSoft, borderRadius: 16, padding: 14, gap: 2 }}>
          <Txt variant="footnote" style={{ color: t.color.danger, fontWeight: '600' }}>We could not confirm your last receipt</Txt>
          <Txt variant="footnote" style={{ color: t.color.danger }}>{pay.problem}</Txt>
        </View>
      ) : null}

      <Progress
        steps={[
          { title: at > 0 ? 'Payment card sent' : 'We send you a payment card', body: at === 0 ? `You asked on ${day(request.created_at)}. You get a notification when it is ready.` : undefined, state: state(0) },
          { title: at > 1 ? 'You paid and added your receipt' : 'You pay and add your receipt', body: at === 1 ? pay?.message || 'By UPI or bank transfer, on our payment page.' : undefined, state: state(1) },
          { title: at > 2 ? 'Payment confirmed' : 'We check your payment', body: at === 2 ? 'You get a notification when it is confirmed.' : undefined, state: state(2) },
          { title: at === 3 ? 'Turning Pro on' : 'Pro is on', state: state(3) },
        ]}
      />

      {problem ? <Txt variant="footnote" style={{ color: t.color.danger }}>{problem}</Txt> : null}
      {at === 3 ? <StateLine busy text="Switching Pro on. This can take up to a minute." /> : null}
      {at === 1 ? <Button variant="brand" label={pay?.problem ? 'Open payment page' : `Pay ${amount}`} loading={busy} onPress={openPay} /> : null}
      {at < 2 ? <Button label="Withdraw request" variant="ghost" size="md" onPress={withdraw} disabled={busy} /> : null}
    </Card>
  );
}
