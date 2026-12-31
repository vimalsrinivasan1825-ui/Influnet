/**
 * Signup wizard shell.
 *
 * The web asks for everything on one long form. On a phone that's an abandoned
 * signup, so the same fields become one question per screen with a progress
 * rail, a sticky primary action, and no way to advance until the step is valid.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useNavigation } from 'expo-router';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { Button, KeyboardAvoider, ScreenScroll, StickyFooter, Txt } from '@/components/ui';
import { V3Screen } from '@/components/onboarding/v3-step';
import { InzuStay } from '@/components/inzu';
import { touchInzu, useInzu, type InzuCue } from '@/lib/inzu';
import { SignupProblem } from '@/components/signup-problem';

/** Segmented progress rail — filled segments, not a percentage. */
export function WizardProgress({ step, total }: { step: number; total: number }) {
  const t = useTheme();
  // Done steps ink, the current one pink, the rest quiet — you can read where
  // you are and how far is left without counting.
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
      <View style={{ flex: 1, flexDirection: 'row', gap: 5 }}>
        {Array.from({ length: total }).map((_, i) => (
          <View
            key={i}
            style={{
              flex: 1,
              height: 5,
              borderRadius: 3,
              backgroundColor:
                i < step ? t.color.content : i === step ? t.color.brand : t.color.hairlineStrong,
            }}
          />
        ))}
      </View>
      <Txt variant="footnote" tone="muted" style={{ fontWeight: '700' }}>
        {`${step + 1}/${total}`}
      </Txt>
    </View>
  );
}

