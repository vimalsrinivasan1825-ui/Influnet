import { useCallback, useState } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { Check, X } from 'lucide-react-native';
import {
  BUDGET_RANGES,
  BUSINESS_TYPES,
  COLLAB_TYPES,
  INDIAN_STATES,
  INDUSTRIES,
  isValidGstin,
  isValidWebsite,
  normalizeWebsite,
  isStrongEnoughPassword,
  passwordStrengthScore,
  businessEmailHint,
} from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { completeSignup, useUsernameAvailability, useEmailAvailability, useUsernameSuggestions } from '@/lib/use-signup';
import { usePhoneOtp, useOtpRequirement } from '@/lib/use-phone-otp';
import { useWizardBack } from '@/lib/use-wizard-back';
import { WizardStep } from '@/components/wizard';
import { signupCue } from '@/lib/inzu';
import { NotifyStep, useNotifyStep } from '@/components/notify-step';
import { PhoneOtpStep } from '@/components/phone-otp-step';
import { Chip, ChipWrap, Field, OptionRow, Txt } from '@/components/ui';
import { BrandPreview } from '@/components/signup-preview';
import { CityField } from '@/components/city-field';
import { ConsentFields, NO_CONSENT, consentComplete, consentPayload, type ConsentState } from '@/components/consent-fields';

