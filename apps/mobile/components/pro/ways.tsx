/**
 * The ways to get Pro. The Plan screen lists them as rows; each opens its own
 * sheet from the bottom that says what will happen, does it, and then says what
 * did happen. No alerts: the sheet always holds the latest state.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from 'react';
import { AppState, Linking, Platform, View } from 'react-native';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { ArrowUpRight } from 'lucide-react-native';
import { formatPrice, gstLine, periodLength, periodWord, proTerms, type Entitlements } from '@influnet/core';
import { endpoints } from '@/lib/api';
import { PRO_ART } from '@/lib/pro-art';
import { loadProRequest } from '@/lib/pro-request';
import { API_BASE_URL } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { useEntitlementsStore, waitForPro } from '@/lib/use-entitlements';
import type { usePlayBilling } from '@/lib/use-play-billing';
import { HIDE_PRO_PRICE, HIDE_PRO_PURCHASE, useUpgrade } from '@/lib/use-upgrade';
import { PayMarks } from '@/components/payment-marks';
import { Button, Field, SegmentedControl, Sheet, Txt, type SheetRef } from '@/components/ui';
import { monthsText, Progress, StateLine, Steps } from './parts';

export type Way = 'play' | 'card' | 'web' | 'team';
type Play = ReturnType<typeof usePlayBilling>;

export interface WayRow { key: Way; title: string; hint: string }

/**
 * The special price, where this app may show it: not in the App Store app (HIDE_PRO_PRICE),
 * and not where Google Play takes the payment, because Play charges its own price.
 */
export const offerShown = (ent: Entitlements, playAvailable: boolean) => (HIDE_PRO_PRICE || playAvailable ? null : ent.offer ?? null);

const forTime = (days: number) => (periodWord(days) === 'month' ? 'a month' : `for ${periodLength(days)}`);

/** Only what works on this phone, best first. */
export function waysToPay(ent: Entitlements, play: Play): WayRow[] {
  const { paise, currency, days } = proTerms(ent);
  const rows: WayRow[] = [];
  if (play.available && play.ready) rows.push({ key: 'play', title: 'Google Play', hint: play.price ? `${play.price} a month, renews by itself` : 'Renews by itself every month' });
  if (!play.available && !HIDE_PRO_PURCHASE) rows.push({ key: 'card', title: 'Pay now', hint: `${formatPrice(paise, currency)} ${forTime(days)}, by UPI or card` });
  if (!play.available && Platform.OS !== 'web') rows.push({ key: 'web', title: 'Pay on the website', hint: 'Opens influnet.io, then come back here' });
  rows.push({ key: 'team', title: 'Pay our team directly', hint: 'We send you a payment card' });
  return rows;
}

export type WaysRef = { open: (way: Way) => void; close: () => void };

export const WaysSheet = forwardRef<WaysRef, { ent: Entitlements; play: Play }>(function WaysSheet({ ent, play }, ref) {
  const sheet = useRef<SheetRef>(null);
  const [way, setWay] = useState<Way>('team');
  const close = useCallback(() => sheet.current?.close(), []);
  useImperativeHandle(ref, () => ({
    open: (next) => {
      setWay(next);
      sheet.current?.expand();
    },
    close,
  }), [close]);

  return (
    <Sheet ref={sheet} maxHeight={0.9}>
      {way === 'play' ? <PlayWay play={play} onClose={close} /> : null}
      {way === 'card' ? <CardWay ent={ent} onClose={close} /> : null}
      {way === 'web' ? <WebWay onClose={close} /> : null}
      {way === 'team' ? <TeamWay offer={offerShown(ent, play.available)} onClose={close} /> : null}
    </Sheet>
  );
});

function Head({ art, title, body }: { art: keyof typeof PRO_ART; title: string; body: string }) {
  return (
    <View style={{ alignItems: 'center', gap: 6, paddingTop: 4, paddingBottom: 6 }}>
      <Image source={PRO_ART[art]} contentFit="contain" accessible={false} style={{ width: 104, height: 104, marginBottom: 4 }} />
      <Txt variant="title1" center accessibilityRole="header">{title}</Txt>
      <Txt variant="callout" tone="soft" center>{body}</Txt>
    </View>
  );
}

function Problem({ text }: { text: ReactNode }) {
  const t = useTheme();
  return (
    <View accessibilityLiveRegion="polite" style={{ backgroundColor: t.color.dangerSoft, borderRadius: 16, padding: 14 }}>
      <Txt variant="footnote" style={{ color: t.color.danger }}>{text}</Txt>
    </View>
  );
}

