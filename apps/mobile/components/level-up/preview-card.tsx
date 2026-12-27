/**
 * One badge, level, star or way to earn stars up close. Earned: when, and what it says about them. Not
 * yet: the grey medal turns over into its real colours, so they see what they
 * are working for, with the rule, how far along they are, and the next step.
 */
import { useEffect, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Href } from 'expo-router';
import { Check, Lock } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import {
  badgeProgress, earnedDay, earnRows, levelCount, levelDay, levelCountUp, levelRange, STAR_TINT,
  type BadgeInfo, type BadgeKey, type EarnRow, type Level, type LevelUp, type StarAction,
} from '@influnet/core';
import { useOpenHref } from '@/lib/open-href';
import { useTheme } from '@/lib/theme';
import { STAR_ICON } from '@/lib/level-up-art';
import { Button, Txt } from '@/components/ui';
import { LevelBar } from './level-bar';
import { Medal, REVEAL_AT } from './medal';
import { MedalPopup } from './medal-popup';
import { Rays } from './rays';
import { TintGround } from './tint-ground';

export type PreviewItem = { badge: BadgeInfo } | { level: Level } | { stars: true } | { earn: EarnRow };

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
  medal: { badge: BadgeKey } | { level: string } | { star: true };
  tint: [string, string];
  held: boolean;
  status: string;
  name: string;
  about: string;
  /** Only while it is not earned. */
  goal?: { how: string; fraction: number; label: string };
  step?: { label: string; href: string };
  /** Stars per result, best first. */
  tiers?: EarnRow['tiers'];
  /** The ways to earn that still have stars left in them. */
  ways?: EarnRow[];
}

/** Where each way to earn is done. Opening the app has no screen. */
const EARN_STEP: Partial<Record<StarAction, { label: string; href: string }>> = {
  reply: { label: 'See your requests', href: '/requests' },
  verify: { label: 'Verify an account', href: '/social-accounts' },
  portfolio: { label: 'Add work', href: '/portfolio/add' },
  rated: { label: 'See your projects', href: '/projects' },
};

function describe(item: PreviewItem, l: LevelUp): Shown {
  if ('stars' in item) {
    const { total, this_month } = l.stars;
    return {
      key: 'stars', medal: { star: true }, tint: STAR_TINT, held: total > 0,
      status: total ? `${this_month} this month` : 'None yet',
      name: total === 1 ? '1 star' : total ? `${total.toLocaleString('en-IN')} stars` : 'Your first star',
      about: 'You get stars for being active and answering brands fast.',
      ways: earnRows(l).filter((r) => !r.done).slice(0, 3),
      step: total ? { label: 'See every star', href: '/level/stars' } : undefined,
    };
  }
  if ('earn' in item) {
    const e = item.earn;
    return {
      key: e.title, medal: { star: true }, tint: STAR_TINT, held: true,
      status: e.points.replace(/\d+/, (n) => `${n} ${n === '1' ? 'star' : 'stars'}`), name: e.title, about: e.about, tiers: e.tiers,
      goal: e.used && {
        how: '', fraction: e.used.done / e.used.of,
        label: e.action === 'open' ? `${e.used.done} of the last ${e.used.of} days` : e.status ?? `${e.used.done} of ${e.used.of}`,
      },
      step: e.done ? undefined : EARN_STEP[e.action],
    };
  }
  if ('badge' in item) {
    const b = item.badge;
    const got = l.badges.find((x) => x.key === b.key);
    const p = badgeProgress(b.key, l.progress);
    return {
      key: b.key, medal: { badge: b.key }, tint: b.tint, name: b.name, held: !!got,
      status: got ? `Earned ${earnedDay(got.earned_at) ?? ''}`.trim() : 'Not earned yet',
      about: got ? b.earned : b.about,
      goal: got ? undefined : { how: b.how, fraction: p.done / p.of, label: p.label },
      step: got ? undefined : NEXT_STEP[b.key],
    };
  }
  const v = item.level;
  const held = l.level != null && v.level <= l.level;
  const day = held ? levelDay(l, v.level) : null;
  return {
    key: v.key, medal: { level: v.key }, tint: v.tint, name: v.name, held,
    status: `Level ${v.level} of 10${day ? `, reached ${day}` : v.level === l.level ? ', you are here' : held ? ', reached' : ''}`,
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
  const openHref = useOpenHref();
  const still = useReducedMotion();
  const s = describe(item, levelUp);
  const star = 'star' in s.medal;
  const wait = !s.held && !still && !star;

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
          <Medal {...s.medal} size={176} alive spins reveals={!s.held && !star} />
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
            {star ? null : s.held ? <Check size={14} strokeWidth={2.8} color={t.color.contentSoft} /> : <Lock size={13} strokeWidth={2.4} color={t.color.contentSoft} />}
            <Txt variant="footnote" tone="soft" style={{ fontWeight: '700' }}>{s.status}</Txt>
          </View>
          <Txt variant="display" center numberOfLines={1} adjustsFontSizeToFit accessibilityRole="header">{s.name}</Txt>
          <Txt variant="body" tone="soft" center style={{ marginTop: 2 }}>{s.about}</Txt>
        </>
      }
    >
      {s.tiers ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {s.tiers.map((x, i) => (
            <View key={x.label} style={{ flex: 1, alignItems: 'center', gap: 2, borderRadius: 18, paddingVertical: 12, paddingHorizontal: 4, backgroundColor: i ? t.color.surface : STAR_TINT[0] }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Txt variant="title2">{x.stars}</Txt>
                <Medal star size={18} />
              </View>
              <Txt variant="caption" tone="soft" center>{x.label}</Txt>
            </View>
          ))}
        </View>
      ) : null}
      {s.ways?.length ? (
        <View>
          <Txt variant="bodyStrong" style={{ marginBottom: 2 }}>How to get more</Txt>
          {s.ways.map((w) => {
            const Icon = STAR_ICON[w.action];
            return (
              <View key={w.title} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 }}>
                <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.surface }}>
                  <Icon size={17} color={t.color.content} />
                </View>
                <Txt variant="body" style={{ flex: 1 }}>{w.title}</Txt>
                <Txt variant="bodyStrong">{w.points}</Txt>
              </View>
            );
          })}
        </View>
      ) : null}
      {s.goal ? (
        <View style={{ gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: t.spacing.md }}>
            <Txt variant="bodyStrong">{s.goal.how ? 'How to get it' : 'So far'}</Txt>
            <Txt variant="footnote" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>{s.goal.label}</Txt>
          </View>
          {s.goal.how ? <Txt variant="body" tone="soft">{s.goal.how}</Txt> : null}
          <View style={{ marginTop: 8 }}>
            <LevelBar fraction={s.goal.fraction} min={0} colors={[s.tint[1], s.tint[1]]} height={10} delay={500} />
          </View>
        </View>
      ) : null}
      <Button
        label={s.step?.label ?? 'OK'}
        onPress={() => {
          onClose();
          if (s.step) openHref(s.step.href as Href);
        }}
      />
    </MedalPopup>
  );
}
