import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Check, X } from 'lucide-react-native';
import {
  COLLAB_TYPES,
  INDIAN_STATES,
  LANGUAGES,
  NICHES,
  parseStartingPrice,
  isStrongEnoughPassword,
  passwordStrengthScore,
} from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { rememberInstagram } from '@/lib/instagram-found';
import { supabase } from '@/lib/supabase';
import { completeSignup, useUsernameAvailability, useEmailAvailability, useUsernameSuggestions, useInstagramAvailability } from '@/lib/use-signup';
import { usePhoneOtp, useSignupConfig } from '@/lib/use-phone-otp';
import { useWizardBack } from '@/lib/use-wizard-back';
import { useSocialConnect } from '@/lib/use-social-connect';
import { WizardStep } from '@/components/wizard';
import { signupCue } from '@/lib/inzu';
import { NotifyStep, useNotifyStep } from '@/components/notify-step';
import { PhoneOtpStep } from '@/components/phone-otp-step';
import { SocialConnectField } from '@/components/social-connect-field';
import { SocialDisclosure } from '@/components/social-disclosure';
import { BioVerifyStep, useBioVerification } from '@/components/bio-verify-step';
import { VerifyLaterCard } from '@/components/verify-later-card';
import { Button, Chip, ChipWrap, Field, Txt } from '@/components/ui';
import { CreatorPreview } from '@/components/signup-preview';
import { CityField } from '@/components/city-field';
import { ConsentFields, NO_CONSENT, consentComplete, consentPayload, type ConsentState } from '@/components/consent-fields';

/** Toggle a value in a multi-select list. */
function toggle(list: string[], value: string) {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

/**
 * A social field passes when it's empty or successfully connected. 'error'
 * passes too — that's our provider failing, not the creator's account, and an
 * Apify outage must never become a signup wall.
 */
function connectedOrEmpty(handle: string, status: string) {
  return !handle.trim() || status === 'connected' || status === 'error';
}

/** Same four options the web wizard offers, same stored values. */
const GENDERS = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'non-binary', label: 'Non-binary' },
  { value: 'prefer-not-to-say', label: 'Prefer not to say' },
];

const ART = {
  name: { src: require('../../../assets/onboarding/v3/il-su1.png'), aspect: 799 / 800, height: 190 },
  link: { src: require('../../../assets/onboarding/v3/il-su2.png'), aspect: 686 / 800, height: 176 },
  login: { src: require('../../../assets/onboarding/v3/il-su3.png'), aspect: 800 / 754, height: 150 },
  phone: { src: require('../../../assets/onboarding/v3/il-su4.png'), aspect: 800 / 743, height: 190 },
  social: { src: require('../../../assets/onboarding/v3/il-soc.png'), aspect: 800 / 797, height: 170 },
  notify: { src: require('../../../assets/onboarding/v3/illus-phone.png'), aspect: 900 / 701, height: 170 },
};
/** Green "Available" / amber "Taken" pill shown inside a field, as in the prototype. */
function StatusPill({ ok, label }: { ok?: boolean; label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: ok ? '#E3F8EC' : '#FDE8E8' }}>
      {ok ? <Check size={13} color="#108A4B" strokeWidth={3} /> : null}
      <Txt style={{ fontSize: 12, fontWeight: '700', color: ok ? '#108A4B' : '#C23030' }}>{label}</Txt>
    </View>
  );
}

function artFor(title: string) {
  if (title.startsWith('First')) return ART.name;
  if (title.startsWith('Claim')) return ART.link;
  if (title.startsWith('Create')) return ART.login;
  if (title.startsWith('Connect') || title.startsWith('Add') || title.startsWith('Confirm')) return ART.social;
  if (title.startsWith('Never')) return ART.notify;
  if (title.startsWith('What')) return ART.name;
  if (title.startsWith('Your rate')) return ART.login;
  return ART.phone;
}

interface Step { title: string; accent: string; subtitle: string; valid: boolean; body: ReactNode; preview?: ReactNode; key?: string }

/** Where the phone is confirmed; an expired code comes back here. */
const PHONE_STEP = 3;