/** Looks for Pro while `on`, and says when it has stopped looking without finding it. */
function useWaiting(on: boolean, onGiveUp: () => void) {
  const giveUp = useRef(onGiveUp);
  giveUp.current = onGiveUp;
  useEffect(() => {
    if (!on) return;
    const stop = waitForPro();
    const timer = setTimeout(() => {
      if (useEntitlementsStore.getState().entitlements?.tier !== 'pro') giveUp.current();
    }, 95_000);
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [on]);
}

const LATE = 'We got your payment, but Pro is taking longer than usual. It turns on by itself. If it has not by tomorrow, write to us in Support.';

function PlayWay({ play, onClose }: { play: Play; onClose: () => void }) {
  const [step, setStep] = useState<'start' | 'pending' | 'on' | 'late'>('start');
  const [problem, setProblem] = useState<string | null>(null);
  useWaiting(step === 'on', () => setStep('late'));
  const buy = async () => {
    setProblem(null);
    const out = await play.subscribe();
    if (out.status === 'active') setStep('on');
    else if (out.status === 'pending') setStep('pending');
    else if (out.status === 'failed') setProblem(out.message);
  };
  if (step !== 'start') {
    return (
      <>
        <Head art="on" title={step === 'pending' ? 'Google is confirming your payment' : 'Payment received'} body={step === 'pending' ? 'Pro turns on as soon as Google says yes. You can close this.' : step === 'late' ? LATE : 'We are switching Pro on now.'} />
        {step === 'on' ? <StateLine busy text="Switching Pro on…" /> : null}
        <Button label="Done" variant="secondary" onPress={onClose} />
      </>
    );
  }
  return (
    <>
      <Head art="play" title="Subscribe with Google Play" body={play.price ? `${play.price} a month. Cancel any time.` : 'Renews every month. Cancel any time.'} />
      <Steps steps={['Pay with UPI, card or anything else on your Google Play account', 'Pro turns on right away', 'It renews by itself. Cancel any time in Play Store, under Subscriptions']} />
      {problem ? <Problem text={problem} /> : null}
      <Button variant="brand" label="Continue to Google Play" loading={play.busy} onPress={buy} />
    </>
  );
}

function CardWay({ ent, onClose }: { ent: Entitlements; onClose: () => void }) {
  const { upgrade, busy } = useUpgrade();
  const [step, setStep] = useState<'start' | 'paid' | 'late'>('start');
  const [problem, setProblem] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  useWaiting(step === 'paid', () => setStep('late'));
  const { paise, currency, days } = proTerms(ent);
  const price = formatPrice(paise, currency);
  const gst = gstLine(proTerms(ent));
  const pay = async () => {
    setProblem(null);
    setClosed(false);
    const out = await upgrade({ paise, days });
    if (out.status === 'paid' || out.status === 'already_pro') setStep('paid');
    else if (out.status === 'cancelled') {
      setClosed(true);
      void useEntitlementsStore.getState().load({ force: true });
    } else setProblem(out.message);
  };
  if (step !== 'start') {
    return (
      <>
        <Head art="on" title="Payment received" body={step === 'late' ? LATE : 'We are switching Pro on now. This takes a few seconds.'} />
        {step === 'paid' ? <StateLine busy text="Switching Pro on…" /> : null}
        <Button label="Done" variant="secondary" onPress={onClose} />
      </>
    );
  }
  return (
    <>
      <Head art="card" title={`Pay ${price}`} body={`${periodWord(days) === 'month' ? 'One month' : periodWord(days) === 'year' ? 'A whole year' : periodLength(days)} of Influnet Pro${gst ? `. ${gst}` : ''}`} />
      <Steps steps={['Choose UPI, card or net banking on the next page', 'Pay safely through Razorpay', 'Come back here. Pro turns on in a few seconds']} />
      <PayMarks />
      {problem ? <Problem text={problem} /> : null}
      {closed ? <StateLine text="The payment page was closed. If you did pay, Pro turns on by itself in a minute." /> : null}
      <Button variant="brand" label={problem || closed ? 'Try again' : `Pay ${price}`} loading={busy} onPress={pay} />
    </>
  );
}

function WebWay({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState<'start' | 'away' | 'checking' | 'none'>('start');
  const [problem, setProblem] = useState(false);
  useWaiting(step === 'checking', () => setStep('none'));

  // Coming back from the browser is the moment to look.
  useEffect(() => {
    if (step !== 'away' && step !== 'none') return;
    let left = false;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') left = true;
      else if (state === 'active' && left) setStep('checking');
    });
    return () => sub.remove();
  }, [step]);

  // The website asks for a login if there is none, then opens its Plan page.
  // Nothing is granted here: Pro arrives once the payment there is confirmed.
  const open = async () => {
    setProblem(false);
    try {
      setStep('away');
      await Linking.openURL(`${API_BASE_URL}/login?next=${encodeURIComponent('/dashboard/billing')}`);
    } catch {
      setStep('start');
      setProblem(true);
    }
  };

  if (step === 'start') {
    return (
      <>
        <Head art="web" title="Pay on the website" body="Influnet opens in your browser" />
        <Steps steps={['Sign in with the same account you use here', 'Pay on the Plan page', 'Come back to the app. Pro turns on by itself']} />
        {problem ? <Problem text="We could not open the website. Open influnet.io in your browser and sign in." /> : null}
        <Button variant="brand" label="Open influnet.io" onPress={open} icon={<ArrowUpRight size={18} color="#fff" />} iconPosition="right" />
      </>
    );
  }
  return (
    <>
      <Head
        art={step === 'none' ? 'wait' : 'web'}
        title={step === 'none' ? 'No payment seen yet' : step === 'checking' ? 'Looking for your payment' : 'Finish on the website'}
        body={step === 'none' ? 'If you have paid, Pro still turns on by itself. If not, you can go back and finish.' : step === 'checking' ? 'This can take up to a minute. You can keep using the app.' : 'Come back here once you have paid.'}
      />
      {step === 'checking' ? <StateLine busy text="Checking with the website…" /> : null}
      {step === 'checking' ? null : <Button label="I have paid, check now" onPress={() => setStep('checking')} />}
      <Button label="Open the website again" variant="secondary" onPress={open} />
      <Button label="Close" variant="ghost" onPress={onClose} />
    </>
  );
}

