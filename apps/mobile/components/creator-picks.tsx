/**
 * "Suggested for you" on a business's Home, the way Instagram shows it: a row of people to
 * swipe, an X on each, one button. First one question: what can you pay one creator? At most
 * six, the same for a week; the server chooses (migration 309).
 */
import { useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
// gesture-handler's ScrollView, so a horizontal drag beats the tab swipe.
import { ScrollView } from 'react-native-gesture-handler';
import { useRouter } from 'expo-router';
import { X } from 'lucide-react-native';
import { PAY_LIMITS, PAY_RANGES, SUGGEST_TEXT, parseStartingPrice, payLabel, samePay, whySuggested, type CreatorSuggestions, type PayRange, type SuggestedCreator } from '@influnet/core';
import { endpoints } from '@/lib/api';
import { track } from '@/lib/analytics';
import { writeFetchCache } from '@/lib/fetch-cache';
import { formatCount } from '@/lib/format';
import { tileShadow, useTheme } from '@/lib/theme';
import { useFetch } from '@/lib/use-fetch';
import { HomeSection } from '@/components/home-section';
import { Avatar, Button, Chip, ChipWrap, Field, PressableScale, Txt } from '@/components/ui';

const KEY = 'creator-suggestions';

/** The steps, or an amount of their own. A step counts at once; typing needs the button. */
function PayQuestion({ now, busy, error, onPick }: { now: PayRange | null; busy: boolean; error: string | null; onPick: (pay: PayRange) => void }) {
  const t = useTheme();
  const [typed, setTyped] = useState(now && !PAY_RANGES.some((r) => samePay(now, r)) && now.max ? String(now.max) : '');
  const amount = parseStartingPrice(typed);
  const ok = !!amount && amount >= PAY_LIMITS.least && amount <= PAY_LIMITS.most;
  return (
    <View style={{ gap: 14 }}>
      <ChipWrap>
        {PAY_RANGES.map((r) => <Chip key={payLabel(r)} label={payLabel(r)} selected={samePay(now, r)} onPress={() => { if (!busy) onPick(r); }} />)}
      </ChipWrap>
      <Field value={typed} onChangeText={(v) => setTyped(v.replace(/[^0-9]/g, ''))} placeholder={SUGGEST_TEXT.own} keyboardType="number-pad" maxLength={8} error={error} />
      {typed ? <Button variant="brand" size="md" label={SUGGEST_TEXT.show} loading={busy} disabled={!ok || busy} onPress={() => ok && onPick({ min: null, max: amount })} /> : null}
    </View>
  );
}

function PickCard({ c, onHide }: { c: SuggestedCreator; onHide: () => void }) {
  const t = useTheme();
  const router = useRouter();
  const open = () => router.push({ pathname: '/creator/[username]', params: { username: c.username, name: c.name } });
  return (
    <View style={[{ width: 172, borderRadius: 24, backgroundColor: t.color.surfaceCard }, tileShadow()]}>
      <PressableScale onPress={open} accessibilityRole="button" accessibilityLabel={`${c.name}, ${whySuggested(c)}, ${SUGGEST_TEXT.from(c.price)}`}>
        <View style={{ alignItems: 'center', gap: 3, paddingTop: 20, paddingHorizontal: 12 }}>
          <Avatar uri={c.avatar_url} name={c.name} seed={c.user_id} size={88} />
          <Txt variant="bodyStrong" numberOfLines={1} style={{ marginTop: 8 }}>{c.name}</Txt>
          <Txt variant="footnote" tone="soft" numberOfLines={1}>{whySuggested(c)}</Txt>
          <Txt variant="footnote" tone="muted" numberOfLines={1}>{formatCount(c.followers)} followers</Txt>
          <Txt variant="callout" numberOfLines={1} style={{ fontWeight: '700', marginTop: 2 }}>{SUGGEST_TEXT.from(c.price)}</Txt>
        </View>
      </PressableScale>
      <View style={{ padding: 12 }}>
        <Button variant="brand" size="md" label={SUGGEST_TEXT.request} onPress={() => { track('suggested_creator_request'); router.push({ pathname: '/requests/new', params: { to: c.user_id, name: c.name } }); }} />
      </View>
      {/* Over the card, not inside its button. */}
      <Pressable onPress={onHide} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Do not suggest ${c.name}`} style={({ pressed }) => ({ position: 'absolute', top: 4, right: 4, width: 36, height: 36, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.5 : 1 })}>
        <X size={17} color={t.color.contentMuted} />
      </Pressable>
    </View>
  );
}

export function CreatorPicks() {
  const t = useTheme();
  const { data, setData } = useFetch(() => endpoints.getSuggestions<CreatorSuggestions>(), { cacheKey: KEY });
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Tapped away: gone at once, whatever the connection. */
  const [hidden, setHidden] = useState<string[]>([]);
  const row = useRef<ScrollView>(null);

  // An older server does not know this yet, and Home is no place for an error about extras.
  if (!data) return null;

  const show = (next: CreatorSuggestions) => { setData(next); writeFetchCache(KEY, next); };

  async function pick(pay: PayRange) {
    setBusy(true);
    setError(null);
    const r = await endpoints.setBudget<CreatorSuggestions>(pay);
    setBusy(false);
    if (!r.ok || !r.data) return setError(r.error ?? 'That did not go through. Please try again.');
    track('brand_budget_set');
    show(r.data);
    setAsking(false);
    row.current?.scrollTo({ x: 0, animated: false });
  }

  async function hide(id: string) {
    setHidden((h) => [...h, id]);
    const r = await endpoints.hideSuggestion<CreatorSuggestions>(id);
    if (!r.ok || !r.data) return setHidden((h) => h.filter((x) => x !== id));
    show(r.data);
  }

  if (!data.budget || asking) {
    return (
      <View style={[{ gap: 14, padding: 18, marginTop: t.spacing.lg, borderRadius: 26, backgroundColor: t.color.surfaceCard }, t.shadows.card]}>
        <View style={{ gap: 3 }}>
          <Txt variant="title2" accessibilityRole="header">{SUGGEST_TEXT.ask}</Txt>
          <Txt variant="footnote" tone="soft">{SUGGEST_TEXT.askNote}</Txt>
        </View>
        <PayQuestion now={data.budget} busy={busy} error={error} onPick={(p) => void pick(p)} />
        {data.budget ? <Button variant="ghost" size="md" label="Cancel" onPress={() => { setAsking(false); setError(null); }} /> : null}
      </View>
    );
  }

  const people = data.creators.filter((c) => !hidden.includes(c.user_id));
  return (
    <View>
      <HomeSection title={SUGGEST_TEXT.title} action={SUGGEST_TEXT.again} onAction={() => setAsking(true)} />
      {people.length ? (
        <ScrollView
          ref={row}
          horizontal
          showsHorizontalScrollIndicator={false}
          // The padding is room for the cards' shadows, which a ScrollView cuts off.
          style={{ marginHorizontal: -t.spacing.screen, marginTop: -6 }}
          contentContainerStyle={{ paddingHorizontal: t.spacing.screen, gap: 12, paddingTop: 6, paddingBottom: 14 }}
        >
          {people.map((c) => <PickCard key={c.user_id} c={c} onHide={() => void hide(c.user_id)} />)}
        </ScrollView>
      ) : (
        <View style={{ gap: 10, alignItems: 'flex-start' }}>
          <View style={{ gap: 2 }}>
            <Txt variant="bodyStrong">{SUGGEST_TEXT.none}</Txt>
            <Txt variant="footnote" tone="muted">{SUGGEST_TEXT.noneNote}</Txt>
          </View>
          <Button variant="secondary" size="md" label={SUGGEST_TEXT.again} onPress={() => setAsking(true)} />
        </View>
      )}
    </View>
  );
}
