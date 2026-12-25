/**
 * One badge or level up close. Earned: when, and what it says about them. Not
 * yet: the grey medal turns over into its real colours, so they see what they
 * are working for, with the rule, how far along they are, and the next step.
 */
import { useEffect, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { format } from 'date-fns';
import { Check, Lock } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { badgeProgress, levelCount, levelCountUp, levelRange, type BadgeInfo, type BadgeKey, type Level, type LevelUp } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { Button, Txt } from '@/components/ui';
import { LevelBar } from './level-bar';
import { Medal, REVEAL_AT } from './medal';
import { MedalPopup } from './medal-popup';
import { Rays } from './rays';
import { TintGround } from './tint-ground';

export type PreviewItem = { badge: BadgeInfo } | { level: Level };

/** The next step towards each badge, where there is a screen for it. */
const NEXT_STEP: Partial<Record<BadgeKey, { label: string; href: string }>> = {
  verified: { label: 'Verify Instagram', href: '/verification' },
  fast_replier: { label: 'See your requests', href: '/requests' },
  first_collab: { label: 'Find a campaign', href: '/campaigns' },
  everywhere: { label: 'Add an account', href: '/social-accounts' },
  portfolio_pro: { label: 'Add work', href: '/portfolio/add' },
};

interface Shown {
  key: string;
  medal: { badge: BadgeKey } | { level: string };
  tint: [string, string];
  held: boolean;
  status: string;
  name: string;
  about: string;
  /** Only while it is not earned. */
  goal?: { how: string; fraction: number; label: string };
  step?: { label: string; href: string };
}

function describe(item: PreviewItem, l: LevelUp): Shown {
  if ('badge' in item) {
    const b = item.badge;
    const got = l.badges.find((x) => x.key === b.key);
    const p = badgeProgress(b.key, l.progress);
    return {
      key: b.key, medal: { badge: b.key }, tint: b.tint, name: b.name, held: !!got,
      status: got ? `Earned ${format(new Date(got.earned_at), 'd MMMM yyyy')}` : 'Not earned yet',
      about: got ? b.earned : b.about,
      goal: got ? undefined : { how: b.how, fraction: p.done / p.of, label: p.label },
      step: got ? undefined : NEXT_STEP[b.key],
    };
  }
  const v = item.level;
  const held = l.level != null && v.level <= l.level;
  return {
    key: v.key, medal: { level: v.key }, tint: v.tint, name: v.name, held,
    status: `Level ${v.level} of 10${v.level === l.level ? ', you are here' : held ? ', reached' : ''}`,
    about: v.line,
    goal: held ? undefined : {
      how: l.level == null
        ? `${levelRange(v)} followers. Verify an account first, so we can count yours.`
        : `Reach ${levelCount(v.floor)} followers in total across Instagram, YouTube, Facebook and X.`,
      fraction: v.floor ? l.followers / v.floor : 0,
      label: l.level == null ? 'No account verified yet' : `${levelCountUp(v.floor - l.followers)} more to go`,
    },
    step: held ? undefined : { label: l.level == null ? 'Verify an account' : 'Add another account', href: '/social-accounts' },
  };
}

/** Comes in with the medal's colours; there from the start when already earned. */
function WithColour({ wait, children }: { wait: boolean; children: ReactNode }) {
  return (
    <Animated.View pointerEvents="none" entering={wait ? FadeIn.delay(REVEAL_AT).duration(600) : undefined} style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
      {children}
    </Animated.View>
  );
}

export function PreviewCard({ item, levelUp, onClose }: { item: PreviewItem; levelUp: LevelUp; onClose: () => void }) {
  const t = useTheme();
  const router = useRouter();
  const still = useReducedMotion();
  const s = describe(item, levelUp);
  const wait = !s.held && !still;

  useEffect(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (!wait) return;
    const id = setTimeout(() => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium), REVEAL_AT);
    return () => clearTimeout(id);
  }, [wait]);

  return (
    <MedalPopup
      onClose={onClose}
      medal={
        <View style={{ width: 176, height: 176 }}>
          <WithColour wait={wait}><Rays size={330} color={s.tint[1]} /></WithColour>
          <Medal {...s.medal} size={176} alive spins reveals={!s.held} />
        </View>
      }
      ground={
        <>
          {wait ? <TintGround tint={[t.color.surfaceMuted, t.color.hairlineStrong]} curve={22} /> : null}
          <WithColour wait={wait}><TintGround tint={s.tint} curve={22} /></WithColour>
        </>
      }
      head={
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {s.held ? <Check size={14} strokeWidth={2.8} color={t.color.contentSoft} /> : <Lock size={13} strokeWidth={2.4} color={t.color.contentSoft} />}
            <Txt variant="footnote" tone="soft" style={{ fontWeight: '700' }}>{s.status}</Txt>
          </View>
          <Txt variant="display" center numberOfLines={1} adjustsFontSizeToFit accessibilityRole="header">{s.name}</Txt>
          <Txt variant="body" tone="soft" center style={{ marginTop: 2 }}>{s.about}</Txt>
        </>
      }
    >
      {s.goal ? (
        <View style={{ gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: t.spacing.md }}>
            <Txt variant="bodyStrong">How to get it</Txt>
            <Txt variant="footnote" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>{s.goal.label}</Txt>
          </View>
          <Txt variant="body" tone="soft">{s.goal.how}</Txt>
          <View style={{ marginTop: 8 }}>
            <LevelBar fraction={s.goal.fraction} min={0} colors={[s.tint[1], s.tint[1]]} height={10} delay={500} />
          </View>
        </View>
      ) : null}
      <Button
        label={s.step?.label ?? 'OK'}
        onPress={() => {
          onClose();
          if (s.step) router.push(s.step.href as never);
        }}
      />
    </MedalPopup>
  );
}
