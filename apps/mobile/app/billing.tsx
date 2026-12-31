/**
 * Plan & billing. One screen, one question at a time:
 *
 *   Free                what Pro is, the ways to get it, what it adds
 *   Asked the team      where the request stands (request-card.tsx)
 *   Pro                 the gold member card and everything that is unlocked
 *
 * Each way to pay, the comparison and the plan details open in a sheet from the
 * bottom. Limits and prices come from the server (`freeLimits`, `price`), never
 * from here. Draws no plan at all where `subscriptionsEnabled` is false.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { useFocusEffect } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { formatPrice, planMeters, planPerks, type Entitlements, type PlanPerk } from '@influnet/core';
import { PRO_ART, GOLD_TINT } from '@/lib/pro-art';
import { isSwitchingOn } from '@/lib/plan-answer';
import { loadProRequest, useProRequest } from '@/lib/pro-request';
import { useTheme } from '@/lib/theme';
import { useEntitlements, waitForPro } from '@/lib/use-entitlements';
import { usePlayBilling } from '@/lib/use-play-billing';
import { HIDE_PRO_PURCHASE } from '@/lib/use-upgrade';
import { useSession } from '@/lib/session';
import { TintGround } from '@/components/level-up/tint-ground';
import { MemberCard, planDates } from '@/components/pro/member-card';
import { OfferPrice } from '@/components/pro/offer-price';
import { day, FloatingCrown, PerkRow, StateLine } from '@/components/pro/parts';
import { RequestCard } from '@/components/pro/request-card';
import { offerShown, WaysSheet, waysToPay, type WaysRef } from '@/components/pro/ways';
import { Button, Card, EmptyState, ErrorState, ProgressBar, ScreenScroll, SectionLabel, Sheet, SkeletonCard, Txt, type SheetRef } from '@/components/ui';

function LinkRow({ art, title, hint, first, onPress }: { art?: number; title: string; hint?: string; first?: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[title, hint].filter(Boolean).join('. ')}
      style={({ pressed }) => ({ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, borderTopWidth: first ? 0 : 1, borderTopColor: t.color.hairline, opacity: pressed ? 0.5 : 1 })}
    >
      {art ? <Image source={art} contentFit="contain" accessible={false} style={{ width: 46, height: 46 }} /> : null}
      <View style={{ flex: 1, gap: 1 }}>
        <Txt variant="callout" style={{ fontWeight: '600' }}>{title}</Txt>
        {hint ? <Txt variant="footnote" tone="muted">{hint}</Txt> : null}
      </View>
      <ChevronRight size={19} color={t.color.contentMuted} />
    </Pressable>
  );
}

/** What has been used, then Free beside Pro. */
function Comparison({ ent, perks }: { ent: Entitlements; perks: PlanPerk[] }) {
  const t = useTheme();
  const meters = planMeters(ent);
  return (
    <>
      {meters.length ? (
        <View style={{ gap: 14, marginBottom: 8 }}>
          <SectionLabel>What you have used</SectionLabel>
          {meters.map((m) => (
            <View key={m.label} style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
                <Txt variant="footnote" tone="soft" style={{ flexShrink: 1 }}>{m.label}</Txt>
                <Txt variant="footnote" style={{ fontWeight: '600', color: m.used >= m.limit ? t.color.brand : t.color.content }}>{`${m.used} of ${m.limit}`}</Txt>
              </View>
              <ProgressBar color={t.color.brand} progress={m.limit > 0 ? m.used / m.limit : 1} />
            </View>
          ))}
        </View>
      ) : null}
      <View>
        <View style={{ flexDirection: 'row', paddingBottom: 8 }}>
          <Txt variant="footnote" tone="muted" style={{ flex: 1.5 }}>Each plan gives you</Txt>
          <Txt variant="footnote" tone="muted" center style={{ flex: 1 }}>Free</Txt>
          <Txt variant="footnote" center style={{ flex: 1, fontWeight: '600' }}>Pro</Txt>
        </View>
        {perks.map((p) => (
          <View key={p.key} accessible accessibilityLabel={`${p.name}. Free: ${p.limit}. Pro: ${p.pro}`} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderTopWidth: 1, borderTopColor: t.color.hairline }}>
            <Txt variant="footnote" style={{ flex: 1.5 }}>{p.name}</Txt>
            <Txt variant="footnote" tone="soft" center style={{ flex: 1 }}>{p.limit}</Txt>
            {/* The portfolio is the one limit Pro raises instead of removing. */}
            <Txt variant="footnote" center style={{ flex: 1, fontWeight: '600' }}>{p.key === 'portfolio' ? 'More' : p.key === 'viewers' || p.key === 'contacts' ? 'All' : 'No limit'}</Txt>
          </View>
        ))}
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderTopWidth: 1, borderTopColor: t.color.hairline }}>
          <Txt variant="footnote" style={{ flex: 1.5 }}>Verified badge</Txt>
          <Txt variant="footnote" tone="soft" center style={{ flex: 1 }}>Standard</Txt>
          <Txt variant="footnote" center style={{ flex: 1, fontWeight: '600' }}>Gold</Txt>
        </View>
      </View>
      <Txt variant="caption" tone="muted" center>Requests from brands, chat, projects and payments are free on both.</Txt>
    </>
  );
}