function toggle(list: string[], value: string) {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

/** Where the phone is confirmed; an expired code comes back here. */
const PHONE_STEP = 2;

export default function BusinessSignup() {
  const t = useTheme();
  const router = useRouter();

  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [consent, setConsent] = useState<ConsentState>(NO_CONSENT);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [company, setCompany] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [industry, setIndustry] = useState('');
  const [businessType, setBusinessType] = useState('');
  const [budget, setBudget] = useState('');
  const [collabPreferences, setCollabPreferences] = useState<string[]>([]);
  const [website, setWebsite] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [registeredAddress, setRegisteredAddress] = useState('');
  const [gstNumber, setGstNumber] = useState('');

  const otp = usePhoneOtp({ email, name, role: 'business_owner' });
  const otpRequired = useOtpRequirement();

  const usernameAvailability = useUsernameAvailability(username);
  const { suggestions, loading: suggestionsLoading } = useUsernameSuggestions(company || name, username.length === 0 || usernameAvailability === 'taken');
  const emailAvailability = useEmailAvailability(email);

  const usernameOk = usernameAvailability === 'available' || usernameAvailability === 'error';
  const emailOk = emailAvailability.status === 'available' || emailAvailability.status === 'error';


  // Both optional, so blank stays valid — only a filled-in value is checked.
  // Mirrors the web wizard's gstValid / websiteValid.
  //
  // gstValid and websiteValid feed their fields' inline error messages
  // ONLY — neither may gate the step below. This is the wizard's last step,
  // so "valid" controls the Create Account button: gating it on either one
  // meant typing a value that was merely incomplete (not yet 15 characters
  // of GSTIN, or a website not yet resolving as one) blocked account
  // creation outright, on fields labelled optional.
  const gstValid = !gstNumber.trim() || isValidGstin(gstNumber);
  const websiteValid = !website.trim() || isValidWebsite(website);

  // Personal address -> tell them now that it lowers the verification score.
  // Same wording and matching rules as web and the server (packages/core).
  const emailHint =
    emailAvailability.status === 'available' || emailAvailability.status === 'error'
      ? (businessEmailHint({ companyName: company, website: websiteValid && website.trim() ? website : undefined, email })?.text ??
        (emailAvailability.status === 'available' ? emailAvailability.message : null))
      : null;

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

    try {
      if (otpRequired && !(await otp.stillGood())) {
        askForNewCode();
        return;
      }
      const result = await completeSignup(email, password, {
        role: 'business_owner',
        name: name.trim(),
        // Phone is collected either way; the token only exists when the gate is on
        // and register ignores it when off.
        phone: otp.phone.trim() || undefined,
        phoneVerificationToken: otp.token ?? undefined,
        companyName: company.trim(),
        username: username.trim().toLowerCase(),
        industry,
        businessType: businessType || undefined,
        marketingBudget: budget || undefined,
        collabPreferences,
        // Normalised the same way web does, so the stored value has a scheme and
        // passes the WebsiteSchema transform server-side. Only sent when valid —
        // same reasoning as gstNumber below: an incomplete value must not turn
        // into a server-side 400 now that it no longer blocks Continue.
        website: websiteValid && website.trim() ? normalizeWebsite(website) : undefined,
        registeredAddress: registeredAddress.trim() || undefined,
        // Only a COMPLETE, valid GSTIN is sent — a half-typed one is treated
        // the same as blank rather than failing the whole signup server-side
        // (register also validates via GstNumberSchema). It can always be
        // added properly later from Settings.
        gstNumber: gstValid && gstNumber.trim() ? gstNumber.trim().toUpperCase() : undefined,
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
      allowLeave();
      // New businesses land on the review screen, not the tabs.
      router.replace(`/verify-business-email?onboarding=1&email=${encodeURIComponent(email.trim().toLowerCase())}` as Href);
    } catch {
      // Something unexpected threw (a network layer error, not a handled
      // { ok: false } result) — surface it rather than leaving the button
      // stuck on "Creating…" forever with no way to tell what happened.
      setError('Something went wrong creating your account. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  // Only from the step on screen, so a double tap cannot skip one.
  const next = () => (step === steps.length - 1 ? void submit() : setStep((s) => (s === step ? s + 1 : s)));
  const back = () => setStep((s) => Math.max(0, s - 1));
  const notify = useNotifyStep(useCallback(() => setStep((s) => (s === step ? s + 1 : s)), [step]));

  // See the creator wizard: keeps back inside the wizard so nothing is lost,
  // and hands back the exemption submit() needs to actually leave on success.
  const allowLeave = useWizardBack(step > 0, back);

  const steps = [
    {
      title: 'Tell us about',
      accent: 'your brand.',
      preview: <BrandPreview company={company} username={usernameOk && username ? username : undefined} />,
      previewLabel: 'How creators will see you',
      valid: name.trim().length > 1 && company.trim().length > 1 && !!username && usernameOk,
      body: (
        <View style={{ gap: t.spacing.lg }}>
          <Field
            label="Your name"
            value={name}
            onChangeText={setName}
            placeholder="Arjun Mehta"
            autoComplete="name"
            autoFocus
          />
          <Field
            label="Company name"
            value={company}
            onChangeText={setCompany}
            placeholder="Kadai Foods"
          />
          <Field
            label="Username"
            value={username}
            onChangeText={(v) => setUsername(v.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
            placeholder="kadaifoods"
            autoCapitalize="none"
            autoCorrect={false}
            error={
              usernameAvailability === 'taken'
                ? 'That handle is taken. Try another.'
                : usernameAvailability === 'invalid' && username.length > 0
                  ? 'Use lowercase letters, numbers, and underscores.'
                  : usernameAvailability === 'error'
                    ? 'Could not check right now — try again in a moment.'
                    : null
            }
            right={
              usernameAvailability === 'checking' ? (
                <ActivityIndicator size="small" color={t.color.contentMuted} />
              ) : usernameAvailability === 'available' ? (
                <Check size={19} color={t.color.ok} />
              ) : usernameAvailability === 'taken' || usernameAvailability === 'error' ? (
                <X size={19} color={t.color.danger} />
              ) : null
            }
          />
          {username.length === 0 && suggestions.length > 0 && (
            <View style={{ gap: t.spacing.sm, marginTop: t.spacing.md }}>
              <Txt variant="footnote" tone="muted" style={{ fontWeight: '700' }}>Try:</Txt>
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
      subtitle: "Use your work email — you'll sign in with it on any device.",
      valid: /\S+@\S+\.\S+/.test(email) && isStrongEnoughPassword(password) && emailOk,
      body: (
        <View style={{ gap: t.spacing.lg }}>
          <Field
            label="Business email"
            value={email}
            onChangeText={setEmail}
            // See the note on the sign-in email field: keyboardType
            // "email-address" is what broke caret placement on Android.
            autoCapitalize="none"
            autoComplete="email"
            placeholder="you@company.com"
            error={emailAvailability.status === 'taken' || emailAvailability.status === 'invalid' ? emailAvailability.message : null}
            hint={emailHint}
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
            ? 'We text you a 6-digit code. Creators trust verified businesses.'
            : 'So creators can reach you about collaborations.',
      // `null` means the requirement is still loading — see the creator wizard.
      valid: otpRequired === null ? false : otpRequired ? !!otp.token : true,
      body: <PhoneOtpStep otp={otp} required={otpRequired === true} note="If you stop halfway, we may email you to help you finish." />,
    },
    ...(Platform.OS === 'web'
      ? []
      : [
          {
            key: 'notify',
            title: 'Never miss',
            accent: 'a creator.',
            subtitle: 'This is how it looks on your phone.',
            valid: true,
            body: <NotifyStep who="brand" status={notify.status} sure={notify.sure} />,
          },
        ]),
    {
      title: 'What does',
      accent: 'your brand do?',
      subtitle: 'Creators see this before they reply.',
      preview: <BrandPreview company={company} username={username} industry={industry || undefined} />,
      previewLabel: 'How creators will see you',
      valid: !!industry,
      body: (
        <View style={{ gap: t.spacing.xl }}>
          <View style={{ gap: t.spacing.sm }}>
            {INDUSTRIES.map((i) => (
              <OptionRow key={i} title={i} selected={industry === i} onPress={() => setIndustry(i)} />
            ))}
          </View>

          <View style={{ gap: t.spacing.sm }}>
            <Txt variant="footnote" tone="muted" style={{ fontWeight: '700' }}>
              Business type
            </Txt>
            <ChipWrap>
              {BUSINESS_TYPES.map((b) => (
                <Chip
                  key={b}
                  label={b}
                  selected={businessType === b}
                  onPress={() => setBusinessType(b)}
                />
              ))}
            </ChipWrap>
          </View>
        </View>
      ),
    },
    {
      title: 'How do you',
      accent: 'want to work?',
      subtitle: 'This shapes the creators we show you.',
      valid: !!budget && collabPreferences.length > 0,
      body: (
        <View style={{ gap: t.spacing.xl }}>
          <View style={{ gap: t.spacing.sm }}>
            <Txt variant="footnote" tone="muted" style={{ fontWeight: '700' }}>
              Monthly marketing budget
            </Txt>
            <ChipWrap>
              {BUDGET_RANGES.map((b) => (
                <Chip key={b} label={b} selected={budget === b} onPress={() => setBudget(b)} />
              ))}
            </ChipWrap>
          </View>

          <View style={{ gap: t.spacing.sm }}>
            <Txt variant="footnote" tone="muted" style={{ fontWeight: '700' }}>
              Content formats you need
            </Txt>
            <ChipWrap>
              {COLLAB_TYPES.map((c) => (
                <Chip
                  key={c}
                  label={c}
                  selected={collabPreferences.includes(c)}
                  onPress={() => setCollabPreferences((p) => toggle(p, c))}
                />
              ))}
            </ChipWrap>
          </View>
        </View>
      ),
    },
    {
      title: 'Where are',
      accent: 'you based?',
      subtitle: 'Your account goes to our team for a quick review after this.',
      // Registered address is required on web too — it is what the review team
      // checks the business against. GST and website are deliberately NOT in
      // this list — see the note on gstValid above.
      valid: !!state && !!city.trim() && !!registeredAddress.trim() && consentComplete(consent),
      body: (
        <View style={{ gap: t.spacing.xl }}>
          <Field
            label="Website"
            value={website}
            onChangeText={setWebsite}
            placeholder="kadaifoods.com"
            autoCapitalize="none"
            keyboardType="url"
            error={websiteValid ? null : 'Enter a valid website (e.g. yourcompany.com)'}
          />
          <CityField label="City" value={city} onChangeText={setCity} placeholder="Chennai" />

          <Field
            label="Registered address"
            value={registeredAddress}
            onChangeText={setRegisteredAddress}
            placeholder="12, Anna Salai, Chennai 600002"
            multiline
            hint="Used by our team to verify your business."
          />

          <Field
            label="GST number"
            value={gstNumber}
            onChangeText={(v) => setGstNumber(v.toUpperCase())}
            placeholder="33ABCDE1234F1Z5"
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={15}
            error={gstValid ? null : 'That does not look like a valid GSTIN.'}
            hint="Optional, but it speeds up review."
          />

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

  const current = steps[step];
  const isNotifyStep = 'key' in current && current.key === 'notify';
  const inzu = signupCue({
    title: current.title,
    name: company || name,
    username,
    availability: usernameAvailability,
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
      subtitle={'subtitle' in current ? current.subtitle : undefined}
      preview={'preview' in current ? current.preview : undefined}
      previewLabel={'previewLabel' in current ? current.previewLabel : undefined}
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
    >
      {current.body}
    </WizardStep>
  );
}
