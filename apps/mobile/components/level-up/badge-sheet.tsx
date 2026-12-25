/** One badge up close: what it means, when it was earned, or how to get it. */
import { forwardRef } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { format } from 'date-fns';
import { badgeProgress, type BadgeInfo, type BadgeKey, type LevelUp } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { Button, Sheet, Txt, type SheetRef } from '@/components/ui';
import { LevelBar } from './level-bar';
import { Medal } from './medal';
import { TintGround } from './tint-ground';

/** The next step towards each badge, where there is a screen for it. */
const NEXT_STEP: Partial<Record<BadgeKey, { label: string; href: string }>> = {
  verified: { label: 'Verify Instagram', href: '/verification' },
  fast_replier: { label: 'See your requests', href: '/requests' },
  first_collab: { label: 'Find a campaign', href: '/campaigns' },
  everywhere: { label: 'Add an account', href: '/social-accounts' },
  portfolio_pro: { label: 'Add work', href: '/portfolio/add' },
};

export const BadgeSheet = forwardRef<SheetRef, { badge: BadgeInfo | null; levelUp: LevelUp; onClose?: () => void }>(
  function BadgeSheet({ badge, levelUp, onClose }, ref) {
    const t = useTheme();
    const router = useRouter();
    const close = () => (ref as React.RefObject<SheetRef | null>)?.current?.close();
    const held = badge ? levelUp.badges.find((b) => b.key === badge.key) : null;
    const p = badge ? badgeProgress(badge.key, levelUp.progress) : null;
    const step = badge && !held ? NEXT_STEP[badge.key] : undefined;

    return (
      <Sheet ref={ref} onClose={onClose} flush>
        {badge && p ? (
          <View style={{ alignItems: 'center' }}>
            <View style={{ alignSelf: 'stretch', height: 226, marginHorizontal: -t.spacing.xl, borderTopLeftRadius: t.radii.xl, borderTopRightRadius: t.radii.xl, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
              <TintGround tint={held ? badge.tint : [t.color.surfaceMuted, t.color.hairlineStrong]} curve={26} />
              <Medal key={badge.key} badge={badge.key} size={160} locked={!held} alive spins />
            </View>
            <Txt variant="footnote" tone="muted" style={{ marginTop: t.spacing.md, fontWeight: '700' }}>
              {held ? `Earned ${format(new Date(held.earned_at), 'd MMMM yyyy')}` : 'Not earned yet'}
            </Txt>
            <Txt variant="title1" center style={{ marginTop: 2 }}>{badge.name}</Txt>
            <View style={{ width: 48, height: 1, backgroundColor: t.color.hairlineStrong, marginVertical: t.spacing.md }} />
            <Txt variant="body" tone="soft" center>{held ? badge.earned : badge.how}</Txt>
            {!held ? (
              <View style={{ alignSelf: 'stretch', gap: 8, marginTop: t.spacing.lg }}>
                <LevelBar fraction={p.done / p.of} min={0} colors={[t.color.content, t.color.content]} height={8} />
                <Txt variant="footnote" tone="muted" center>{p.label}</Txt>
              </View>
            ) : null}
            <View style={{ alignSelf: 'stretch', marginTop: t.spacing.xl }}>
              <Button
                label={step?.label ?? 'OK'}
                onPress={() => {
                  close();
                  if (step) router.push(step.href as never);
                }}
              />
            </View>
          </View>
        ) : null}
      </Sheet>
    );
  },
);
