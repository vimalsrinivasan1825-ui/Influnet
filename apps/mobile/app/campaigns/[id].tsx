/**
 * Campaign detail — brief, apply (creator) or manage applicants (owner).
 *
 * Was entirely missing: the campaigns list screen pushed to `/projects/${c.id}`,
 * which is not a route a campaign id resolves on (campaign ids are uuids,
 * project ids are bigints) — so tapping any campaign card was a dead link and
 * a creator could not actually apply from the app. This is the screen that
 * link should have opened.
 *
 * "Accept & message" is C4, the hand-off: it calls the same
 * accept_campaign_application RPC the web page uses, which creates the
 * conversation everything downstream (terms, project, payments) already
 * knows how to run.
 */
import type { PublicLevelUp } from '@influnet/core';
import { CreatorProof } from '@/components/level-up/creator-proof';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowRight, BadgeCheck, Check, ChevronRight, Heart, MessageSquare, Send, X } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { maybeAskForPush } from '@/lib/push-prompt';
import { useSession } from '@/lib/session';
import { endpoints } from '@/lib/api';
import { useFetch } from '@/lib/use-fetch';
import { formatCurrency } from '@/lib/format';
import { ART, campaignArt } from '@/lib/topic-art';
import { budgetLabel, daysLeft } from '@/components/campaign-tile';
import { DetailScreen, FactTiles, RoundButton } from '@/components/detail-screen';
import { ReportLink, ReportSheet } from '@/components/report-sheet';
import {
  Avatar,
  Badge,
  Button,
  Card,
  ChipWrap,
  Chip,
  EmptyState,
  ErrorState,
  Field,
  Sheet,
  SkeletonCard,
  StickyFooter,
  Txt,
} from '@/components/ui';
import type { SheetRef } from '@/components/ui/sheet';