type MonthsKey = '1' | '3' | '6' | '12';

/** Migration 212: they ask, the team sends a payment card, they pay by UPI or bank and add the receipt. */
function TeamWay({ offer, onClose }: { offer: Entitlements['offer']; onClose: () => void }) {
  const [months, setMonths] = useState<MonthsKey>('1');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  /** Months the request was written down for. */
  const [sent, setSent] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const send = async () => {
    setBusy(true);
    setProblem(null);
    const res = await endpoints.createSubscriptionRequest<{ request: { months: number } }>({
      ...(offer ? { offer: true } : { months: Number(months) }),
      contactPhone: phone.trim() || undefined,
      note: note.trim() || undefined,
    });
    setBusy(false);
    if (res.ok) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setSent(res.data?.request?.months ?? Number(months));
    } else {
      setProblem(res.error || 'Your request was not sent. Please try again.');
      // The price may have changed: show the one that holds now.
      if (res.status === 409) void useEntitlementsStore.getState().load({ force: true });
    }
    void loadProRequest();
  };

  if (sent !== null) {
    return (
      <>
        <Head art="on" title="Request sent" body={`You asked for ${monthsText(sent)} of Pro. Here is what happens now.`} />
        <Progress
          steps={[
            { title: 'You asked for Pro', state: 'done' },
            { title: 'We send you a payment card', body: 'You get a notification here in the app', state: 'now' },
            { title: 'You pay and add your receipt', state: 'later' },
            { title: 'We check it and turn Pro on', state: 'later' },
          ]}
        />
        <Button label="Done" onPress={onClose} />
      </>
    );
  }
  return (
    <>
      <Head art="team" title="Pay our team directly" body="By UPI or bank transfer, with no card needed" />
      {offer ? (
        <StateLine text={`${formatPrice(offer.paise, offer.currency)} for ${periodLength(offer.days)} of Pro${offer.gstPaise ? ', GST included' : ''}`} />
      ) : (
        <>
          <Txt variant="footnote" tone="soft" style={{ fontWeight: '600' }}>How long would you like?</Txt>
          <SegmentedControl<MonthsKey>
            segments={[
              { value: '1', label: '1 month' },
              { value: '3', label: '3 months' },
              { value: '6', label: '6 months' },
              { value: '12', label: '1 year' },
            ]}
            value={months}
            onChange={setMonths}
          />
        </>
      )}
      <Field label="Phone (optional)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={40} />
      <Field label="Note (optional)" value={note} onChangeText={setNote} maxLength={1000} />
      {problem ? <Problem text={problem} /> : null}
      <Button variant="brand" label="Send request" onPress={send} loading={busy} />
      <Txt variant="caption" tone="muted" center>You pay nothing now. The payment card shows the amount first.</Txt>
    </>
  );
}