export function WizardStep({
  step,
  total,
  title,
  accent,
  subtitle,
  children,
  preview,
  previewLabel = 'How brands will see you',
  onNext,
  onBack,
  nextLabel = 'Continue',
  nextDisabled,
  /**
   * True on the last step, where onNext creates the account rather than just
   * advancing. That's a bigger commitment than "next question" and gets its
   * own explicit, clearly-labeled tap — the header arrow is withheld there on
   * purpose, so "Create account" can only be triggered from the full-width
   * button a thumb has to deliberately land on.
   */
  isLastStep,
  busy,
  error,
  onSignIn,
  footer,
  art,
  inzu = null,
}: {
  step: number;
  total: number;
  title: string;
  /** Second line of the title, set in pink — the part of the question that matters. */
  accent?: string;
  subtitle?: string;
  children: ReactNode;
  /** A live card under the inputs showing what brands will see as you type. */
  preview?: ReactNode;
  previewLabel?: string;
  onNext: () => void;
  /**
   * Steps back one question. Omitted on the first step, where the only way
   * back is out of the wizard entirely, and the navigator's own default back
   * button already does exactly that.
   */
  onBack?: () => void;
  nextLabel?: string;
  nextDisabled?: boolean;
  isLastStep?: boolean;
  busy?: boolean;
  error?: string | null;
  /** Offered on the problem card when signing in is the way forward. */
  onSignIn?: () => void;
  footer?: ReactNode;
  /** Mobile v3 layout (docs/design/mobile-v3). Omit for the older layout. */
  art?: { src: number; aspect: number; height?: number };
  /** What Inzu says on this step (lib/inzu.ts). */
  inzu?: InzuCue | null;
}) {
  const t = useTheme();
  const navigation = useNavigation();
  // The empty space under the older layout's form: Inzu's size, and whether he fits.
  const [view, setView] = useState({ port: 0, form: 0 });
  const inzuOn = useInzu((s) => s.on);
  const inzuSize = Math.max(62, Math.min(118, view.port - view.form - 40));

  // Both directions live in the header, driven by explicit custom buttons —
  // not the navigator's default back chevron plus a `beforeRemove`
  // interception (useWizardBack), which is what this used to be. That works
  // on Android, but native-stack's iOS back button is presented and
  // dismissed by UIKit itself; the JS-side `beforeRemove` listener can lose
  // the race against the native pop, so a tap occasionally went straight
  // through to the previous SCREEN (out of the wizard entirely) instead of
  // being caught. A custom headerLeft that calls onBack directly has no race
  // to lose — it's just a button, same mechanism as the Next arrow already
  // used here. useWizardBack stays wired in the parent for the edge-swipe
  // gesture, which a header button can't intercept.
  //
  // `headerBackVisible: false` is not belt-and-braces, it is the half of this
  // that makes it true on iOS. native-stack only passes `hideBackButton` to
  // the native header when this option is explicitly false (see
  // useHeaderConfigProps: `hideBackButton: headerBackVisible === false`);
  // leaving it undefined means UIKit is still free to present its own back
  // button — the one labelled with the PREVIOUS SCREEN's title ("Welcome"),
  // which pops the whole wizard back to the role picker and throws away every
  // answer. Saying it outright removes that button entirely, so the only
  // chevron on the screen is the one that steps back a question.
  useLayoutEffect(() => {
    if (art) {
      // v3 draws its own back button and progress bar.
      navigation.setOptions({ headerShown: false });
      return;
    }
    navigation.setOptions({
      // Kept on the first step, where there is no onBack and leaving the
      // wizard really is what "back" should do.
      headerBackVisible: !onBack,
      headerLeft: onBack
        ? () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              onPress={onBack}
              hitSlop={8}
              style={{ padding: 10 }}
            >
              <ChevronLeft size={24} color={t.color.content} />
            </Pressable>
          )
        : undefined,
      headerRight: () =>
        isLastStep ? null : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next"
            accessibilityState={{ disabled: !!nextDisabled || !!busy }}
            disabled={nextDisabled || busy}
            onPress={onNext}
            hitSlop={8}
            style={{ padding: 10, opacity: nextDisabled || busy ? 0.3 : 1 }}
          >
            <ChevronRight size={24} color={t.color.brand} />
          </Pressable>
        ),
    });
  }, [navigation, art, onBack, onNext, nextDisabled, busy, isLastStep, t.color.brand, t.color.content]);

  // Direction changes only when the step does. Recomputed on every render it flipped
  // back to "forward" on the render after a step change, mid-slide.
  const prevStep = useRef(step);
  const dirRef = useRef<1 | -1>(1);
  if (step !== prevStep.current) {
    dirRef.current = step > prevStep.current ? 1 : -1;
    prevStep.current = step;
  }
  const dir = dirRef.current;

  // Closed by hand. Forgotten once the error clears (every new try clears it),
  // so the same failure a second time is shown again.
  const [closed, setClosed] = useState<string | null>(null);
  if (!error && closed) setClosed(null);
  const problem =
    error && error !== closed ? (
      <SignupProblem message={error} creating={!!isLastStep} onSignIn={onSignIn} onClose={() => setClosed(error)} />
    ) : null;

  if (art) {
    return (
      <V3Screen
        art={art.src}
        artAspect={art.aspect}
        artHeight={art.height}
        title={accent ? `${title}\n${accent}` : title}
        sub={subtitle}
        progress={{ step, total }}
        onBack={onBack}
        notice={problem}
        cta={{ label: nextLabel, onPress: onNext, disabled: nextDisabled, loading: busy }}
        below={footer}
        inzu={inzu}
        stepKey={step}
        dir={dir}
      >
        {children}
      </V3Screen>
    );
  }

  return (
    <KeyboardAvoider>
      <View style={{ flex: 1 }} onTouchStart={touchInzu}>
      <ScreenScroll
        onLayout={(e) => { const h = Math.round(e.nativeEvent.layout.height); setView((p) => (p.port === h ? p : { ...p, port: h })); }}
        contentContainerStyle={{ paddingTop: t.spacing.lg, gap: t.spacing.lg, ...(inzuOn && { paddingBottom: inzuSize + 8 }) }}
      >
        <View onLayout={(e) => { const h = Math.round(e.nativeEvent.layout.height); setView((p) => (p.form === h ? p : { ...p, form: h })); }} style={{ gap: t.spacing.lg }}>
        <WizardProgress step={step} total={total} />

        <View style={{ gap: 8 }}>
          <Txt variant="display" style={{ fontSize: 31, lineHeight: 35 }}>
            {title}
            {accent ? <Txt variant="display" style={{ fontSize: 31, lineHeight: 35, color: t.color.brand }}>{`\n${accent}`}</Txt> : null}
          </Txt>
          {subtitle ? (
            <Txt variant="callout" tone="muted" style={{ fontSize: 15.5, lineHeight: 23 }}>
              {subtitle}
            </Txt>
          ) : null}
        </View>

        {children}

        {preview ? (
          <View style={{ gap: t.spacing.sm, marginTop: t.spacing.xs }}>
            <Txt variant="footnote" tone="muted" style={{ fontWeight: '700' }}>
              {previewLabel}
            </Txt>
            {preview}
          </View>
        ) : null}
        </View>
      </ScreenScroll>
      {view.port ? <InzuStay cue={inzu} size={inzuSize} inset={14} /> : null}
      </View>

      <StickyFooter>
        {problem}
        <Button label={nextLabel} onPress={onNext} disabled={nextDisabled} loading={busy} />
        {footer}
      </StickyFooter>
    </KeyboardAvoider>
  );
}