interface Campaign {
  id: string;
  title: string;
  description: string;
  deliverables: string;
  platforms: string[];
  budget_min: number | null;
  budget_max: number | null;
  delivery_by: string | null;
  expires_at?: string | null;
  follower_min: number | null;
  categories: string[];
  location: string | null;
  status: string;
  business_user?: { id: string; name: string | null } | null;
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

interface Application {
  id: string;
  pitch: string;
  proposed_rate: number | null;
  status: string;
  creator?: { id: string; name: string | null } | null;
  /** Level, badges, rating and reply time. Null when Level Up is off. */
  level_up?: PublicLevelUp | null;
  /** Brand only: enough to open the creator's page and write to them. */
  applicant?: { username: string | null; avatarUrl: string | null; niche: string | null; city: string | null; requestStatus: string | null };
}

const PLATFORM_NAME: Record<string, string> = { instagram: 'Instagram', youtube: 'YouTube', facebook: 'Facebook', twitter: 'X' };
const cap = (v: string) => v.charAt(0).toUpperCase() + v.slice(1);

/** Where a creator's own application stands. */
const APPLICATION_STEPS = ['Sent', 'Shortlisted', 'Accepted'] as const;
const STEP_OF: Record<string, number> = { applied: 0, shortlisted: 1, accepted: 2 };

export default function CampaignDetailScreen() {
  const t = useTheme();
  const router = useRouter();
  const { id, apply } = useLocalSearchParams<{ id: string; apply?: string }>();
  const myUserId = useSession((s) => s.session?.user.id);
  const role = useSession((s) => s.profile?.role ?? null);

  const reportSheet = useRef<SheetRef>(null);
  const [pitch, setPitch] = useState('');
  const [rate, setRate] = useState('');
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const applySheet = useRef<SheetRef>(null);
  const [saved, setSaved] = useState(false);
  const [actingOn, setActingOn] = useState<string | null>(null);

  // Owner: draft editing + publish/close. Mirrors web's campaign detail page —
  // before this, a draft created on mobile had nowhere to go on either platform.
  const [showEditForm, setShowEditForm] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editDeliverables, setEditDeliverables] = useState('');
  const [editPlatforms, setEditPlatforms] = useState<string[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [closing, setClosing] = useState(false);
  const [editInitialised, setEditInitialised] = useState(false);

  const load = useCallback(async () => {
    const [campRes, appsRes, savedRes] = await Promise.all([
      endpoints.getCampaign<{ campaign: Campaign }>(id),
      endpoints.listCampaignApplications<{ applications: Application[] }>(id),
      endpoints.listSavedItems<{ items: { id: string; kind: string; target_id: string }[] }>(),
    ]);
    if (!campRes.ok || !campRes.data) {
      return { ok: false as const, status: campRes.status, data: null, error: campRes.error ?? 'Could not load this campaign.' };
    }
    const mySavedRow = savedRes.ok
      ? savedRes.data?.items.find((it) => it.kind === 'campaign' && it.target_id === id)
      : undefined;
    return {
      ok: true as const,
      status: 200,
      error: null,
      data: {
        campaign: campRes.data.campaign,
        applications: appsRes.ok ? appsRes.data?.applications ?? [] : [],
        savedItemId: mySavedRow?.id ?? null,
      },
    };
  }, [id]);

  const { data, error, loading, refreshing, refresh } = useFetch(load);

  const campaign = data?.campaign;
  const applications = data?.applications ?? [];
  const isOwner = campaign?.business_user?.id === myUserId;
  const myApplication = applications.find((a) => a.creator?.id === myUserId);

  useEffect(() => {
    if (campaign && !editInitialised) {
      setEditTitle(campaign.title);
      setEditDescription(campaign.description || '');
      setEditDeliverables(campaign.deliverables || '');
      setEditPlatforms(campaign.platforms || []);
      setEditInitialised(true);
    }
  }, [campaign, editInitialised]);

  // "Apply" on the brand's page lands here with the form already open.
  const openApply = apply === '1' && role === 'influencer' && campaign?.status === 'live' && !isOwner && !myApplication;
  useEffect(() => {
    if (!openApply) return;
    const timer = setTimeout(() => applySheet.current?.expand(), 350);
    return () => clearTimeout(timer);
  }, [openApply]);

  function togglePlatform(list: string[], set: (v: string[]) => void, p: string) {
    set(list.includes(p) ? list.filter((x) => x !== p) : [...list, p]);
  }

  async function savePublish(goLive: boolean) {
    setPublishing(true);
    const res = await endpoints.updateCampaign(id, {
      title: editTitle.trim(),
      description: editDescription.trim(),
      deliverables: editDeliverables.trim(),
      platforms: editPlatforms,
      ...(goLive ? { status: 'live' } : {}),
    });
    setPublishing(false);
    if (res.ok) {
      setShowEditForm(false);
      refresh();
    }
  }

  async function closeCampaign() {
    setClosing(true);
    await endpoints.updateCampaign(id, { status: 'closed' });
    setClosing(false);
    refresh();
  }

  async function toggleSave() {
    if (!campaign) return;
    setSaved(true);
    if (data?.savedItemId) {
      await endpoints.unsaveItem(data.savedItemId);
    } else {
      await endpoints.saveItem('campaign', campaign.id);
    }
    setSaved(false);
    refresh();
  }

  async function submitApplication() {
    if (pitch.trim().length < 10) return;
    setApplying(true);
    setApplyError(null);
    const res = await endpoints.applyToCampaign(id, {
      pitch: pitch.trim(),
      proposed_rate: rate ? Number(rate) : undefined,
    });
    setApplying(false);
    if (!res.ok) {
      setApplyError(res.error ?? 'Could not send your application. Try again.');
      return;
    }
    applySheet.current?.close();
    setPitch('');
    setRate('');
    refresh();
    void maybeAskForPush('request_sent');
  }

  async function actOn(appId: string, action: 'shortlist' | 'decline' | 'accept' | 'withdraw') {
    setActingOn(appId);
    const res = await endpoints.updateApplicationStatus<{ conversation_id?: string | null }>(id, appId, { action });
    setActingOn(null);
    if (res.ok && action === 'accept' && res.data?.conversation_id) {
      const applicant = applications.find((a) => a.id === appId);
      router.push({
        pathname: '/conversations/[id]',
        params: { id: res.data.conversation_id, name: applicant?.creator?.name ?? 'Creator' },
      });
      return;
    }
    refresh();
  }

  async function messageCreator(app: Application) {
    if (!app.creator?.id) return;
    setActingOn(app.id);
    const res = await endpoints.createConversation<{ conversation: { id: string } }>({ other_user_id: app.creator.id });
    setActingOn(null);
    if (res.ok && res.data?.conversation?.id) {
      router.push({ pathname: '/conversations/[id]', params: { id: res.data.conversation.id, name: app.creator.name ?? 'Creator' } });
    } else {
      Alert.alert('Could not open the chat', res.error ?? 'Please try again.');
    }
  }

  if (loading) {
    return (
      <DetailScreen>
        <SkeletonCard />
        <SkeletonCard />
      </DetailScreen>
    );
  }

  if (error || !campaign) {
    return (
      <DetailScreen>
        <ErrorState message={error ?? 'Campaign not found'} onRetry={refresh} />
      </DetailScreen>
    );
  }

  const days = daysLeft(campaign.expires_at);
  const tiles = [
    { label: 'Pays', value: budgetLabel(campaign.budget_min, campaign.budget_max) ?? 'Open' },
    ...(campaign.expires_at ? [{ label: 'Closes', value: days == null ? 'Closed' : days === 1 ? 'Last day' : `${days} days` }] : []),
    ...(campaign.platforms?.length
      ? [{ label: 'On', value: campaign.platforms.length > 1 ? `${campaign.platforms.length} apps` : PLATFORM_NAME[campaign.platforms[0]] ?? cap(campaign.platforms[0]) }]
      : []),
  ];
  const wants = [
    ...campaign.categories.map(cap),
    ...(campaign.follower_min ? [`${campaign.follower_min.toLocaleString('en-IN')}+ followers`] : []),
    ...(campaign.location ? [campaign.location] : []),
    ...(campaign.platforms.length > 1 ? campaign.platforms.map((p) => PLATFORM_NAME[p] ?? cap(p)) : []),
  ];
  const canApply = role === 'influencer' && !isOwner && !myApplication && campaign.status === 'live';
  const brandName = campaign.brand?.name || campaign.business_user?.name || 'Brand';
  const brandPage = campaign.brand?.username ?? null;
  const step = myApplication ? STEP_OF[myApplication.status] : undefined;

  return (
    <View style={{ flex: 1 }}>
    <DetailScreen
      art={campaignArt(campaign.categories, campaign.id)}
      title={campaign.title}
      refreshing={refreshing}
      onRefresh={refresh}
      actions={
        !isOwner ? (
          <RoundButton label={data?.savedItemId ? 'Remove from saved' : 'Save campaign'} onPress={toggleSave} disabled={saved}>
            <Heart size={20} color={data?.savedItemId ? t.color.brand : t.color.content} fill={data?.savedItemId ? t.color.brand : 'transparent'} />
          </RoundButton>
        ) : undefined
      }
      footer={
        canApply ? (
          <StickyFooter>
            <Button
              label="Apply now"
              variant="brand"
              icon={<ArrowRight size={18} color={t.color.white} />}
              iconPosition="right"
              onPress={() => applySheet.current?.expand()}
            />
          </StickyFooter>
        ) : undefined
      }
    >
        <View style={{ gap: t.spacing.md }}>
          <Txt variant="title1">{campaign.title}</Txt>
          <FactTiles tiles={tiles} />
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
              {brandPage && !isOwner ? <Txt variant="footnote" style={{ color: t.color.brand, fontWeight: '700' }}>See who they are</Txt> : null}
            </View>
            {brandPage ? <ChevronRight size={18} color={t.color.contentMuted} /> : null}
          </Pressable>
        </View>

        {/* This creator's own application, as steps rather than a status word. */}
        {myApplication ? (
          <View style={[{ borderRadius: 26, backgroundColor: t.color.surfaceCard, padding: 18, gap: 14 }, t.shadows.card]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <Image source={ART.plane} contentFit="contain" accessible={false} style={{ width: 58, height: 58 }} />
              <View style={{ flex: 1, gap: 2 }}>
                <Txt variant="title3">
                  {step === undefined ? `Application ${myApplication.status}` : step === 2 ? 'You got it' : step === 1 ? 'You are shortlisted' : 'Application sent'}
                </Txt>
                <Txt variant="footnote" tone="muted">
                  {myApplication.proposed_rate ? `Your rate: ${formatCurrency(myApplication.proposed_rate)}` : 'No rate given'}
                </Txt>
              </View>
            </View>
            {step !== undefined ? (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {APPLICATION_STEPS.map((label, i) => (
                  <View key={label} style={{ flex: 1, gap: 6 }}>
                    <View style={{ height: 6, borderRadius: 3, backgroundColor: i <= step ? t.color.content : t.color.hairlineStrong }} />
                    <Txt variant="caption" tone={i <= step ? 'default' : 'muted'}>
                      {label}
                    </Txt>
                  </View>
                ))}
              </View>
            ) : null}
            {myApplication.status === 'applied' ? (
              <Button
                variant="secondary"
                size="md"
                label="Withdraw"
                loading={actingOn === myApplication.id}
                onPress={() => actOn(myApplication.id, 'withdraw')}
              />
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
            <Txt variant="title3">What you make</Txt>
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

        {/* Owner controls: this campaign's whole lifecycle — draft, live,
            closed — had no UI at all past creation. A draft had nowhere to go
            on either platform before this. */}
        {isOwner && (
          <Card style={{ gap: t.spacing.md }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.sm, alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
                <Txt variant="body">Status</Txt>
                <Badge label={campaign.status} tone={campaign.status === 'live' ? 'ok' : 'neutral'} />
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.sm }}>
                {campaign.status === 'draft' && (
                  <Button
                    variant="secondary" size="md" label={showEditForm ? 'Cancel' : 'Edit brief'}
                    onPress={() => setShowEditForm((v) => !v)} inline
                  />
                )}
                {campaign.status === 'draft' && !showEditForm && (
                  <Button variant="primary" size="md" label="Publish" loading={publishing} onPress={() => savePublish(true)} inline />
                )}
                {campaign.status === 'live' && (
                  <Button variant="secondary" size="md" label="Close campaign" loading={closing} onPress={closeCampaign} inline />
                )}
              </View>
            </View>

            {showEditForm && (
              <View style={{ gap: t.spacing.md }}>
                <Field label="Title" value={editTitle} onChangeText={setEditTitle} />
                <Field label="Description" value={editDescription} onChangeText={setEditDescription} multiline />
                <Field label="Deliverables" value={editDeliverables} onChangeText={setEditDeliverables} multiline />
                <View style={{ gap: 6 }}>
                  <Txt variant="footnote" tone="soft">Platforms *</Txt>
                  <ChipWrap>
                    {['instagram', 'youtube', 'facebook', 'twitter'].map((p) => (
                      <Chip key={p} label={p} selected={editPlatforms.includes(p)} onPress={() => togglePlatform(editPlatforms, setEditPlatforms, p)} />
                    ))}
                  </ChipWrap>
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.sm, justifyContent: 'flex-end' }}>
                  <Button variant="secondary" size="md" label="Save draft" loading={publishing} onPress={() => savePublish(false)} inline />
                  <Button variant="primary" size="md" label="Save & publish" loading={publishing} onPress={() => savePublish(true)} inline />
                </View>
              </View>
            )}
          </Card>
        )}

        {/* Applicants — owner only */}
        {isOwner && (
          <View style={{ gap: t.spacing.sm }}>
            <Txt variant="bodyStrong">Applications ({applications.length})</Txt>
            {applications.length === 0 ? (
              <EmptyState art={ART.megaphone} title="No applications yet" body="Creators appear here when they apply." />
            ) : (
              applications.map((app) => (
                <Card key={app.id} style={{ gap: t.spacing.sm }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
                    <Pressable
                      accessibilityRole={app.applicant?.username ? 'button' : undefined}
                      accessibilityLabel={app.applicant?.username ? `Open ${app.creator?.name || 'this creator'}'s profile` : undefined}
                      disabled={!app.applicant?.username}
                      onPress={() => app.applicant?.username && router.push({ pathname: '/creator/[username]', params: { username: app.applicant.username } })}
                      style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, opacity: pressed ? 0.7 : 1 })}
                    >
                      <Avatar uri={app.applicant?.avatarUrl} name={app.creator?.name} seed={app.creator?.id} size={48} />
                      <View style={{ flex: 1, gap: 1 }}>
                        <Txt variant="bodyStrong" numberOfLines={1}>{app.creator?.name || 'Creator'}</Txt>
                        {app.applicant?.niche || app.applicant?.city ? (
                          <Txt variant="footnote" tone="muted" numberOfLines={1}>{[app.applicant.niche, app.applicant.city].filter(Boolean).join(' · ')}</Txt>
                        ) : null}
                        {app.applicant?.username ? (
                          <Txt variant="footnote" style={{ color: t.color.brand, fontWeight: '700' }}>View profile</Txt>
                        ) : null}
                      </View>
                    </Pressable>
                    <Badge
                      label={app.status}
                      tone={app.status === 'shortlisted' || app.status === 'accepted' ? 'ok' : app.status === 'declined' ? 'danger' : 'neutral'}
                    />
                  </View>
                  <CreatorProof levelUp={app.level_up} />
                  <Txt variant="footnote" tone="soft">{app.pitch}</Txt>
                  {app.proposed_rate ? (
                    <Txt variant="caption" tone="muted">Rate: ₹{app.proposed_rate.toLocaleString('en-IN')}</Txt>
                  ) : null}
                  {(app.status === 'applied' || app.status === 'shortlisted') && (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.sm }}>
                      {!app.creator?.id ? null : app.applicant?.requestStatus === 'accepted' ? (
                        <Button variant="secondary" size="md" label="Message" icon={<MessageSquare size={14} color={t.color.content} />} loading={actingOn === app.id} onPress={() => messageCreator(app)} inline />
                      ) : app.applicant?.requestStatus === 'pending' || app.applicant?.requestStatus === 'on_hold' ? (
                        <Button variant="secondary" size="md" label="Request sent" disabled onPress={() => {}} inline />
                      ) : (
                        <Button
                          variant="secondary"
                          size="md"
                          label="Send request"
                          icon={<Send size={14} color={t.color.content} />}
                          onPress={() =>
                            router.push({ pathname: '/requests/new', params: { to: app.creator!.id, name: app.creator?.name ?? 'Creator', title: campaign.title } })
                          }
                          inline
                        />
                      )}
                      {app.status === 'applied' && (
                        <>
                          <Button
                            variant="secondary"
                            size="md"
                            label="Decline"
                            icon={<X size={14} color={t.color.content} />}
                            loading={actingOn === app.id}
                            onPress={() => actOn(app.id, 'decline')}
                            inline
                          />
                          <Button
                            variant="secondary"
                            size="md"
                            label="Shortlist"
                            icon={<Check size={14} color={t.color.content} />}
                            loading={actingOn === app.id}
                            onPress={() => actOn(app.id, 'shortlist')}
                            inline
                          />
                        </>
                      )}
                      <Button
                        variant="primary"
                        size="md"
                        label="Accept & message"
                        icon={<MessageSquare size={14} color={t.color.white} />}
                        loading={actingOn === app.id}
                        onPress={() => actOn(app.id, 'accept')}
                        inline
                      />
                    </View>
                  )}
                  {app.status === 'accepted' && app.creator?.id ? (
                    <Button variant="primary" size="md" label="Message" icon={<MessageSquare size={14} color={t.color.white} />} loading={actingOn === app.id} onPress={() => messageCreator(app)} />
                  ) : null}
                </Card>
              ))
            )}
          </View>
        )}

        {/* Report or block the brand that posted this campaign (App Store 1.2). */}
        {!isOwner && campaign.business_user?.id ? (
          <ReportLink name={brandName} onPress={() => reportSheet.current?.expand()} />
        ) : null}
    </DetailScreen>

    <Sheet ref={applySheet} title={`Apply to ${brandName}`}>
      <Field
        label="Why you?"
        value={pitch}
        onChangeText={(v) => {
          setPitch(v);
          if (applyError) setApplyError(null);
        }}
        placeholder="Your audience, and work like this you have done"
        hint="At least 10 characters."
        multiline
      />
      <Field
        label="Your rate in ₹ (optional)"
        value={rate}
        onChangeText={(v) => setRate(v.replace(/[^0-9]/g, ''))}
        placeholder={campaign.budget_min ? String(campaign.budget_min) : 'Amount'}
        keyboardType="number-pad"
      />
      {applyError ? (
        <Txt variant="footnote" tone="danger">
          {applyError}
        </Txt>
      ) : null}
      <Button label="Send application" variant="brand" onPress={submitApplication} loading={applying} disabled={pitch.trim().length < 10} />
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
