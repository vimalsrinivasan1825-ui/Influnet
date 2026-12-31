/**
 * The sign-up step that asks for notifications (owner, 2026-12-31: asked while
 * signing up, not after). It shows what one looks like, then the black button opens the
 * phone's own question; whatever they answer, sign-up goes on. "Not now" says once what
 * they could miss, and the second one goes on. It can never be required: the App Store
 * forbids that (guidelines 4.5.4 and 3.2.2). There is no account yet, so nothing is sent to the
 * server here: the root layout registers the phone once the profile exists.
 *
 * Phones that allow notifications without a question (Android 12 and older) see that
 * they are on. Left out in a browser, where there are none.
 */
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { Check } from 'lucide-react-native';
import { PUSH_SETTINGS_STEP } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { askPushPermission, askQuietly, getPushOsStatus } from '@/lib/push';
import { notePushAnswer } from '@/lib/push-answers';
import { answeredInSignup } from '@/lib/push-prompt';
import { Txt } from '@/components/ui';

type Status = Awaited<ReturnType<typeof getPushOsStatus>>;
type Who = 'creator' | 'brand';

export function useNotifyStep(who: Who, onDone: () => void) {
  const [status, setStatus] = useState<Status>('undetermined');
  const [busy, setBusy] = useState(false);
  /** They said "Not now" once. */
  const [sure, setSure] = useState(false);

  useEffect(() => {
    const read = () => void getPushOsStatus().then(setStatus);
    read();
    // They may be back from the phone's Settings.
    const sub = AppState.addEventListener('change', (next) => { if (next === 'active') read(); });
    return () => sub.remove();
  }, []);

  const go = useCallback(() => {
    answeredInSignup();
    onDone();
  }, [onDone]);

  const notNow = useCallback(() => {
    if (!sure) return setSure(true);
    notePushAnswer('signup', 'not_now');
    // The phone is registered with the account, once there is one.
    void askQuietly();
    go();
  }, [sure, go]);

  const next = useCallback(async () => {
    if (busy) return;
    if (status === 'denied') {
      notePushAnswer('signup', 'settings');
      return void Linking.openSettings().catch(() => {});
    }
    let on = status === 'granted';
    if (!on) {
      setBusy(true);
      on = await askPushPermission().catch(() => false);
      setStatus(await getPushOsStatus());
      setBusy(false);
    }
    notePushAnswer('signup', on ? 'allowed' : 'refused');
    go();
  }, [busy, status, go]);

  return {
    status,
    busy,
    sure,
    next: () => void next(),
    label: status === 'granted' ? 'Continue' : status === 'denied' ? 'Open Settings' : sure ? 'Turn on notifications' : ASK[who].button,
    footer: status === 'granted' ? undefined : <NotNow label={sure ? 'Continue without' : 'Not now'} onPress={notNow} />,
  };
}

function NotNow({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" style={{ alignItems: 'center', paddingVertical: 10 }}>
      <Txt variant="bodyStrong" tone="muted">{label}</Txt>
    </Pressable>
  );
}

const ASK: Record<Who, { button: string; title: string; body: string; also: string; miss: string }> = {
  creator: {
    button: 'Tell me when a brand writes',
    title: 'A brand sent you a request',
    body: 'Open it to see what they need.',
    also: 'Also new campaigns, project steps, payments and a short reminder now and then.',
    miss: 'Without them, you could miss a brand’s message.',
  },
  brand: {
    button: 'Tell me when a creator writes',
    title: 'A creator replied to you',
    body: 'Open it to read their message.',
    also: 'Also campaign applications, project steps, payments and a short reminder now and then.',
    miss: 'Without them, you could miss a creator’s message.',
  },
};

export function NotifyStep({ who, status, sure }: { who: Who; status: Status; sure: boolean }) {
  const t = useTheme();
  const ask = ASK[who];
  return (
    <View style={{ gap: t.spacing.md }}>
      <View
        accessible
        accessibilityLabel={`An example: ${ask.title}. ${ask.body}`}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 20, backgroundColor: t.color.surfaceCard, borderWidth: 1, borderColor: t.color.hairline, padding: 14 }}
      >
        <Image source={require('../assets/icon.png')} style={{ width: 40, height: 40, borderRadius: 10 }} />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Txt variant="bodyStrong" style={{ flex: 1 }}>{ask.title}</Txt>
            <Txt variant="footnote" tone="muted">Example</Txt>
          </View>
          <Txt variant="body" tone="soft">{ask.body}</Txt>
        </View>
      </View>
      {status === 'granted' ? (
        <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          <Check size={18} color={t.color.ok} />
          <Txt variant="bodyStrong">Notifications are on for this phone</Txt>
        </View>
      ) : (
        <View accessibilityLiveRegion="polite" style={{ gap: 6 }}>
          {sure && <Txt variant="bodyStrong" center>{ask.miss}</Txt>}
          <Txt variant="footnote" tone="muted" center>
            {status === 'denied' ? PUSH_SETTINGS_STEP : sure ? 'You can turn them off any time in Settings.' : ask.also}
          </Txt>
        </View>
      )}
    </View>
  );
}
