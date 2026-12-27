/**
 * Post a campaign, or with `?id=` change one. What a creator needs to decide
 * comes first; the rest is behind "More details". The rules (a full sentence
 * about the work, one platform) are the server's, said here before it says no.
 */
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import {
  CAMPAIGN_PLATFORMS, CAMPAIGN_PLATFORM_NAME, CAMPAIGN_TOPICS, EMPTY_CAMPAIGN, campaignBody, campaignFormOf, campaignFormProblem, campaignState,
  type CampaignForm, type CampaignRow, type CampaignState,
} from '@influnet/core';
import { endpoints } from '@/lib/api';
import { tileShadow, useTheme } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { ART, topicArt } from '@/lib/topic-art';
import { CityField } from '@/components/city-field';
import { DateField } from '@/components/date-field';
import { PlatformMark } from '@/components/platform-mark';
import { Button, EmptyState, ErrorState, Field, PressableScale, ScreenScroll, SkeletonCard, Txt } from '@/components/ui';

const cap = (v: string) => v.charAt(0).toUpperCase() + v.slice(1);
const digits = (v: string) => v.replace(/[^0-9]/g, '');

export default function CampaignFormScreen() {
  const t = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const approval = useSession((s) => s.profile?.approval_status);
  const [form, setForm] = useState<CampaignForm>(EMPTY_CAMPAIGN);
  const [state, setState] = useState<CampaignState>('draft');
  const [loaded, setLoaded] = useState(!id);
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [more, setMore] = useState(!!id);
  const [busy, setBusy] = useState<'publish' | 'save' | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The draft made by a publish that then failed: a second tap must not make another. */
  const [made, setMade] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    setFailed(null);
    void endpoints.getCampaign<{ campaign: CampaignRow }>(id).then((res) => {
      const c = res.data?.campaign;
      if (!c) return setFailed(res.error ?? 'Could not load this campaign.');
      setForm(campaignFormOf(c));
      setState(campaignState(c));
      setLoaded(true);
    });
  }, [id, attempt]);

  const set = <K extends keyof CampaignForm>(key: K, value: CampaignForm[K]) => { setForm((f) => ({ ...f, [key]: value })); setError(null); };
  const toggle = (key: 'platforms' | 'categories', v: string) => set(key, form[key].includes(v) ? form[key].filter((x) => x !== v) : [...form[key], v]);
  const draft = state === 'draft';

  async function send(publish: boolean) {
    if (busy) return;
    // One that creators can already see must stay complete.
    const problem = campaignFormProblem(form, publish || !draft);
    if (problem) return setError(problem);
    setBusy(publish ? 'publish' : 'save');
    setError(null);
    const target = id ?? made;
    const res = target
      ? await endpoints.updateCampaign<{ campaign: { id: string } }>(target, { ...campaignBody(form, true), ...(publish ? { status: 'live' } : {}) })
      : await endpoints.createCampaign<{ campaign: { id: string } }>(campaignBody(form, false));
    const saved = target ?? res.data?.campaign?.id;
    if (!res.ok || !saved) { setBusy(null); return setError(res.error ?? 'Could not save this.'); }
    if (publish && !target) {
      setMade(saved);
      const live = await endpoints.updateCampaign(saved, { status: 'live' });
      if (!live.ok) { setBusy(null); return setError(`Saved as a draft, but not published. ${live.error ?? 'Please try again.'}`); }
    }
    setBusy(null);
    if (id && router.canGoBack()) router.back();
    else router.replace({ pathname: '/campaigns/[id]', params: { id: saved } });
  }

  const title = <Stack.Screen options={{ title: id ? 'Edit campaign' : 'New campaign' }} />;
  if (!id && approval && approval !== 'approved') {
    return (
      <ScreenScroll>
        {title}
        <EmptyState
          art={ART.badge}
          title={approval === 'rejected' ? 'Your business was not approved' : 'Almost there'}
          body={approval === 'rejected' ? 'You cannot post a campaign. Write to support if this looks wrong.' : 'We are still checking your business, usually 1 to 2 working days. You can post a campaign after that.'}
          actionLabel="Write to support"
          onAction={() => router.push('/support')}
        />
      </ScreenScroll>
    );
  }
  if (failed) return <ScreenScroll>{title}<ErrorState message={failed} onRetry={() => setAttempt((n) => n + 1)} /></ScreenScroll>;
  if (!loaded) return <ScreenScroll>{title}<SkeletonCard /><SkeletonCard /></ScreenScroll>;

  const label = (words: string, note?: string) => (
    <View style={{ gap: 1 }}>
      <Txt variant="title3">{words}</Txt>
      {note ? <Txt variant="footnote" tone="muted">{note}</Txt> : null}
    </View>
  );

  return (
    <ScreenScroll contentContainerStyle={{ gap: t.spacing['2xl'] }}>
      {title}
      <View style={{ gap: 10 }}>
        {label('What is it called?')}
        <Field accessibilityLabel="Campaign name" value={form.title} onChangeText={(v) => set('title', v)} placeholder="Pongal saree reels" maxLength={200} autoCapitalize="sentences" />
      </View>

      <View style={{ gap: 10 }}>
        {label('What should they make?', 'One full sentence at least.')}
        <Field accessibilityLabel="What should they make?" value={form.deliverables} onChangeText={(v) => set('deliverables', v)} placeholder="1 reel of 30 seconds and 2 stories, wearing the saree we send you" multiline maxLength={4000} />
      </View>

      <View style={{ gap: 10 }}>
        {label('Where will it be posted?')}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {CAMPAIGN_PLATFORMS.map((p) => {
            const on = form.platforms.includes(p);
            return (
              <Pressable
                key={p}
                onPress={() => toggle('platforms', p)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={CAMPAIGN_PLATFORM_NAME[p]}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 50, paddingLeft: 12, paddingRight: 17, borderRadius: 25, borderWidth: 2, borderColor: on ? t.color.brand : t.color.hairline, backgroundColor: on ? t.color.brandSoft : t.color.surfaceCard }}
              >
                <PlatformMark platform={p} size={24} />
                <Txt variant="callout" style={{ fontWeight: '700' }}>{CAMPAIGN_PLATFORM_NAME[p]}</Txt>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={{ gap: 10 }}>
        {label('What is it about?', 'Creators in these topics find it first.')}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 14 }}>
          {CAMPAIGN_TOPICS.map((c) => {
            const on = form.categories.includes(c);
            return (
              <PressableScale key={c} onPress={() => toggle('categories', c)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={cap(c)} style={{ width: '23%' }}>
                <View style={[{ aspectRatio: 1, borderRadius: 22, backgroundColor: t.color.surfaceCard, borderWidth: 2.5, borderColor: on ? t.color.brand : t.color.surfaceCard, alignItems: 'center', justifyContent: 'center' }, tileShadow()]}>
                  <Image source={topicArt(c)} contentFit="contain" accessible={false} style={{ width: '60%', height: '60%' }} />
                </View>
                <Txt variant="caption" center numberOfLines={1} style={{ marginTop: 7, fontWeight: on ? '800' : '600', color: on ? t.color.brand : t.color.contentSoft }}>{cap(c)}</Txt>
              </PressableScale>
            );
          })}
        </View>
      </View>

      <View style={{ gap: 10 }}>
        {label('What do you pay?', 'For one creator. Campaigns with a price get more answers.')}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Field label="From" value={form.budgetMin} onChangeText={(v) => set('budgetMin', digits(v))} placeholder="5000" keyboardType="number-pad" left={<Txt variant="callout" tone="muted">₹</Txt>} containerStyle={{ flex: 1 }} />
          <Field label="Up to" value={form.budgetMax} onChangeText={(v) => set('budgetMax', digits(v))} placeholder="25000" keyboardType="number-pad" left={<Txt variant="callout" tone="muted">₹</Txt>} containerStyle={{ flex: 1 }} />
        </View>
      </View>

      <View style={{ gap: t.spacing.lg }}>
        <Pressable
          onPress={() => setMore((m) => !m)}
          accessibilityRole="button"
          accessibilityState={{ expanded: more }}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, borderTopWidth: 1, borderTopColor: t.color.hairline, opacity: pressed ? 0.6 : 1 })}
        >
          <View style={{ flex: 1 }}>{label('More details', 'All optional: your story, dates, city, followers')}</View>
          {more ? <ChevronUp size={20} color={t.color.contentMuted} /> : <ChevronDown size={20} color={t.color.contentMuted} />}
        </Pressable>
        {more ? (
          <>
            <Field label="About the campaign" value={form.description} onChangeText={(v) => set('description', v)} placeholder="Your product, who it is for, the feeling you want" multiline maxLength={4000} />
            <DateField label="Last day to apply" value={form.lastDay} onChange={(v) => set('lastDay', v)} />
            <DateField label="Work needed by" value={form.deliveryBy} onChange={(v) => set('deliveryBy', v)} />
            <CityField label="City" value={form.location} onChangeText={(v) => set('location', v)} placeholder="Anywhere" maxLength={200} />
            <Field label="Followers, at least" value={form.followerMin} onChangeText={(v) => set('followerMin', digits(v))} placeholder="Any" keyboardType="number-pad" />
          </>
        ) : null}
      </View>

      <View style={{ gap: 10 }}>
        {error ? <Txt variant="callout" tone="danger" accessibilityLiveRegion="polite">{error}</Txt> : null}
        {draft ? (
          <>
            <Button label="Publish" variant="brand" loading={busy === 'publish'} disabled={!!busy} onPress={() => void send(true)} />
            <Button label="Keep as a draft" variant="secondary" loading={busy === 'save'} disabled={!!busy} onPress={() => void send(false)} />
          </>
        ) : <Button label="Save changes" variant="brand" loading={busy === 'save'} disabled={!!busy} onPress={() => void send(false)} />}
        {draft ? <Txt variant="footnote" tone="muted" center>{form.lastDay ? 'Creators see it as soon as you publish.' : 'Creators see it as soon as you publish. It stays open for about a month.'}</Txt> : null}
      </View>
    </ScreenScroll>
  );
}
