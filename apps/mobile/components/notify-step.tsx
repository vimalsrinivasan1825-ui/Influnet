/**
 * The sign-up step that asks for notifications (owner, 2026-12-31: asked while
 * signing up, not after). The black button opens the phone's own question; whatever
 * they answer, sign-up goes on. There is no account yet, so nothing is sent to the
 * server here: the root layout registers the phone once the profile exists.
 *
 * Phones that allow notifications without a question (Android 12 and older) see that
 * they are on. Left out in a browser, where there are none.
 */
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Pressable, View } from 'react-native';
import { Check, Megaphone, MessageCircle, Wallet, type LucideIcon } from 'lucide-react-native';
import { PUSH_SETTINGS_STEP } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { askPushPermission, getPushOsStatus } from '@/lib/push';
import { answeredInSignup } from '@/lib/push-prompt';
import { Txt } from '@/components/ui';

type Status = Awaited<ReturnType<typeof getPushOsStatus>>;

export function useNotifyStep(onDone: () => void) {
  const [status, setStatus] = useState<Status>('undetermined');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const read = () => void getPushOsStatus().then(setStatus);
    read();
    // They may be back from the phone's Settings.
    const sub = AppState.addEventListener('change', (next) => { if (next === 'active') read(); });
    return () => sub.remove();
  }, []);

  const skip = useCallback(() => {
    answeredInSignup();
    onDone();
  }, [onDone]);

  const next = useCallback(async () => {
    if (busy) return;
    if (status === 'denied') return void Linking.openSettings().catch(() => {});
    if (status === 'undetermined') {
      setBusy(true);
      await askPushPermission().catch(() => {});
      setStatus(await getPushOsStatus());
      setBusy(false);
    }
    skip();
  }, [busy, status, skip]);

  return {
    status,
    busy,
    next: () => void next(),
    label: status === 'granted' ? 'Continue' : status === 'denied' ? 'Open Settings' : 'Turn on notifications',
    footer: status === 'granted' ? undefined : <NotNow onPress={skip} />,
  };
}

function NotNow({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" style={{ alignItems: 'center', paddingVertical: 10 }}>
      <Txt variant="bodyStrong" tone="muted">Not now</Txt>
    </Pressable>
  );
}

const ROWS: Record<'creator' | 'brand', [LucideIcon, string][]> = {
  creator: [[MessageCircle, 'A brand writes to you'], [Megaphone, 'New campaigns open'], [Wallet, 'A project step or a payment']],
  brand: [[MessageCircle, 'A creator writes to you'], [Megaphone, 'Someone applies to your campaign'], [Wallet, 'A project step or a payment']],
};

export function NotifyStep({ who, status }: { who: 'creator' | 'brand'; status: Status }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.spacing.md }}>
      <View style={{ borderRadius: t.radii.lg, backgroundColor: t.color.surfaceCard, borderWidth: 1, borderColor: t.color.hairline, paddingHorizontal: t.spacing.lg }}>
        {ROWS[who].map(([Icon, text], i) => (
          <View key={text} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, borderTopWidth: i ? 1 : 0, borderTopColor: t.color.hairline }}>
            <Icon size={20} color={t.color.brand} />
            <Txt variant="body" style={{ flex: 1 }}>{text}</Txt>
          </View>
        ))}
      </View>
      {status === 'granted' ? (
        <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          <Check size={18} color={t.color.ok} />
          <Txt variant="bodyStrong">Notifications are on for this phone</Txt>
        </View>
      ) : (
        <Txt variant="footnote" tone="muted" center>
          {status === 'denied' ? PUSH_SETTINGS_STEP : 'You can change this any time in Settings.'}
        </Txt>
      )}
    </View>
  );
}
