/**
 * One campaign. A creator reads the brief and applies, or sees where their
 * application stands. The brand that owns it sees who applied first, then the
 * brief, with Edit and Close behind the three dots.
 *
 * What the coloured card says comes from campaign-moment.ts in packages/core.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import * as Haptics from 'expo-haptics';
import { Alert, Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowRight, BadgeCheck, ChevronRight, EllipsisVertical, Heart } from 'lucide-react-native';
import {
  CAMPAIGN_PLATFORM_NAME, applicationMoment, brandCampaignMoment, campaignDaysLeft, campaignGaps, campaignProject, campaignState, endOfDay,
  type CampaignAct, type CampaignAnswer, type CampaignRow, type WorkProject,
} from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { maybeAskForPush } from '@/lib/push-prompt';
import { useSession } from '@/lib/session';
import { endpoints } from '@/lib/api';
import { useInstagramLocked } from '@/lib/app-cards';
import { useFetch } from '@/lib/use-fetch';
import { hasFetchCache, peekFetchCache } from '@/lib/fetch-cache';
import { APPLIED_KEY } from '@/lib/use-campaign-work';
import { formatCurrency } from '@/lib/format';
import { ART, campaignArt } from '@/lib/topic-art';
import { budgetLabel } from '@/components/campaign-tile';
import { ApplicantCard, type ApplicantAct, type Application } from '@/components/applicant-card';
import { DateField } from '@/components/date-field';
import { DetailScreen, FactTiles, RoundButton } from '@/components/detail-screen';
import { LinkRow, NowCard } from '@/components/project-now';
import { ReportLink, ReportSheet } from '@/components/report-sheet';
import { Avatar, Button, ChipWrap, EmptyState, ErrorState, Field, Sheet, SkeletonCard, StickyFooter, Txt, type SheetRef } from '@/components/ui';

interface Campaign extends CampaignRow {
  /** Who is behind it. Absent on an older server. */
  brand?: {
    name: string;
    username: string | null;
    logoUrl: string | null;
    industry: string | null;
    city: string | null;
    about: string | null;
    verified: boolean;
  } | null;
}

