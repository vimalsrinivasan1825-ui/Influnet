/** Small pieces the Pro screens share: the floating crown, numbered steps, a state line and a perk row. */
import { useEffect, type ReactNode } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Image } from 'expo-image';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { Check } from 'lucide-react-native';
import type { PlanPerk } from '@influnet/core';
import { CROWN, PERK_ART } from '@/lib/pro-art';
import { useTheme } from '@/lib/theme';
import { Txt } from '@/components/ui';

export const monthsText = (n: number) => (n === 12 ? '1 year' : `${n} month${n === 1 ? '' : 's'}`);
export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN')}`;
export const day = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : null;

/** The crown, drifting slowly. Never bounces. */
export function FloatingCrown({ size }: { size: number }) {
  const still = useReducedMotion();
  const drift = useSharedValue(0);
  useEffect(() => {
    if (still) return;
    const soft = { duration: 2600, easing: Easing.inOut(Easing.sin) };
    drift.value = withRepeat(withSequence(withTiming(1, soft), withTiming(-1, soft)), -1, true);
    return () => cancelAnimation(drift);
  }, [still, drift]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: drift.value * size * 0.02 }, { rotate: `${drift.value * 1.2}deg` }] }));
  return (
    <Animated.View style={style}>
      <Image source={CROWN} contentFit="contain" accessible={false} style={{ width: size, height: size * 0.74 }} />
    </Animated.View>
  );
}

/** What will happen, numbered, before anyone presses the button. */
export function Steps({ steps }: { steps: string[] }) {
  const t = useTheme();
  return (
    <View style={{ gap: 12 }}>
      {steps.map((s, i) => (
        <View key={s} style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.surfaceMuted }}>
            <Txt variant="caption" style={{ fontWeight: '600' }}>{i + 1}</Txt>
          </View>
          <Txt variant="callout" tone="soft" style={{ flex: 1, paddingTop: 1 }}>{s}</Txt>
        </View>
      ))}
    </View>
  );
}

export type StepState = 'done' | 'now' | 'later';

/** Where things stand: done steps ticked, the current one open, the rest quiet. */
export function Progress({ steps }: { steps: { title: string; body?: string; state: StepState; children?: ReactNode }[] }) {
  const t = useTheme();
  return (
    <View>
      {steps.map((s, i) => {
        const last = i === steps.length - 1;
        return (
          <View key={s.title} accessible={!s.children} accessibilityLabel={`${s.title}. ${s.state === 'done' ? 'Done' : s.state === 'now' ? 'Now' : 'Next'}. ${s.body ?? ''}`} style={{ flexDirection: 'row', gap: 12 }}>
            <View style={{ alignItems: 'center', width: 24 }}>
              <View
                style={{
                  width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
                  backgroundColor: s.state === 'done' ? t.color.content : t.color.surfaceCard,
                  borderWidth: s.state === 'done' ? 0 : 2,
                  borderColor: s.state === 'now' ? t.color.brand : t.color.hairlineStrong,
                }}
              >
                {s.state === 'done' ? <Check size={14} strokeWidth={3} color={t.color.white} /> : null}
                {s.state === 'now' ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: t.color.brand }} /> : null}
              </View>
              {last ? null : <View style={{ flex: 1, width: 2, marginVertical: 3, borderRadius: 1, backgroundColor: s.state === 'done' ? t.color.content : t.color.hairlineStrong }} />}
            </View>
            <View style={{ flex: 1, gap: 2, paddingTop: 1, paddingBottom: last ? 0 : 16 }}>
              <Txt variant="callout" tone={s.state === 'later' ? 'muted' : 'default'} style={{ fontWeight: s.state === 'now' ? '600' : '500' }}>{s.title}</Txt>
              {s.body ? <Txt variant="footnote" tone="muted">{s.body}</Txt> : null}
              {s.children}
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** "Checking for your payment…", with a spinner while something is really running. */
export function StateLine({ text, busy }: { text: string; busy?: boolean }) {
  const t = useTheme();
  return (
    <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 16, backgroundColor: t.color.surfaceMuted }}>
      {busy ? <ActivityIndicator size="small" color={t.color.brand} /> : null}
      <Txt variant="footnote" tone="soft" style={{ flex: 1 }}>{text}</Txt>
    </View>
  );
}

export function PerkRow({ perk, first, compare }: { perk: PlanPerk; first?: boolean; /** Say what Free gives under it. */ compare?: boolean }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 11, borderTopWidth: first ? 0 : 1, borderTopColor: t.color.hairline }}>
      <Image source={PERK_ART[perk.key]} contentFit="contain" accessible={false} style={{ width: 42, height: 42 }} />
      <View style={{ flex: 1, gap: 1 }}>
        <Txt variant="callout" style={{ fontWeight: '600' }}>{perk.pro}</Txt>
        {compare ? <Txt variant="footnote" tone="muted">{`On Free: ${perk.limit}`}</Txt> : null}
      </View>
    </View>
  );
}
