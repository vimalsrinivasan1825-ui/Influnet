/**
 * Forgot password.
 *
 * The login screen had no way out of a forgotten password at all — the web app
 * has had /reset-password since launch, but on mobile a locked-out user's only
 * option was to go find the website themselves.
 *
 * The email's link deliberately lands on the WEB reset page
 * (`${API_BASE_URL}/reset-password`) rather than deep-linking back into the
 * app. Setting a new password needs the recovery token from the email to be
 * exchanged for a session, and the web page already does exactly that,
 * correctly. Routing it through a mobile deep link would mean reimplementing
 * that exchange plus universal-link setup on both platforms, for a flow a user
 * hits once. Sending them to a working page beats a half-built one.
 */
import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { ArrowRight } from 'lucide-react-native';
import { SchemeThemeProvider } from '@/lib/theme';
import { supabase, API_BASE_URL } from '@/lib/supabase';
import { Button, Field, Txt } from '@/components/ui';
import { V3Screen } from '@/components/onboarding/v3-step';
import { useV3 } from '@/components/onboarding/v3-hero';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ForgotPassword() {
  return (
    <SchemeThemeProvider>
      <ForgotScreen />
    </SchemeThemeProvider>
  );
}

function ForgotScreen() {
  const v = useV3();
  const router = useRouter();

  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function sendResetLink() {
    setBusy(true);
    setError(null);

    const { error: authError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${API_BASE_URL}/reset-password`,
    });

    setBusy(false);

    if (authError) {
      setError(authError.message);
      return;
    }
    // Deliberately not distinguishing "sent" from "no such account" — that
    // difference would let anyone probe which emails are registered.
    setSent(true);
  }

  const canSubmit = EMAIL_RE.test(email.trim()) && !busy;

  if (sent) {
    return (
      <V3Screen
        art={require('../../assets/onboarding/v3/ob6.png')}
        artAspect={300 / 284}
        artHeight={170}
        title="Check your inbox"
        sub={`If an account exists for ${email.trim()}, a reset link is on its way. It expires in 30 minutes.`}
        cta={{ label: 'Back to sign in', onPress: () => router.replace('/login') }}
        below={
          <Button label="Use a different email" variant="secondary" style={{ borderWidth: 0, backgroundColor: v.surface }} onPress={() => setSent(false)} />
        }
      >
        <View />
      </V3Screen>
    );
  }

  return (
    <V3Screen
      art={require('../../assets/onboarding/v3/mail3d.png')}
      artAspect={616 / 602}
      artHeight={168}
      title={'Forgot your\npassword?'}
      sub="Enter your email and we'll send a reset link."
      error={null}
      cta={{ label: 'Send reset link', onPress: sendResetLink, loading: busy, disabled: !canSubmit }}
    >
      <Field
        label="Email"
        value={email}
        onChangeText={(x) => {
          setEmail(x);
          if (error) setError(null);
        }}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        placeholder="you@email.com"
        textContentType="emailAddress"
        onSubmitEditing={() => canSubmit && void sendResetLink()}
        returnKeyType="go"
        error={error}
      />
    </V3Screen>
  );
}