function PlanDetails({ ent }: { ent: Entitlements }) {
  const t = useTheme();
  const { start, end, inGrace, renews } = planDates(ent);
  const rows: [string, string | null][] = [
    ['Started', start ? day(new Date(start).toISOString()) : null],
    [renews ? 'Renews on' : 'Ends on', end ? day(new Date(end).toISOString()) : null],
    ['Pay by', inGrace ? day(ent.graceUntil) : null],
    ['Paid through', ent.provider === 'google_play' ? 'Google Play' : ent.provider === 'razorpay' ? 'Razorpay' : ent.provider === 'manual' ? 'The Influnet team' : null],
  ];
  return (
    <View>
      {rows.filter(([, v]) => v).map(([label, value], i) => (
        <View key={label} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingVertical: 14, borderTopWidth: i ? 1 : 0, borderTopColor: t.color.hairline }}>
          <Txt variant="callout" tone="soft">{label}</Txt>
          <Txt variant="callout" style={{ fontWeight: '600', flexShrink: 1, textAlign: 'right' }}>{value}</Txt>
        </View>
      ))}
      <Txt variant="footnote" tone="muted" style={{ marginTop: 10 }}>
        {renews ? 'Your plan goes on by itself.' : 'This plan does not renew by itself. When it ends you go back to Free and keep everything you made.'}
        {ent.provider === 'google_play' ? ' Manage it in Play Store, under Subscriptions.' : ''}
      </Txt>
    </View>
  );
}

