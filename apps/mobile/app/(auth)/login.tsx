import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { Eye, EyeOff } from 'lucide-react-native';
import { Pressable } from 'react-native';
import { SchemeThemeProvider, useTheme } from '@/lib/theme';
import { supabase } from '@/lib/supabase';
import { loginCue } from '@/lib/inzu';
import { useSession } from '@/lib/session';
import { Field, Txt } from '@/components/ui';
import { V3Screen } from '@/components/onboarding/v3-step';
import { CREATOR_PINK, useV3 } from '@/components/onboarding/v3-hero';


export default function Login() {
  return (
    <SchemeThemeProvider>
      <LoginScreen />
    </SchemeThemeProvider>
  );
}

function LoginScreen() {
  const t = useTheme();
  const v = useV3();
  const router = useRouter();
  // `next` and `message` come from the website's login links (apps/web/src/lib/phone-app.ts).
  const { add, next, message } = useLocalSearchParams<{ add?: string; next?: string; message?: string }>();
  const adding = add === '1';
  const activateSession = useSession((s) => s.activateSession);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function signIn() {
    setBusy(true);
    setError(null);

    const { data, error: authError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    if (authError) {
      // Supabase returns the same message for a bad password and an unknown
      // account, on purpose — don't dress it up into something more specific.
      setError(
        authError.message === 'Invalid login credentials'
          ? 'That email and password combination did not match an account.'
          : authError.message
      );
      setBusy(false);
      return;
    }

    /**
     * Seed the store from the session we were just handed, rather than waiting
     * for onAuthStateChange to deliver it.
     *
     * This used to read only `error` and navigate straight away, which is a
     * race the user loses more often than not:
     *
     *   1. signInWithPassword resolves; the auth listener has NOT fired yet, so
     *      the store's `session` is still null.
     *   2. loadProfile() early-returns on `!get().session` — so no profile is
     *      fetched either, and it silently looks like it worked.
     *   3. router.replace('/') renders the gate, which sees `ready === true`
     *      (set at startup) and `session === null`, and redirects to /welcome.
     *
     * The symptom is the confusing one: a CORRECT password shows no error at
     * all and dumps you back on the Creator/Business chooser, because nothing
     * failed — the app simply asked "is there a session?" a few milliseconds
     * too early. Setting it explicitly makes the hand-off deterministic; the
     * listener firing afterwards with the same session is a harmless no-op.
     */
    if (!data.session) {
      // Only reachable if the project starts requiring email confirmation.
      // Better a plain sentence than a silent bounce back to the chooser.
      setError('Your email address has not been confirmed yet. Check your inbox and try again.');
      setBusy(false);
      return;
    }

    // `adding` = a second account was signed in while another was live. That
    // path has to tear the previous account's caches/connections down and
    // remount, or the app keeps showing the old account's data.
    await activateSession(data.session, adding);
    setBusy(false);
    // The gate at '/' repairs an account without a profile, so it always comes first then.
    router.replace(next?.startsWith('/') && useSession.getState().profile ? (next as Href) : '/');
  }

  const canSubmit = email.trim().length > 0 && password.length > 0 && !busy;

  return (
    <V3Screen
      art={require('../../assets/onboarding/v3/il-su5.png')}
      artAspect={800 / 733}
      artHeight={200}
      title={adding ? 'Add an\naccount' : 'Welcome back'}
      sub={adding ? 'Sign in to another account. You can switch between them any time.' : message?.slice(0, 120) || 'Sign in with your email to pick up where you left off.'}
      error={error}
      inzu={busy ? null : loginCue({ adding, password, failed: !!error })}
      inzuSide="left"
      hideBack={!router.canGoBack()}
      cta={{ label: 'Sign in', onPress: signIn, loading: busy, disabled: !canSubmit }}
      below={
        <Pressable onPress={() => (adding ? router.push('/signup') : router.replace('/signup'))} hitSlop={8} accessibilityRole="button" style={{ alignItems: 'center', paddingVertical: 6 }}>
          <Txt style={{ fontSize: 15.5, color: v.ink2 }}>
            New here? <Txt style={{ fontSize: 16.5, fontWeight: '600', color: CREATOR_PINK }}>Create account</Txt>
          </Txt>
        </Pressable>
      }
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
        // No keyboardType: "email-address" broke caret placement on some Android keyboards.
        placeholder="you@email.com"
        textContentType="emailAddress"
        returnKeyType="next"
      />
      <View style={{ height: 12 }} />
      <Field
        label="Password"
        value={password}
        onChangeText={(x) => {
          setPassword(x);
          if (error) setError(null);
        }}
        secureTextEntry={!show}
        autoCapitalize="none"
        autoComplete="current-password"
        textContentType="password"
        placeholder="Password"
        onSubmitEditing={() => canSubmit && void signIn()}
        returnKeyType="go"
        right={
          <Pressable onPress={() => setShow((x) => !x)} hitSlop={10} accessibilityLabel={show ? 'Hide password' : 'Show password'}>
            {show ? <EyeOff size={20} color={v.ink3} /> : <Eye size={20} color={v.ink3} />}
          </Pressable>
        }
      />
      <Pressable onPress={() => router.push('/forgot-password')} hitSlop={8} accessibilityRole="button" style={{ alignSelf: 'flex-end', marginTop: 12, paddingVertical: 4 }}>
        <Txt style={{ fontSize: 13.5, color: v.ink2, fontWeight: '500' }}>Forgot password?</Txt>
      </Pressable>
    </V3Screen>
  );
}
