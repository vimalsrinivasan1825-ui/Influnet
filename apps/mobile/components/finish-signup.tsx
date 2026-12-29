/**
 * A login with no profile behind it: the account was made, then refused. Asks
 * only for what stopped it (a fresh phone code, a missing Instagram, a username
 * someone took since) and finishes with the answers given the first time.
 */
import { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { spacing } from '@influnet/tokens';
import { endpoints } from '@/lib/api';
import { useOtpRequirement, usePhoneOtp } from '@/lib/use-phone-otp';
import { useInstagramAvailability, useUsernameAvailability } from '@/lib/use-signup';
import { PhoneOtpStep } from '@/components/phone-otp-step';
import { Button, Field, Screen, Txt } from '@/components/ui';

export const SOCIAL_KEYS = [
  'instagramHandle', 'youtubeHandle', 'twitterHandle', 'facebookHandle', 'linkedinHandle', 'tiktokHandle',
];

export function FinishSignup({
  answers,
  usernameTaken,
  onDone,
  onSignOut,
  signingOut,
}: {
  /** What they typed at signup, kept on the login itself. */
  answers: Record<string, unknown>;
  usernameTaken: boolean;
  onDone: () => Promise<void>;
  onSignOut: () => void;
  signingOut: boolean;
}) {
  const otp = usePhoneOtp();
  const otpRequired = useOtpRequirement();
  const [instagram, setInstagram] = useState('');
  const [username, setUsername] = useState('');
  const [taken, setTaken] = useState(usernameTaken);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const askInstagram =
    answers.role === 'influencer' && !SOCIAL_KEYS.some((k) => String(answers[k] ?? '').trim());
  const instagramCheck = useInstagramAvailability(askInstagram ? instagram : '');
  const usernameCheck = useUsernameAvailability(taken ? username : '');

  // Their number from last time; still editable, in case that was the problem.
  const filled = useRef(false);
  useEffect(() => {
    if (filled.current) return;
    filled.current = true;
    if (typeof answers.phone === 'string') otp.setPhone(answers.phone);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handle = instagram.trim().replace(/^@/, '');
  const ready =
    otpRequired !== null &&
    (!otpRequired || !!otp.token) &&
    (!askInstagram ||
      (handle.length > 1 && instagramCheck.status !== 'taken' && instagramCheck.status !== 'invalid')) &&
    (!taken || usernameCheck === 'available');

  async function finish() {
    setBusy(true);
    setError(null);
    const res = await endpoints.register({
      phone: otp.phone.trim() || undefined,
      phoneVerificationToken: otp.token ?? undefined,
      instagramHandle: askInstagram ? handle : undefined,
      username: taken ? username : undefined,
    });
    if (res.ok) {
      await onDone();
    } else if (res.status === 403) {
      otp.expire();
    } else {
      if (res.status === 409) setTaken(true);
      setError(res.error ?? 'Could not finish your signup. Please try again.');
    }
    setBusy(false);
  }

  const first = String(answers.name ?? '').trim().split(' ')[0];
  return (
    <Screen>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: spacing.xl, paddingVertical: spacing.xl }}
      >
        <View style={{ gap: spacing.sm }}>
          <Txt variant="title1">{first ? `Almost there, ${first}` : 'Almost there'}</Txt>
          <Txt variant="body" tone="soft">
            Your answers are saved. Finish this last bit and your account is ready.
          </Txt>
        </View>
        {otpRequired ? <PhoneOtpStep otp={otp} required /> : null}
        {askInstagram ? (
          <Field
            label="Instagram handle"
            value={instagram}
            onChangeText={setInstagram}
            placeholder="yourhandle"
            autoCapitalize="none"
            autoCorrect={false}
            error={instagramCheck.status === 'taken' || instagramCheck.status === 'invalid' ? instagramCheck.message : null}
            hint="Brands look at this first. You can verify it after you're in."
          />
        ) : null}
        {taken ? (
          <Field
            label="Pick a new username"
            value={username}
            onChangeText={(v) => setUsername(v.toLowerCase().replace(/[^a-z0-9_.]/g, ''))}
            placeholder="yourname"
            autoCapitalize="none"
            autoCorrect={false}
            error={usernameCheck === 'taken' ? 'That one is taken too. Try another.' : null}
            hint="Someone took the one you chose while your signup was waiting."
          />
        ) : null}
        {error ? <Txt variant="footnote" tone="danger">{error}</Txt> : null}
        <View style={{ gap: spacing.sm }}>
          <Button label="Finish signing up" onPress={() => void finish()} disabled={!ready || busy} loading={busy} />
          <Button label="Sign out" variant="ghost" onPress={onSignOut} loading={signingOut} />
        </View>
      </ScrollView>
    </Screen>
  );
}