export default function CreatorSignup() {
  const t = useTheme();
  const router = useRouter();

  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [consent, setConsent] = useState<ConsentState>(NO_CONSENT);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [instagram, setInstagram] = useState('');
  const [youtube, setYoutube] = useState('');
  const [twitter, setTwitter] = useState('');
  const [facebook, setFacebook] = useState('');
  const [bio, setBio] = useState('');
  const [gender, setGender] = useState('');
  const [niche, setNiche] = useState<string[]>([]);
  const [languages, setLanguages] = useState<string[]>([]);
  const [collabTypes, setCollabTypes] = useState<string[]>([]);
  const [startingPrice, setStartingPrice] = useState('');
  const [negotiable, setNegotiable] = useState<boolean | null>(null);
  const [city, setCity] = useState('');
  const [state, setState] = useState('');

  // Instagram prefill. Web makes this its own first step ("Connect") and pulls
  // name, bio and follower count off the handle before the user types any of
  // them. Mobile asked for all three by hand, which is the same wizard with more
  // typing on the worse keyboard — and it also meant mobile signups arrived with
  // no instagram_followers, so those creators ranked lower in discovery until
  // their first profile refresh.
  //
  // Attached to the socials step rather than promoted to its own screen: the
  // handle is already collected there, and one more full-screen step before an
  // account exists is a real drop-off cost on a phone.
  const [instagramFollowers, setInstagramFollowers] = useState<number | null>(null);

  const availability = useUsernameAvailability(username);
  const { suggestions, loading: suggestionsLoading } = useUsernameSuggestions(name, username.length === 0 || availability === 'taken');
  const emailAvailability = useEmailAvailability(email);
  const instagramAvailability = useInstagramAvailability(instagram);
  const otp = usePhoneOtp({ email, name, role: 'influencer' });
  const { otpRequired, short } = useSignupConfig();

  // Lookups now run on an explicit Connect tap instead of a typing debounce.
  // The debounce spent a billed provider call on every pause mid-handle —
  // "priya", "priya.sh", "priya.sharm" — and on a phone keyboard those pauses
  // are frequent and long. One tap, one call. See lib/use-social-connect.ts.
  const igConnect = useSocialConnect('instagram', instagram);
  const ytConnect = useSocialConnect('youtube', youtube);
  const xConnect = useSocialConnect('twitter', twitter);
  const fbConnect = useSocialConnect('facebook', facebook);

  // Same rule as web: fill only what the user left blank. The lookup is a
  // convenience, never an authority on their own details.
  useEffect(() => {
    if (igConnect.status !== 'connected' || !igConnect.profile) return;
    const p = igConnect.profile;
    if (p.displayName) setName((prev) => (prev.trim() ? prev : p.displayName!));
    if (p.biography) setBio((prev) => (prev.trim() ? prev : p.biography!));
    setInstagramFollowers(typeof p.followerCount === 'number' ? p.followerCount : null);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }, [igConnect.status, igConnect.profile]);

  const bioVerify = useBioVerification(instagram, username);

  // Chosen for this exact handle while checks were down. It takes the ownership
  // step out of the wizard; a check that later finds the account puts it back.
  const igHandle = instagram.replace(/^@/, '').trim().toLowerCase();
  const [deferredHandle, setDeferredHandle] = useState<string | null>(null);
  const igDeferred = igHandle.length > 1 && deferredHandle === igHandle;
  const igOutage = igConnect.manualAllowed || igDeferred;
  useEffect(() => {
    if (igConnect.status === 'connected') setDeferredHandle(null);
  }, [igConnect.status]);

  // A pass belongs to the handle+username it was checked against; changing
  // either one has to send them back through the check.
  useEffect(() => {
    bioVerify.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instagram, username]);

  // Fail open on a failed check, exactly as the web wizard does: register_profile
  // still enforces uniqueness, so a flaky network must not hard-block signup.
  const usernameOk = availability === 'available' || availability === 'error';
  const emailOk = emailAvailability.status === 'available' || emailAvailability.status === 'error';

  function askForNewCode() {
    otp.expire();
    setStep(PHONE_STEP);
  }

  async function submit() {
    // Nothing may be created from a wizard with a hole in it: the server would
    // refuse the profile after the login exists.
    const missing = steps.findIndex((s) => !s.valid);
    if (missing !== -1) {
      setStep(missing);
      setError('Please finish this step first.');
      return;
    }
    setBusy(true);
    setError(null);

    // No client-side "is this username still free" recheck here on purpose —
    // it used to run right before this, but it could not tell "taken by a
    // stranger" apart from "taken by me, because this exact retry already
    // succeeded once." That false positive bounced a person with a genuinely
    // just-created account back to step 1 with a "taken by someone else"
    // error and no way forward. register_profile already enforces uniqueness
    // server-side (see the error branch below), and completeSignup's own
    // resume logic handles the retry case correctly — so the server is now
    // the only source of truth here, not a racy client guess.
    try {
      if (otpRequired && !(await otp.stillGood())) {
        askForNewCode();
        return;
      }
      const result = await completeSignup(email, password, {
        role: 'influencer',
        name: name.trim(),
        // Phone is collected either way; the token only exists when the gate is on
        // and register ignores it when off.
        phone: otp.phone.trim() || undefined,
        phoneVerificationToken: otp.token ?? undefined,
        username: username.trim().toLowerCase(),
        instagramHandle: instagram.trim().replace(/^@/, '') || undefined,
        instagramDeferred: igDeferred || undefined,
        // The account comes first; it stays locked until Instagram is verified.
        shortSignup: short || undefined,
        // Only sent when the scrape actually returned one, matching web. Without
        // it a mobile signup landed with instagram_followers NULL and ranked
        // below equivalent web signups in discovery until the first refresh.
        instagramFollowers: instagramFollowers ?? undefined,
        youtubeHandle: youtube.trim().replace(/^@/, '') || undefined,
        twitterHandle: twitter.trim().replace(/^@/, '') || undefined,
        facebookHandle: facebook.trim().replace(/^@/, '') || undefined,
        // Audience numbers from the Connect lookups the creator already ran,
        // for the same reason instagramFollowers is sent: a profile that lands
        // with NULL followers ranks below everyone in discovery until its first
        // in-app refresh.
        youtubeSubscribers: ytConnect.profile?.followerCount ?? undefined,
        twitterFollowers: xConnect.profile?.followerCount ?? undefined,
        facebookFollowers: fbConnect.profile?.followerCount ?? undefined,
        bio: bio.trim() || undefined,
        gender: gender || undefined,
        niche,
        languages,
        collabTypes,
        startingPrice: parseStartingPrice(startingPrice) ?? undefined,
        priceNegotiable: negotiable ?? undefined,
        city: city.trim() || undefined,
        state: state || undefined,
        location: [city.trim(), state].filter(Boolean).join(', ') || undefined,
        // The server refuses a signup without both and records the time itself
        // (signup_consents, migration 162); they ride in auth metadata too.
        ...consentPayload(consent),
      });

      if (result.phoneExpired) {
        askForNewCode();
        return;
      }
      if (!result.ok) {
        setError(result.error ?? 'Could not create your account.');
        return;
      }
      if (result.needsConfirmation) {
        setError(
          'Check your email to confirm your address, then sign in — your details are saved.'
        );
        return;
      }
      // The wizard's back interception cancels ANY removal of this screen —
      // this one included, which is why a successful signup used to bounce
      // back a step instead of entering the app. Stand it down first.
      rememberInstagram((await supabase.auth.getSession()).data.session?.user.id, instagram, igConnect.profile);
      allowLeave();
      router.replace('/');
    } catch {
      // Something unexpected threw (a network layer error, not a handled
      // { ok: false } result) — surface it rather than leaving the button
      // stuck on "Creating…" forever with no way to tell what happened.
      setError('Something went wrong creating your account. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const next = () => {
    // On the celebration, every affordance funnels through the same guarded
    // advance — otherwise a footer tap plus the auto-advance timer would move
    // two steps and skip a question outright.
    if (isBioVerifyStep) return advanceFromVerify();
    // Only from the step on screen: a tap landing together with the timer below,
    // or a double tap, used to jump two and skip the Instagram step.
    return step === steps.length - 1 ? void submit() : setStep((s) => (s === step ? s + 1 : s));
  };
  const back = () => setStep((s) => Math.max(0, s - 1));

  // Turns the header chevron / swipe / Android back into "one step back" for
  // every step past the first, so answers (and a verified OTP) survive.
  // `allowLeave` is the exemption submit() uses — without it the same
  // interception also cancelled the post-signup router.replace.
  const allowLeave = useWizardBack(step > 0, back);

  // A verified bio is the one step that moves the wizard forward on its own —
  // everywhere else the user taps Continue. Wait, per user request, this no
  // longer auto-advances. The user must manually click Continue on the sticky footer.
  const advanceFromVerify = useCallback(() => {
    setStep((s) => (s === step ? s + 1 : s));
  }, [step]);

  const notify = useNotifyStep(advanceFromVerify);

  // Verified: let the green state sit for a moment, then move on by itself.
  useEffect(() => {
    if (step !== PHONE_STEP || !otp.token || !otpRequired) return;
    const timer = setTimeout(() => setStep((x) => (x === PHONE_STEP ? x + 1 : x)), 2500);
    return () => clearTimeout(timer);
  }, [step, otp.token, otpRequired]);

  const phoneAndBefore = [
    {
      title: 'First, what should',
      accent: 'we call you?',
      subtitle: 'Use the name your audience already knows.',
      valid: name.trim().length > 1,
      body: (
        <View>
          <Field
            label="Display name"
            value={name}
            onChangeText={setName}
            placeholder="Your name"
            autoComplete="name"
            autoFocus
          />
          <Txt style={{ marginTop: 12, textAlign: 'center', fontSize: 12.5, color: '#9C9CB0' }}>Shown on your profile and to brands.</Txt>
        </View>
      ),
    },
    {
      title: 'Claim your',
      accent: 'influnet link.',
      subtitle: "It's the link you'll add to your social profiles.",
      valid: usernameOk,
      body: (
        <View style={{ gap: t.spacing.lg }}>
        <Field
          autoFocus
          left={<Txt style={{ fontSize: 15, color: '#9C9CB0', fontWeight: '500' }}>influnet.io/</Txt>}
          value={username}
          onChangeText={(v) => setUsername(v.toLowerCase().replace(/[^a-z0-9_.]/g, ''))}
          placeholder="yourname"
          autoCapitalize="none"
          autoCorrect={false}
          error={
            availability === 'taken'
              ? 'That handle is taken. Try another.'
              : availability === 'invalid' && username.length > 0
                ? 'Use 3–30 letters, numbers, dots or underscores.'
                : availability === 'error'
                  ? 'Could not check right now — try again in a moment.'
                  : null
          }
          right={
            availability === 'checking' ? (
              <ActivityIndicator size="small" color={t.color.contentMuted} />
            ) : availability === 'available' ? (
              <StatusPill ok label="Available" />
            ) : availability === 'taken' ? (
              <StatusPill label="Taken" />
            ) : availability === 'error' ? (
              <X size={19} color={t.color.danger} />
            ) : null
          }
        />
        {username.length === 0 && suggestions.length > 0 && (
          <View style={{ gap: t.spacing.sm, marginTop: t.spacing.md }}>
            <Txt variant="footnote" tone="soft">Try:</Txt>
            <ChipWrap>
              {suggestions.map((s) => (
                <Chip key={s} label={s} selected={false} onPress={() => setUsername(s)} />
              ))}
            </ChipWrap>
          </View>
        )}
      </View>
    ),
  },
  {
    title: 'Create your',
    accent: 'login.',
    subtitle: "You'll use these to sign in on any device.",
    valid:
      /\S+@\S+\.\S+/.test(email) &&
      emailOk &&
      isStrongEnoughPassword(password) &&
      confirmPassword === password,
    body: (
      <View style={{ gap: t.spacing.md }}>
        <Field
          label="Email"
          autoFocus
          value={email}
          onChangeText={setEmail}
          // See the note on the sign-in email field: keyboardType
          // "email-address" is what broke caret placement on Android.
          autoCapitalize="none"
          autoComplete="email"
          placeholder="you@example.com"
          error={emailAvailability.status === 'taken' || emailAvailability.status === 'invalid' ? emailAvailability.message : null}
          hint={emailAvailability.status === 'available' ? emailAvailability.message : null}
          right={
            emailAvailability.status === 'checking' ? (
              <ActivityIndicator size="small" color={t.color.contentMuted} />
            ) : emailAvailability.status === 'available' ? (
              <Check size={19} color={t.color.ok} />
            ) : emailAvailability.status === 'taken' || emailAvailability.status === 'error' ? (
              <X size={19} color={t.color.danger} />
            ) : null
          }
        />
          <Field
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
            // Real-time strength feedback rather than a single static
            // "8 characters" line — the wizard now actually enforces
            // more than length (see isStrongEnoughPassword), so a
            // password can be 8 characters and still not pass.
            error={
              password.length > 0 && !isStrongEnoughPassword(password)
                ? passwordStrengthScore(password) === 0
                  ? 'At least 8 characters.'
                  : 'Add a number, a symbol, or a longer phrase.'
                : null
            }
            hint="At least 8 characters, mixing in a number or a symbol."
            placeholder="Create a password"
          />
          <Field
            label="Confirm password"
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
            placeholder="Repeat your password"
            error={confirmPassword.length > 0 && confirmPassword !== password && confirmPassword.length >= password.length ? "Passwords don't match." : null}
            right={confirmPassword.length > 0 && confirmPassword === password ? <Check size={19} color={t.color.ok} /> : null}
          />
        </View>
      ),
    },
    // Always present: the number is collected either way. Only the verification
    // requirement is server-driven — see useOtpRequirement().
    {
      title: otpRequired ? 'Verify your' : 'Your mobile',
      accent: otpRequired ? 'mobile.' : 'number.',
      subtitle:
        otpRequired === null
          ? 'Checking whether verification is required…'
          : otpRequired
            ? 'We text you a 6-digit code. Brands trust verified numbers.'
            : 'So brands can reach you about collaborations.',
      // `null` means the requirement is still loading. Blocking for that moment
      // is safer than letting someone past a gate that turns out to be on, which
      // register would then reject with the account already created.
      valid: otpRequired === null ? false : otpRequired ? !!otp.token : true,
      body: <PhoneOtpStep otp={otp} required={otpRequired === true} note="If you stop halfway, we may email you to help you finish." />,
    },
    ...(Platform.OS === 'web'
      ? []
      : [
          {
            key: 'notify',
            title: 'Never miss',
            accent: 'a brand.',
            subtitle: 'This is how it looks on your phone.',
            valid: true,
            body: <NotifyStep who="creator" status={notify.status} sure={notify.sure} />,
          },
        ]),
  ];

  // Everything else is asked once they are in (app/setup/[item].tsx).
  const shortEnd = [
    {
      title: 'Add your',
      accent: 'Instagram.',
      subtitle: 'We fill in your profile from it. You verify it once your account is made.',
      valid:
        instagram.trim().length > 1 &&
        // A private account can still join: it has to be public to be verified.
        ['connected', 'private', 'error'].includes(igConnect.status) &&
        instagramAvailability.status !== 'taken' &&
        instagramAvailability.status !== 'invalid' &&
        consentComplete(consent),
      body: (
        <View style={{ gap: t.spacing.lg }}>
          <SocialConnectField
            platform="instagram"
            label="Instagram handle"
            value={instagram}
            onChangeText={setInstagram}
            connect={igConnect}
            privateOk
            error={
              instagramAvailability.status === 'taken' || instagramAvailability.status === 'invalid'
                ? instagramAvailability.message
                : null
            }
          />
          <ConsentFields value={consent} onChange={setConsent} />
        </View>
      ),
    },
  ];

  const longEnd = [
    {
      title: 'Connect where',
      accent: 'you post.',
      subtitle: 'We pull your followers and engagement, so brands see real numbers.',
      // Web requires at least one handle rather than Instagram specifically.
      // Any handle that was TYPED must be one we actually found — connecting it
      // is what turns a string into a checked account; clearing the field is
      // still a valid way past this step if another social covers it. `error`
      // deliberately passes: a provider outage must not become a signup wall.
      valid:
        // Instagram is the one required account: it carries the ownership
        // check on the next step, and it's what brands look for first.
        instagram.trim().length > 1 &&
        connectedOrEmpty(instagram, igConnect.status) &&
        connectedOrEmpty(youtube, ytConnect.status) &&
        connectedOrEmpty(twitter, xConnect.status) &&
        connectedOrEmpty(facebook, fbConnect.status) &&
        instagramAvailability.status !== 'taken' &&
        instagramAvailability.status !== 'invalid',
      body: (
        <View style={{ gap: t.spacing.lg }}>
          {igOutage ? null : (
            <Txt variant="footnote" tone="muted">
              Add your Instagram, then tap Connect so we can check it&apos;s public and show you what
              we found. Nothing is posted to your accounts.
            </Txt>
          )}
          <SocialConnectField
            platform="instagram"
            label="Instagram handle"
            value={instagram}
            onChangeText={setInstagram}
            connect={igConnect}
            error={
              instagramAvailability.status === 'taken' || instagramAvailability.status === 'invalid'
                ? instagramAvailability.message
                : null
            }
            hint={
              instagramAvailability.status === 'available' ? instagramAvailability.message : null
            }
            outage={
              igOutage ? (
                <VerifyLaterCard
                  handle={instagram}
                  chosen={igDeferred}
                  onChoose={() => setDeferredHandle(igHandle)}
                  onRetry={igConnect.connect}
                />
              ) : null
            }
          />
          <SocialDisclosure
            subtitle="Optional. After signup you verify each one with your Influnet link, and brands see it once it is verified."
            items={[
              {
                platform: 'youtube',
                label: 'YouTube',
                filled: youtube.trim().length > 0,
                body: (
                  <SocialConnectField
                    platform="youtube"
                    label="YouTube channel"
                    value={youtube}
                    onChangeText={setYoutube}
                    connect={ytConnect}
                    placeholder="@yourchannel"
                  />
                ),
              },
              {
                platform: 'facebook',
                label: 'Facebook',
                filled: facebook.trim().length > 0,
                body: (
                  <SocialConnectField
                    platform="facebook"
                    label="Facebook page or profile"
                    value={facebook}
                    onChangeText={setFacebook}
                    connect={fbConnect}
                    placeholder="yourpage"
                  />
                ),
              },
              {
                platform: 'twitter',
                label: 'X',
                filled: twitter.trim().length > 0,
                body: (
                  <SocialConnectField
                    platform="twitter"
                    label="X (Twitter) handle"
                    value={twitter}
                    onChangeText={setTwitter}
                    connect={xConnect}
                  />
                ),
              },
            ]}
          />
        </View>
      ),
    },
    // Ownership gate. Only stands between the user and an account when they
    // actually claimed an Instagram handle — someone signing up on YouTube or
    // X alone has nothing to prove here and skips it entirely.
    ...(instagram.trim().length > 1 && !igDeferred
      ? [
          {
            key: 'bio-verify' as const,
            title: 'Confirm your',
            accent: 'Instagram.',
            subtitle:
              'Put your Influnet link in your Instagram links so brands know the handle really belongs to you.',
            valid: bioVerify.status === 'verified',
            body: (
              <BioVerifyStep
                handle={instagram}
                username={username}
                name={name}
                status={bioVerify.status}
                message={bioVerify.message}
                canDefer={bioVerify.canDefer}
                onLater={() => setDeferredHandle(igHandle)}
                onVerify={() => void bioVerify.verify()}
              />
            ),
          },
        ]
      : []),
    {
      title: 'What do you',
      accent: 'create?',
      subtitle: 'Pick your niches and formats. They show on your profile.',
      preview: <CreatorPreview name={name} username={username} niches={niche} />,
      valid: niche.length > 0 && collabTypes.length > 0 && bio.trim().length > 0,
      body: (
        <View style={{ gap: t.spacing.xl }}>
          <Field
            label="Short bio"
            value={bio}
            onChangeText={setBio}
            placeholder="Food and travel creator from Chennai. I make recipe reels and honest restaurant reviews."
            multiline
            hint="This is the first thing brands read on your profile."
          />

          <View style={{ gap: t.spacing.sm }}>
            <Txt variant="footnote" tone="muted" style={{ fontWeight: '700' }}>
              Niches
            </Txt>
            <ChipWrap>
              {NICHES.map((n) => (
                <Chip key={n} label={n} selected={niche.includes(n)} onPress={() => setNiche((p) => toggle(p, n))} />
              ))}
            </ChipWrap>
          </View>

          <View style={{ gap: t.spacing.sm }}>
            <Txt variant="footnote" tone="muted" style={{ fontWeight: '700' }}>
              Formats
            </Txt>
            <ChipWrap>
              {COLLAB_TYPES.map((c) => (
                <Chip
                  key={c}
                  label={c}
                  selected={collabTypes.includes(c)}
                  onPress={() => setCollabTypes((p) => toggle(p, c))}
                />
              ))}
            </ChipWrap>
          </View>

          <View style={{ gap: t.spacing.sm }}>
            <Txt variant="footnote" tone="muted" style={{ fontWeight: '700' }}>
              Languages
            </Txt>
            <ChipWrap>
              {LANGUAGES.map((l) => (
                <Chip
                  key={l}
                  label={l}
                  selected={languages.includes(l)}
                  onPress={() => setLanguages((p) => toggle(p, l))}
                />
              ))}
            </ChipWrap>
          </View>
        </View>
      ),
    },
    {
      title: 'Your rate',
      accent: 'and city.',
      subtitle: 'A rough guide for brands. You can change it any time.',
      valid: parseStartingPrice(startingPrice) !== null && negotiable !== null && !!state && !!gender && consentComplete(consent),
      body: (
        <View style={{ gap: t.spacing.xl }}>
          <View style={{ gap: t.spacing.sm }}>
            <Txt variant="footnote" tone="muted" style={{ fontWeight: '700' }}>
              Gender
            </Txt>
            <ChipWrap>
              {GENDERS.map((g) => (
                <Chip
                  key={g.value}
                  label={g.label}
                  selected={gender === g.value}
                  onPress={() => setGender(g.value)}
                />
              ))}
            </ChipWrap>
          </View>

          <View style={{ gap: t.spacing.sm }}>
            <Field
              label="Your starting price (₹)"
              value={startingPrice}
              onChangeText={(v) => setStartingPrice(v.replace(/[^0-9]/g, '').slice(0, 8))}
              placeholder="5000"
              keyboardType="number-pad"
              hint="The least you charge for one collaboration."
            />
          </View>

          <View style={{ gap: t.spacing.sm }}>
            <Txt variant="footnote" tone="muted" style={{ fontWeight: '700' }}>
              Open to negotiation?
            </Txt>
            <ChipWrap>
              <Chip label="Yes" selected={negotiable === true} onPress={() => setNegotiable(true)} />
              <Chip label="No, fixed price" selected={negotiable === false} onPress={() => setNegotiable(false)} />
            </ChipWrap>
          </View>

          <CityField label="City" value={city} onChangeText={setCity} placeholder="Bengaluru" />

          <View style={{ gap: t.spacing.sm }}>
            <Txt variant="footnote" tone="muted" style={{ fontWeight: '700' }}>
              State
            </Txt>
            <ChipWrap>
              {INDIAN_STATES.map((s) => (
                <Chip key={s} label={s} selected={state === s} onPress={() => setState(s)} />
              ))}
            </ChipWrap>
          </View>

          <ConsentFields value={consent} onChange={setConsent} />
        </View>
      ),
    },
  ];

  const steps: Step[] = [...phoneAndBefore, ...(short ? shortEnd : longEnd)];

  // Clamped because the step list is now dynamic: clearing the Instagram
  // handle removes the ownership step, and an index left pointing past the end
  // would render `undefined` and crash the wizard.
  const current = steps[Math.min(step, steps.length - 1)];

  // True only while the ownership step is showing its verified celebration —
  // the one place Continue means "finish the celebration", not "next question".
  const isBioVerifyStep = 'key' in current && current.key === 'bio-verify' && bioVerify.status === 'verified';

  const isNotifyStep = 'key' in current && current.key === 'notify';
  const inzu = signupCue({
    title: current.title,
    name,
    username,
    availability,
    free: suggestions.find((s) => s !== username),
    onUse: setUsername,
    password,
    otpSent: !!otp.notice,
    phoneVerified: !!otp.token,
  });

  return (
    <WizardStep
      step={step}
      total={steps.length}
      title={current.title}
      accent={'accent' in current ? current.accent : undefined}
      subtitle={current.subtitle}
      preview={'preview' in current ? current.preview : undefined}
      onNext={isNotifyStep ? notify.next : next}
      onBack={step > 0 ? back : undefined}
      isLastStep={step === steps.length - 1}
      nextLabel={isNotifyStep ? notify.label : step === steps.length - 1 ? 'Create account' : 'Continue'}
      nextDisabled={!current.valid || busy}
      busy={busy || (isNotifyStep && notify.busy)}
      footer={isNotifyStep ? notify.footer : undefined}
      error={error}
      inzu={busy ? null : inzu}
      onSignIn={() => {
        allowLeave();
        router.replace('/login');
      }}
      art={artFor(current.title)}
    >
      {current.body}
    </WizardStep>
  );
}