export default function BillingScreen() {
  const t = useTheme();
  const { entitlements: ent, loading, isPro, enabled, refresh } = useEntitlements();
  const request = useProRequest((s) => s.request);
  // Android: Pro through Google Play's own purchase sheet (migration 212).
  const play = usePlayBilling(ent?.playProductId ?? null);
  const ways = useRef<WaysRef>(null);
  const compare = useRef<SheetRef>(null);
  const details = useRef<SheetRef>(null);
  const name = useSession((s) => s.profile?.name)?.trim().split(/\s+/)[0] || undefined;
  const [refreshing, setRefreshing] = useState(false);
  const [restored, setRestored] = useState<string | null>(null);

  const look = useCallback(() => Promise.all([refresh(), loadProRequest()]), [refresh]);
  // On opening, and on coming back to the app: from paying, or from a notification.
  useFocusEffect(useCallback(() => {
    void look();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void look();
    });
    return () => sub.remove();
  }, [look]));

  const switchingOn = isSwitchingOn(request, isPro, Date.now());
  useEffect(() => (switchingOn ? waitForPro() : undefined), [switchingOn]);
  // Pro arrived: the sheet that was waiting for it has nothing left to say.
  useEffect(() => {
    if (isPro) ways.current?.close();
  }, [isPro]);

  // Until both answers are in, neither plan is shown: guessing one and swapping
  // it a moment later is the flicker this screen used to have.
  if ((loading && !ent) || (enabled && !isPro && request === undefined)) {
    return (
      <ScreenScroll contentContainerStyle={{ gap: t.spacing.lg }}>
        <SkeletonCard />
        <SkeletonCard />
      </ScreenScroll>
    );
  }
  if (!ent) return <ScreenScroll><ErrorState message="We could not load your plan. Check your connection." onRetry={() => void look()} /></ScreenScroll>;
  if (!enabled) {
    return (
      <ScreenScroll>
        <EmptyState title="Plans aren't available yet" body="Everything is unlocked on this build." />
      </ScreenScroll>
    );
  }

  const perks = planPerks(ent.freeLimits);
  const offer = offerShown(ent, play.available);
  const open = !!request && (request.status === 'pending' || request.status === 'contacted');

  const onRestore = async () => {
    setRestored(null);
    const out = await play.restore();
    if (out?.status === 'active') await refresh();
    setRestored(!out ? 'No Google Play subscription was found on this phone.' : out.status === 'active' ? 'Your Pro subscription is active again.' : out.status === 'failed' ? out.message : 'Google Play is still confirming your payment.');
  };

  return (
    <>
      <ScreenScroll
        contentContainerStyle={{ gap: t.spacing.lg, paddingBottom: t.spacing.xl }}
        refreshing={refreshing}
        onRefresh={async () => {
          setRefreshing(true);
          await look();
          setRefreshing(false);
        }}
      >
        {isPro ? (
          <>
            <MemberCard ent={ent} />
            <Card style={{ paddingVertical: 6 }}>
              <LinkRow first title="Dates and payment" hint="When it started, when it ends" onPress={() => details.current?.expand()} />
            </Card>
          </>
        ) : request && (open || switchingOn) ? (
          <RequestCard request={request} switchingOn={switchingOn} />
        ) : (
          <>
            <Card padded={false} style={{ overflow: 'hidden' }}>
              <View style={{ alignItems: 'center', paddingTop: 26, paddingBottom: 30, paddingHorizontal: 20 }}>
                <TintGround tint={GOLD_TINT} curve={18} glow={{ x: 0.5, y: 0.38 }} />
                <FloatingCrown size={184} />
                <Txt variant="display" center accessibilityRole="header" style={{ marginTop: 14 }}>Influnet Pro</Txt>
                <Txt variant="callout" tone="soft" center style={{ marginTop: 4 }}>Apply more, reach more brands and wear the gold.</Txt>
                {/* No price and no offer in the store apps: see HIDE_PRO_PURCHASE. */}
                {offer ? <OfferPrice price={ent.price} offer={offer} name={name} /> : HIDE_PRO_PURCHASE ? null : (
                  <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 5, marginTop: 14 }}>
                    <Txt variant="title1">{formatPrice(ent.price.paise, ent.price.currency)}</Txt>
                    <Txt variant="callout" tone="soft">a month</Txt>
                  </View>
                )}
              </View>
            </Card>

            {request?.status === 'declined' ? (
              <StateLine text="Your last request was not taken forward. You can ask again below, or write to us in Support." />
            ) : null}

            <View style={{ gap: t.spacing.xs }}>
              <SectionLabel>Choose how to get Pro</SectionLabel>
              <Card style={{ paddingVertical: 4 }}>
                {waysToPay(ent, play).map((w, i) => (
                  <LinkRow key={w.key} first={i === 0} art={PRO_ART[w.key] as number} title={w.title} hint={w.hint} onPress={() => ways.current?.open(w.key)} />
                ))}
              </Card>
            </View>
          </>
        )}

        <View style={{ gap: t.spacing.xs }}>
          <SectionLabel>{isPro ? 'Everything you have' : 'What Pro adds'}</SectionLabel>
          <Card style={{ paddingVertical: 6 }}>
            {(isPro ? perks : perks.slice(0, 4)).map((p, i) => <PerkRow key={p.key} perk={p} first={i === 0} compare={!isPro} />)}
            {isPro ? null : <LinkRow title="Compare Free and Pro" hint="And see what you have used" onPress={() => compare.current?.expand()} />}
          </Card>
        </View>

        {play.available ? (
          <View style={{ gap: t.spacing.sm }}>
            {restored ? <StateLine text={restored} /> : null}
            <Button label="Restore Google Play purchase" variant="ghost" size="md" onPress={onRestore} disabled={play.busy} />
          </View>
        ) : null}
      </ScreenScroll>

      <WaysSheet ref={ways} ent={ent} play={play} />
      <Sheet ref={compare} title="Free and Pro" maxHeight={0.88}><Comparison ent={ent} perks={perks} /></Sheet>
      <Sheet ref={details} title="Dates and payment"><PlanDetails ent={ent} /></Sheet>
    </>
  );
}
