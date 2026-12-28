/** The Pro member's own card: gold, with the light passing over it, their name and how long it lasts. */
import { View } from 'react-native';
import { Image } from 'expo-image';
import type { Entitlements } from '@influnet/core';
import { CROWN } from '@/lib/pro-art';
import { useSession } from '@/lib/session';
import { Txt } from '@/components/ui';
import { GOLD, GoldGround } from './gold';
import { day } from './parts';

const DAY = 86_400_000;

/** The dates of the plan and whether it goes on by itself. */
export function planDates(ent: Entitlements, now = Date.now()) {
  const end = ent.currentPeriodEnd ? new Date(ent.currentPeriodEnd).getTime() : null;
  // Only a plan the team gave has a start of its own. Any other payment buys a
  // fixed 30 days (PRO_PERIOD_DAYS in lib/payments/subscription.ts).
  const start = ent.manual && ent.startsAt ? new Date(ent.startsAt).getTime() : end ? end - 30 * DAY : null;
  const inGrace = !!ent.graceUntil && new Date(ent.graceUntil).getTime() > now && (!end || end <= now);
  const renews = !ent.manual && ent.provider !== 'manual' && !ent.cancelAtPeriodEnd && ent.autoRenewing !== false;
  const daysLeft = end ? Math.max(0, Math.ceil((end - now) / DAY)) : null;
  const used = start && end && end > start ? Math.min(1, Math.max(0, (now - start) / (end - start))) : null;
  return { start, end, inGrace, renews, daysLeft, used };
}

export function MemberCard({ ent }: { ent: Entitlements }) {
  const name = useSession((s) => s.profile?.name);
  const { inGrace, renews, daysLeft, used } = planDates(ent);
  const until = day(inGrace ? ent.graceUntil : ent.currentPeriodEnd);
  return (
    <View style={{ borderRadius: 28, boxShadow: '0px 16px 34px -14px rgba(217,152,28,0.8)' }}>
      <View style={{ borderRadius: 28, overflow: 'hidden', borderWidth: 1, borderColor: GOLD.edge, padding: 20, minHeight: 190, justifyContent: 'space-between', gap: 20 }}>
        <GoldGround />
        <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Txt variant="callout" style={{ color: GOLD.ink, fontWeight: '600' }}>Influnet Pro</Txt>
            <Txt variant="title1" numberOfLines={2} style={{ color: GOLD.ink }}>{name ?? 'Member'}</Txt>
          </View>
          <Image source={CROWN} contentFit="contain" accessible={false} style={{ width: 104, height: 77, marginTop: -4, marginRight: -4 }} />
        </View>
        <View style={{ gap: 8 }}>
          {used === null ? null : (
            <View style={{ height: 6, borderRadius: 3, backgroundColor: 'rgba(58,37,0,0.18)', overflow: 'hidden' }}>
              <View style={{ width: `${Math.max(3, (1 - used) * 100)}%`, height: '100%', borderRadius: 3, backgroundColor: GOLD.ink }} />
            </View>
          )}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
            <Txt variant="footnote" style={{ color: GOLD.ink, fontWeight: '600', flexShrink: 1 }}>
              {until ? (inGrace ? `Payment due by ${until}` : renews ? `Renews on ${until}` : `On until ${until}`) : 'Pro is on'}
            </Txt>
            {daysLeft !== null && !inGrace ? (
              <Txt variant="footnote" style={{ color: GOLD.ink, fontWeight: '500' }}>{daysLeft === 0 ? 'Last day' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`}</Txt>
            ) : null}
          </View>
        </View>
      </View>
    </View>
  );
}