const cap = (v: string) => v.charAt(0).toUpperCase() + v.slice(1);
const inAMonth = () => {
  const d = new Date(Date.now() + 30 * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** Waiting for an answer first, then the shortlist, then those already told yes. */
const ORDER: Record<string, number> = { applied: 0, shortlisted: 1, accepted: 2 };

export default function CampaignDetailScreen() {
  const t = useTheme();
  const router = useRouter();
  const locked = useInstagramLocked();
  const { id, apply } = useLocalSearchParams<{ id: string; apply?: string }>();
  const me = useSession((s) => s.session?.user.id);
  const role = useSession((s) => s.profile?.role ?? null);

  const reportSheet = useRef<SheetRef>(null);
  const applySheet = useRef<SheetRef>(null);
  const menu = useRef<SheetRef>(null);
  const reopenSheet = useRef<SheetRef>(null);
  const [pitch, setPitch] = useState('');
  const [rate, setRate] = useState('');
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const saving = useRef(false);
  const [busy, setBusy] = useState<CampaignAct | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [answering, setAnswering] = useState<{ id: string; act: ApplicantAct } | null>(null);
  const [until, setUntil] = useState(inAMonth);
  const [showOld, setShowOld] = useState(false);

  const load = useCallback(async () => {
    const [campRes, appsRes, savedRes] = await Promise.all([
      endpoints.getCampaign<{ campaign: Campaign }>(id),
      endpoints.listCampaignApplications<{ applications: Application[] }>(id),
      endpoints.listSavedItems<{ items: { id: string; kind: string; target_id: string }[] }>(),
    ]);
    if (!campRes.ok || !campRes.data) {
      return { ok: false as const, status: campRes.status, data: null, error: campRes.status === 404 ? 'This campaign is closed or was taken down.' : campRes.error ?? 'Could not load this campaign.' };
    }
    return {
      ok: true as const, status: 200, error: null,
      data: {
        campaign: campRes.data.campaign,
        applications: appsRes.ok ? appsRes.data?.applications ?? [] : [],
        /** An empty list because nobody applied is not the same as one that failed. */
        appsError: appsRes.ok ? null : appsRes.error ?? 'Could not load who applied.',
        savedItemId: savedRes.data?.items.find((it) => it.kind === 'campaign' && it.target_id === id)?.id ?? null,
      },
    };
  }, [id]);
  const { data, error: loadError, loading, refreshing, refresh, revalidate, setData } = useFetch(load);
  const { data: work } = useFetch(() => endpoints.listProjects<{ projects: WorkProject[] }>(), { cacheKey: 'projects' });

  const campaign = data?.campaign;
  const applications = data?.applications ?? [];
  const isOwner = !!me && campaign?.business_user?.id === me;
  const myApplication = isOwner ? undefined : applications.find((a) => a.creator?.id === me);

  async function patch(act: CampaignAct, body: Record<string, unknown>) {
    setBusy(act);
    setError(null);
    const res = await endpoints.updateCampaign(id, body);
    setBusy(null);
    if (!res.ok) setError(res.error ?? 'Could not save this. Please try again.');
    revalidate();
    return res.ok;
  }

  async function openChat(userId: string, name: string): Promise<void> {
    const res = await endpoints.createConversation<{ conversation: { id: string } }>({ other_user_id: userId });
    const chat = res.data?.conversation?.id;
    if (res.ok && chat) router.push({ pathname: '/conversations/[id]', params: { id: chat, name } });
    else Alert.alert('Could not open the chat', res.error ?? 'Please try again.');
  }

  // "Apply" on the brand's page lands here with the form already open.
  const openApply = apply === '1' && role === 'influencer' && !!campaign && campaignState(campaign) === 'live' && !isOwner && !myApplication && !data?.appsError;
  useEffect(() => {
    if (!openApply) return;
    const timer = setTimeout(() => applySheet.current?.expand(), 350);
    return () => clearTimeout(timer);
  }, [openApply]);

  if (loading) return <DetailScreen><SkeletonCard /><SkeletonCard /></DetailScreen>;
  if (loadError || !campaign) {
    return (
      <DetailScreen>
        <ErrorState message={loadError ?? 'Campaign not found'} onRetry={refresh} />
        <Button label="See other campaigns" variant="secondary" onPress={() => router.navigate('/campaigns')} />
      </DetailScreen>
    );
  }

  const state = campaignState(campaign);
  const days = campaignDaysLeft(campaign.expires_at);
  const brandName = campaign.brand?.name || campaign.business_user?.name || 'Brand';
  const brandPage = campaign.brand?.username ?? null;
  const waiting = applications.filter((a) => a.status === 'applied').length;
  // The project this campaign became, for the creator or for one of the brand's applicants.
  const projectOf = (creatorId: string | null | undefined, answer?: CampaignAnswer | null, only = false) =>
    campaignProject({ title: campaign.title, brandId: campaign.business_user?.id }, creatorId, answer, work?.projects ?? [], only);
  const others = (peekFetchCache<{ campaigns: CampaignRow[] }>(APPLIED_KEY)?.campaigns ?? [])
    .filter((c) => c.id !== campaign.id && c.business_user?.id === campaign.business_user?.id && c.my_application?.status === 'accepted');
  const project = isOwner || role !== 'influencer' ? null : projectOf(me, myApplication, hasFetchCache(APPLIED_KEY) && others.length === 0);
  const canApply = role === 'influencer' && !isOwner && !myApplication && !project && state === 'live' && !data?.appsError;
  const moment = isOwner ? brandCampaignMoment(campaign, waiting) : myApplication || project ? applicationMoment(myApplication?.status ?? 'accepted', brandName, project) : null;
  // Who applied is right below, so the card needs no button to it.
  const card = moment?.primary?.act === 'applicants' ? { ...moment, primary: undefined } : moment;

  const tiles = [
    { label: 'Pays', value: budgetLabel(campaign.budget_min, campaign.budget_max) ?? 'Ask', wide: true },
    { label: 'Apply by', value: state !== 'live' && state !== 'draft' ? 'Closed' : days === 1 ? 'Today' : campaign.expires_at ? new Date(campaign.expires_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : 'Any day' },
    ...(campaign.platforms?.length
      ? [{ label: 'On', value: campaign.platforms.length > 1 ? `${campaign.platforms.length} apps` : CAMPAIGN_PLATFORM_NAME[campaign.platforms[0]] ?? cap(campaign.platforms[0]) }]
      : []),
  ];
  const wants = [
    ...campaign.categories.map(cap),
    ...(campaign.follower_min ? [`${campaign.follower_min.toLocaleString('en-IN')}+ followers`] : []),
    ...(campaign.location ? [campaign.location] : []),
    ...(campaign.platforms.length > 1 ? campaign.platforms.map((p) => CAMPAIGN_PLATFORM_NAME[p] ?? cap(p)) : []),
  ];

  const edit = () => router.push({ pathname: '/campaigns/new', params: { id } });
  const reopen = () => { setError(null); reopenSheet.current?.expand(); };

  function act(a: CampaignAct) {
    if (busy) return;
    setError(null);
    switch (a) {
      case 'edit': return edit();
      case 'reopen': return reopen();
      case 'project': return project ? router.push(`/projects/${project.id}` as never) : undefined;
      case 'browse': return router.navigate('/campaigns');
      case 'publish':
        // Not ready, or its last day has passed: go where that is fixed.
        if (campaignGaps(campaign!)) return edit();
        if (campaign!.expires_at && !days) return reopen();
        return void patch('publish', { status: 'live' });
      case 'chat': {
        const owner = campaign!.business_user?.id;
        if (!owner) return;
        setBusy('chat');
        return void openChat(owner, brandName).finally(() => setBusy(null));
      }
    }
  }

  async function toggleSave() {
    if (saving.current) return;
    saving.current = true;
    const was = data?.savedItemId ?? null;
    const put = (savedItemId: string | null) => setData((d) => d && { ...d, savedItemId });
    // The heart answers the finger; the server hears about it behind.
    void Haptics.selectionAsync();
    put(was ? null : 'saving');
    const res = was ? await endpoints.unsaveItem(was) : await endpoints.saveItem('campaign', id);
    saving.current = false;
    if (!res.ok) put(was);
    if (!res.ok) Alert.alert('Could not save this', res.error ?? 'Please try again.');
    revalidate();
  }

  async function submitApplication() {
    if (pitch.trim().length < 10) return;
    setApplying(true);
    setApplyError(null);
    const res = await endpoints.applyToCampaign(id, { pitch: pitch.trim(), proposed_rate: rate ? Number(rate) : undefined });
    setApplying(false);
    if (!res.ok) {
      setApplyError(res.error ?? 'Could not send this. Try again.');
      return;
    }
    applySheet.current?.close();
    setPitch('');
    setRate('');
    revalidate();
    void maybeAskForPush('request_sent');
  }

  async function answer(app: Application, a: ApplicantAct) {
    const name = app.creator?.name ?? 'Creator';
    setAnswering({ id: app.id, act: a });
    if (a === 'message') await openChat(app.creator!.id, name);
    else {
      const res = await endpoints.updateApplicationStatus<{ conversation_id?: string | null }>(id, app.id, { action: a });
      if (!res.ok) Alert.alert('That did not go through', res.error ?? 'Please try again.');
      else if (a === 'accept' && res.data?.conversation_id) router.push({ pathname: '/conversations/[id]', params: { id: res.data.conversation_id, name } });
      revalidate();
    }
    setAnswering(null);
  }

  const onApplicant = (app: Application) => (a: ApplicantAct) => {
    if (a !== 'decline') return void answer(app, a);
    const short = (app.creator?.name ?? 'this creator').split(' ')[0];
    Alert.alert(`Say no to ${short}?`, `We tell ${short}. You can still put them on the shortlist later.`, [
      { text: 'Go back', style: 'cancel' },
      { text: 'Say no', style: 'destructive', onPress: () => void answer(app, a) },
    ]);
  };

  const withdraw = () => Alert.alert('Take your application back?', `${brandName} will not consider it any more. You cannot apply to this campaign again.`, [
    { text: 'Keep it', style: 'cancel' },
    {
      text: 'Take it back', style: 'destructive',
      onPress: async () => {
        const res = await endpoints.updateApplicationStatus(id, myApplication!.id, { action: 'withdraw' });
        if (!res.ok) Alert.alert('That did not go through', res.error ?? 'Please try again.');
        revalidate();
      },
    },
  ]);

  const close = () => {
    menu.current?.close();
    Alert.alert('Close this campaign?', waiting > 0
      ? `${waiting} ${waiting === 1 ? 'creator is' : 'creators are'} still waiting for an answer. You cannot say yes while it is closed. You can open it again.`
      : 'Creators will not see it any more. You can open it again.', [
      { text: 'Keep it open', style: 'cancel' },
      { text: 'Close it', style: 'destructive', onPress: () => void patch('edit', { status: 'closed' }) },
    ]);
  };

  const sorted = [...applications].sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9));
  const current = sorted.filter((a) => a.status in ORDER);
  const old = sorted.filter((a) => !(a.status in ORDER));
  const applicant = (a: Application) => (
    <ApplicantCard key={a.id} app={a} campaignTitle={campaign.title} open={campaign.status === 'live'} busy={answering?.id === a.id ? answering.act : null} onAct={onApplicant(a)} project={projectOf(a.creator?.id, a)} />
  );

  return (
    <View style={{ flex: 1 }}>
    <DetailScreen
      art={campaignArt(campaign.categories, campaign.id)}
      title={campaign.title}
      refreshing={refreshing}
      onRefresh={refresh}
      actions={isOwner ? (
        state === 'removed' ? undefined : (
          <RoundButton label="More options" onPress={() => menu.current?.expand()}>
            <EllipsisVertical size={20} color={t.color.content} />
          </RoundButton>
        )
      ) : role === 'influencer' ? (
        <RoundButton label={data?.savedItemId ? 'Remove from saved' : 'Save campaign'} onPress={toggleSave}>
          <Heart size={20} color={data?.savedItemId ? t.color.brand : t.color.content} fill={data?.savedItemId ? t.color.brand : 'transparent'} />
        </RoundButton>
      ) : undefined}
      footer={canApply ? (
        <StickyFooter>
          {locked ? <Button label="Verify Instagram to apply" variant="brand" onPress={() => router.push('/verification')} /> :
          <Button label="Apply" variant="brand" icon={<ArrowRight size={18} color={t.color.white} />} iconPosition="right" onPress={() => applySheet.current?.expand()} />}
        </StickyFooter>
      ) : undefined}
    >
        <View style={{ gap: t.spacing.md }}>
          <Txt variant="title1">{campaign.title}</Txt>
          {card ? (
            <NowCard<CampaignAct>
              moment={card}
              label={card.turn === 'you' ? 'Your turn' : isOwner ? 'Your campaign' : project ? 'Your project' : 'Your application'}
              busy={busy} error={error} onAct={act}
            />
          ) : state === 'live' ? null : (
            <View style={{ borderRadius: 22, padding: 16, backgroundColor: t.color.surface }}>
              <Txt variant="bodyStrong">This campaign is closed</Txt>
            </View>
          )}
          <FactTiles tiles={tiles} />
          {isOwner ? null : (
          <Pressable
            accessibilityRole={brandPage ? 'button' : undefined}
            accessibilityLabel={brandPage ? `See who ${brandName} is` : undefined}
            disabled={!brandPage}
            onPress={() => brandPage && router.push({ pathname: '/business/[username]', params: { username: brandPage, campaign: campaign.id } })}
            style={({ pressed }) => [
              { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 26, backgroundColor: t.color.surfaceCard, padding: 16, opacity: pressed ? 0.8 : 1 },
              t.shadows.card,
            ]}
          >
            <Avatar uri={campaign.brand?.logoUrl} name={brandName} seed={campaign.business_user?.id} size={54} />
            <View style={{ flex: 1, gap: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <Txt variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>{brandName}</Txt>
                {campaign.brand?.verified ? <BadgeCheck size={16} color={t.color.ok} accessibilityLabel="Verified brand" /> : null}
              </View>
              {campaign.brand?.industry || campaign.brand?.city ? (
                <Txt variant="footnote" tone="muted" numberOfLines={1}>
                  {[campaign.brand.industry, campaign.brand.city].filter(Boolean).join(' · ')}
                </Txt>
              ) : null}
              {campaign.brand?.about ? <Txt variant="footnote" tone="soft" numberOfLines={2}>{campaign.brand.about}</Txt> : null}
              {brandPage && !isOwner ? <Txt variant="footnote" style={{ color: t.color.brand, fontWeight: '600' }}>See who they are</Txt> : null}
            </View>
            {brandPage ? <ChevronRight size={18} color={t.color.contentMuted} /> : null}
          </Pressable>
          )}
        </View>

        {myApplication ? (
          <View style={{ gap: 6 }}>
            <Txt variant="title3">What you sent</Txt>
            <Txt variant="body" tone="soft">{myApplication.pitch}</Txt>
            {myApplication.proposed_rate ? <Txt variant="callout" style={{ fontWeight: '600' }}>Your price: {formatCurrency(myApplication.proposed_rate)}</Txt> : null}
            {myApplication.status === 'applied' || myApplication.status === 'shortlisted' ? (
              <Button variant="secondary" size="md" label="Take it back" onPress={withdraw} style={{ marginTop: 8 }} />
            ) : null}
          </View>
        ) : null}

        {isOwner && state !== 'draft' ? (
          <View style={{ gap: t.spacing.md }}>
            <Txt variant="title2">Who applied</Txt>
            {data?.appsError ? <ErrorState message={data.appsError} onRetry={refresh} />
              : applications.length === 0 ? <EmptyState art={ART.megaphone} title="Nobody yet" body={state === 'live' ? 'We tell you as soon as a creator applies.' : 'No creator applied to this one.'} />
                : current.map(applicant)}
            {old.length > 0 ? (
              <>
                <Button label={showOld ? 'Hide the others' : `See ${old.length} you said no to or who left`} variant="secondary" size="md" onPress={() => setShowOld((v) => !v)} />
                {showOld ? old.map(applicant) : null}
              </>
            ) : null}
          </View>
        ) : null}

        {campaign.description ? (
          <View style={{ gap: 6 }}>
            <Txt variant="title3">The brief</Txt>
            <Txt variant="body" tone="soft">{campaign.description}</Txt>
          </View>
        ) : null}

        {campaign.deliverables ? (
          <View style={{ gap: 6 }}>
            <Txt variant="title3">{isOwner ? 'What they make' : 'What you make'}</Txt>
            <Txt variant="body" tone="soft">{campaign.deliverables}</Txt>
            {campaign.delivery_by ? (
              <Txt variant="footnote" tone="muted">
                Deliver by {new Date(campaign.delivery_by).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}
              </Txt>
            ) : null}
          </View>
        ) : null}

        {wants.length > 0 ? (
          <View style={{ gap: 10 }}>
            <Txt variant="title3">Who should apply</Txt>
            <ChipWrap>
              {wants.map((w) => (
                <View key={w} style={{ height: 36, paddingHorizontal: 15, borderRadius: 18, backgroundColor: t.color.surface, justifyContent: 'center' }}>
                  <Txt variant="footnote" style={{ fontWeight: '600' }}>{w}</Txt>
                </View>
              ))}
            </ChipWrap>
          </View>
        ) : null}

        {/* Report or block the brand that posted this campaign (App Store 1.2). */}
        {!isOwner && campaign.business_user?.id ? (
          <ReportLink name={brandName} onPress={() => reportSheet.current?.expand()} />
        ) : null}
    </DetailScreen>

    {isOwner ? (
      <>
        <Sheet ref={menu} title={campaign.title}>
          <View>
            <LinkRow title="Edit" onPress={() => { menu.current?.close(); edit(); }} />
            {state === 'live' ? <LinkRow title="Change the last day" onPress={() => { menu.current?.close(); reopen(); }} /> : null}
            <LinkRow title="Post a new one" onPress={() => { menu.current?.close(); router.push('/campaigns/new'); }} />
            {campaign.status === 'live' ? <LinkRow title="Close this campaign" danger onPress={close} /> : null}
          </View>
        </Sheet>
        <Sheet ref={reopenSheet} title="Until when can creators apply?">
          <DateField label="Last day to apply" value={until} onChange={setUntil} />
          {error ? <Txt variant="footnote" tone="danger">{error}</Txt> : null}
          <Button
            label={state === 'live' ? 'Save' : state === 'draft' ? 'Publish' : 'Open it'}
            variant="brand"
            loading={busy === 'reopen'}
            onPress={async () => {
              if (endOfDay(until) < new Date().toISOString()) return setError('That day has passed. Pick a later one.');
              if (await patch('reopen', { status: 'live', expires_at: endOfDay(until) })) reopenSheet.current?.close();
            }}
          />
        </Sheet>
      </>
    ) : null}

    <Sheet ref={applySheet} title={`Apply to ${brandName}`} maxHeight={0.9} footer={(
      <>
        {applyError ? (
          <Txt variant="footnote" tone="danger">
            {applyError}
          </Txt>
        ) : null}
        <Button label="Send" variant="brand" onPress={submitApplication} loading={applying} disabled={pitch.trim().length < 10} />
      </>
    )}>
      <Field
        label="Why you?"
        value={pitch}
        onChangeText={(v) => {
          setPitch(v);
          if (applyError) setApplyError(null);
        }}
        placeholder="Your audience, and work like this you have done"
        hint="A sentence or two is enough."
        multiline
        maxLength={2000}
      />
      <Field
        label="Your price in ₹ (optional)"
        value={rate}
        onChangeText={(v) => setRate(v.replace(/[^0-9]/g, ''))}
        placeholder={campaign.budget_min ? String(campaign.budget_min) : 'Amount'}
        maxLength={9}
        keyboardType="number-pad"
      />
    </Sheet>

    {!isOwner && campaign.business_user?.id ? (
      <ReportSheet
        sheetRef={reportSheet}
        reportedId={campaign.business_user.id}
        reportedName={brandName}
        context={{ kind: 'campaign', campaignId: campaign.id }}
      />
    ) : null}
    </View>
  );
}
