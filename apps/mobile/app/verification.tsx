/**
 * Instagram ownership verification.
 *
 * Three states in one screen: not started, link issued (waiting for the user to
 * put it in their bio), and verified. The link step is where mobile beats the
 * web — copy the link, tap through to the Instagram app, come back, confirm.
 *
 * The marker used to be a throwaway one-time code. It is now the creator's own
 * public profile link (see the matching change in
 * apps/web/src/app/api/verification/ownership/route.ts) — a link they have a
 * reason to keep in their bio, so this stops being a chore undone immediately
 * after and becomes something we can re-check later.
 */
import { useCallback, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { BadgeCheck, Check, ChevronDown, ChevronRight, ExternalLink, Play, X } from 'lucide-react-native';
import { linkMissingWords, ownershipGuide, waiting } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { useIsCreator, useSession } from '@/lib/session';
import { publicProfileUrl } from '@/lib/site';
import { openInstagramProfile } from '@/lib/instagram';
import { askForPushSoon } from '@/lib/push-prompt';
import { endpoints } from '@/lib/api';
import { refreshSetup, useAppCards, useInstagramLocked } from '@/lib/app-cards';
import { useFetch } from '@/lib/use-fetch';
import { VerifiedCelebration } from '@/components/verified-celebration';
import { CopyForBio } from '@/components/copy-for-bio';
import { InstagramAccount } from '@/components/instagram-account';
import { InstagramIcon } from '@/components/social-icons';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  PressableScale,
  ScreenScroll,
  SkeletonCard,
  Txt,
  afterWindow,
} from '@/components/ui';

interface ClaimState {
  status: string;
  verified_at?: string | null;
}

/**
 * From GET /api/verification — the trust/metrics pipeline, which is a DIFFERENT
 * thing from the bio-code ownership claim this screen is mostly about.
 * Ownership proves the account is yours; this checks the account itself is real
 * (live follower/activity signals via the Apify provider, plus review).
 *
 * Mobile only ever had the ownership half, so a creator whose verification came
 * back `needs_more_info` or `rejected` had no way to find that out — or to
 * re-run it — without opening the web app.
 */
interface BreakdownItem {
  label: string;
  met: boolean;
  weight: number;
}

interface PipelineState {
  status: 'unverified' | 'pending' | 'in_review' | 'verified' | 'needs_more_info' | 'rejected';
  verified_badge: boolean;
  /**
   * Read from the ownership CLAIM server-side, not from the last check's stored
   * signals — those go stale the moment someone proves ownership, which is
   * precisely when this screen is being looked at. Absent on an older backend.
   */
  ownership_verified?: boolean;
  /** One run, and one refresh, every 24 hours. Null when open. */
  next_check_at?: string | null;
  next_refresh_at?: string | null;
  auto_approve_threshold: number;
  latest_check: {
    status: string;
    ai_score: number | null;
    ai_reason: string | null;
    created_at: string;
    breakdown: BreakdownItem[] | null;
  } | null;
}

const PIPELINE_BLURB: Record<PipelineState['status'], string> = {
  unverified:
    'Not run yet. We check your handle live — real followers, recent activity, and the platform’s own verified status. It runs in the background; nothing is blocked meanwhile.',
  pending: 'Running now. This won’t stop you using anything.',
  in_review: 'A reviewer is taking a look. No action needed.',
  verified: 'Your profile checks out. Businesses see this alongside your name.',
  needs_more_info:
    'We need a bit more detail. Fill out more of your profile — handles, bio, audience — then run it again.',
  rejected: 'We couldn’t verify this profile. Review your details and try again.',
};

const PIPELINE_TONE: Record<PipelineState['status'], 'ok' | 'warn' | 'danger' | 'neutral'> = {
  unverified: 'neutral',
  pending: 'warn',
  in_review: 'warn',
  verified: 'ok',
  needs_more_info: 'warn',
  rejected: 'danger',
};

const PIPELINE_LABEL: Record<PipelineState['status'], string> = {
  unverified: 'Not run',
  pending: 'Running',
  in_review: 'In review',
  verified: 'Verified',
  needs_more_info: 'Needs more info',
  rejected: 'Not verified',
};

export default function VerificationScreen() {
  const t = useTheme();
  const router = useRouter();
  const profile = useSession((s) => s.profile);
  const loadProfile = useSession((s) => s.loadProfile);

  // `verifyUrl` is now the creator's public profile link, not a one-time code.
  const isCreator = useIsCreator();
  const locked = useInstagramLocked();
  // Verified before, but their link was taken off Instagram (migration 258).
  const missing = useAppCards((s) => s.setup?.link ?? null);
  const [verifyUrl, setVerifyUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [again, setAgain] = useState(false);

  // The claim is keyed on the handle, so every ownership call needs it. Cleaned
  // the same way the web panel does (strip a leading @) — the server lowercases
  // and normalises, but sending '@name' where it expects 'name' is a needless
  // round trip.
  const igHandle = (profile?.instagram_handle ?? '').trim().replace(/^@/, '');

  const { data, error, loading, refresh } = useFetch(
    async () => {
      // No handle on the profile yet — there is nothing to ask about, and
      // calling with an empty one returns a misleading 'none'. The UI already
      // tells the user to add their handle first.
      if (!igHandle) {
        return { ok: true, status: 200, error: null, data: { status: 'none' } as ClaimState };
      }
      return endpoints.checkOwnershipStatus<ClaimState>(igHandle);
    },
    // Keyed by handle: changing it in the profile must not read back the old
    // handle's claim from cache.
    { cacheKey: `verification:${igHandle || 'none'}` }
  );

  const { data: pipeline, refresh: refreshPipeline } = useFetch(() =>
    endpoints.getVerification<PipelineState>(), { cacheKey: 'verification-pipeline' }
  );
  const [pipelineBusy, setPipelineBusy] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);

  const pipelineStatus = pipeline?.status ?? 'unverified';
  // Re-running mid-flight would just queue a duplicate check.
  const nextCheck = waiting(pipeline?.next_check_at);
  const nextRefresh = waiting(pipeline?.next_refresh_at);
  const canRunPipeline =
    !pipelineBusy && pipelineStatus !== 'pending' && pipelineStatus !== 'in_review';

  async function runPipeline() {
    setPipelineBusy(true);
    try {
      const res = await endpoints.startVerification({});
      if (!res.ok) Alert.alert('Not checked', res.error ?? 'Please try again in a moment.');
      await loadProfile();
      refreshPipeline();
    } finally {
      setPipelineBusy(false);
    }
  }

  /**
   * Two different things, kept apart.
   *
   * `owned` — this Instagram handle is proven to be theirs (bio link). It is
   * what this screen's flow below actually achieves, and it is often already
   * true on arrival because signup asks for the same proof.
   *
   * `badged` — the Verified badge is granted. That is the pipeline's decision,
   * ownership is only one input to it, and a creator can be fully owner-proven
   * while still short on followers.
   *
   * Collapsing them into one `verified` flag is what produced the two
   * complaints: someone owner-proven at signup was shown the whole bio-link
   * flow again as if nothing had happened, and anyone who did complete it was
   * congratulated with "the badge shows on your public profile" when it did not.
   */
  const owned = !missing &&
    (data?.status === 'verified' || pipeline?.ownership_verified === true);
  // The same account they proved: its link is known, so there is nothing to ask for first.
  const link = verifyUrl ?? (missing && missing.handle === igHandle.toLowerCase() && profile?.username ? publicProfileUrl(profile.username) : null);
  const badged = profile?.verified_badge || pipeline?.verified_badge === true;

  const initiate = useCallback(async () => {
    setBusy(true);
    setMessage(null);

    const res = await endpoints.checkOwnership<{ profile_url?: string; verify_url: string; code: string }>({
      action: 'initiate',
      handle: igHandle,
    });
    setBusy(false);

    if (!res.ok) {
      setMessage(res.error);
      return;
    }
    setVerifyUrl(res.data?.profile_url ?? res.data?.verify_url ?? res.data?.code ?? null);
  }, [igHandle]);

  const confirm = useCallback(async () => {
    setBusy(true);
    setMessage(null);

    // The server answers { verified: boolean }, NOT { status }. Reading the
    // wrong field meant a successful confirm still fell into the "couldn't find
    // your code" branch — so even once the handle was being sent, the flow could
    // never report success. `message` carries the server's own wording for the
    // not-found case, which is more specific than the fallback below.
    const res = await endpoints.checkOwnership<{ verified: boolean; link_back?: boolean; message?: string }>({
      action: 'confirm',
      handle: igHandle,
    });
    setBusy(false);

    if (!res.ok) {
      setMessage(res.error);
      return;
    }
    if (res.data?.verified) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      askForPushSoon('verified');
      if (res.data.link_back) {
        await Promise.all([refreshSetup(), loadProfile()]);
        refresh();
        refreshPipeline();
        return;
      }
      setMessage(
        'Ownership confirmed. Leave the link where it is — it points brands at your profile. Running your verification…'
      );
      // Ownership is only a PREREQUISITE for the badge: /api/verification is
      // what actually grants it, and it will not auto-verify until the
      // ownership claim exists (anti-impersonation). Web fires this on confirm;
      // mobile did not, so a creator who completed the handshake here sat at
      // "unverified" with nothing queued and no indication anything was
      // outstanding. Fire-and-forget, exactly as web does.
      void endpoints.startVerification({}).catch(() => {});
      void refreshSetup();
      await loadProfile();
      refresh();
      refreshPipeline();
      // Their photo and numbers are copied from Instagram just after the answer.
      setTimeout(() => void loadProfile(), 8000);
    } else {
      setMessage(
        res.data?.message ??
          "We couldn't find your link yet. Check that it is saved in Links and your account is public, then try again."
      );
    }
  }, [igHandle, loadProfile, refresh, refreshPipeline]);

  const changed = () => {
    setVerifyUrl(null);
    setMessage(null);
    refresh();
    refreshPipeline();
  };

  if (loading) {
    return (
      <ScreenScroll>
        <SkeletonCard />
      </ScreenScroll>
    );
  }

  if (error) {
    return (
      <ScreenScroll>
        <ErrorState message={error} onRetry={refresh} />
      </ScreenScroll>
    );
  }

  return (
    <ScreenScroll contentContainerStyle={{ paddingTop: t.spacing.lg, gap: t.spacing.lg }}>
      {/* Profile verification — separate from the ownership claim below. Shown
          first because a `rejected` / `needs_more_info` result here is the one
          thing a creator would otherwise never see on mobile. */}
      {/* Not for someone from the short signup who still has the link to add: one thing to do. */}
      {(locked || missing) && !owned ? null : (
      <Card style={{ gap: t.spacing.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.spacing.sm }}>
          <Txt variant="footnote" tone="muted">
            Profile verification
          </Txt>
          <Badge label={PIPELINE_LABEL[pipelineStatus]} tone={PIPELINE_TONE[pipelineStatus]} />
        </View>

        <Txt variant="footnote" tone="soft">
          {PIPELINE_BLURB[pipelineStatus]}
        </Txt>

        {pipeline?.latest_check && pipelineStatus !== 'verified' ? (
          <Pressable
            onPress={() => setDetailsOpen((o) => !o)}
            disabled={!pipeline.latest_check.breakdown}
          >
            <Card style={{ backgroundColor: t.color.surfaceMuted, gap: t.spacing.sm }}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: t.spacing.sm }}>
                <View style={{ flex: 1, gap: 2 }}>
                  {pipeline.latest_check.ai_score != null ? (
                    <Txt variant="footnote" style={{ fontWeight: '700' }}>
                      Confidence score: {Math.round(pipeline.latest_check.ai_score * 100)}%{'  '}
                      <Txt variant="caption" tone="muted">
                        (needs {Math.round(pipeline.auto_approve_threshold * 100)}% to auto-verify)
                      </Txt>
                    </Txt>
                  ) : null}
                  {pipeline.latest_check.ai_reason ? (
                    <Txt variant="footnote" tone="soft">
                      {pipeline.latest_check.ai_reason}
                    </Txt>
                  ) : null}
                </View>
                {pipeline.latest_check.breakdown ? (
                  <ChevronDown
                    size={16}
                    color={t.color.contentMuted}
                    style={{ transform: [{ rotate: detailsOpen ? '180deg' : '0deg' }] }}
                  />
                ) : null}
              </View>

              {detailsOpen && pipeline.latest_check.breakdown ? (
                <View style={{ gap: t.spacing.xs, borderTopWidth: 1, borderTopColor: t.color.hairline, paddingTop: t.spacing.sm }}>
                  {pipeline.latest_check.breakdown.map((item) => (
                    <View key={item.label} style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.xs }}>
                      {item.met ? (
                        <Check size={14} color={t.color.ok} />
                      ) : (
                        <X size={14} color={t.color.danger} />
                      )}
                      <Txt variant="caption" tone={item.met ? 'muted' : undefined}>
                        {item.label}
                        {item.weight === 0 && !item.met ? (
                          <Txt variant="caption" tone="warn"> — required</Txt>
                        ) : null}
                      </Txt>
                    </View>
                  ))}
                </View>
              ) : null}
            </Card>
          </Pressable>
        ) : null}

        {canRunPipeline ? (
          <Button
            label={nextCheck ? `Check again ${nextCheck}` : pipelineStatus === 'unverified' ? 'Run verification' : 'Run it again'}
            disabled={!!nextCheck}
            variant="secondary"
            size="md"
            onPress={runPipeline}
            loading={pipelineBusy}
          />
        ) : null}
      </Card>
      )}

      {owned && igHandle ? <InstagramAccount handle={igHandle} verified onChanged={changed} /> : null}

      {owned ? (
        <Card style={{ alignItems: 'center', gap: t.spacing.md, paddingVertical: t.spacing['2xl'] }}>
          <View
            style={{
              width: 56,
              height: 56,
              borderRadius: 28,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: badged ? t.color.verifiedSoft : t.color.okSoft,
            }}
          >
            <BadgeCheck size={28} color={badged ? t.color.verified : t.color.ok} />
          </View>
          <Txt variant="title2" center>
            {badged ? "You're verified" : 'Instagram ownership confirmed'}
          </Txt>
          <Txt variant="callout" tone="muted" center>
            {badged
              ? 'Your account is confirmed as yours and the badge shows on your public profile — everywhere brands see you.'
              : `@${igHandle} is confirmed as yours. That part is done. The Verified badge is decided separately, from the checks above — leave the link where it is, it's the page you want brands to land on anyway.`}
          </Txt>
          {badged ? <Button label="Play the celebration again" variant="secondary" size="md" onPress={() => setAgain(true)} /> : null}
          <Button
            label={busy ? 'Refreshing…' : nextRefresh ? `Refresh again ${nextRefresh}` : 'Refresh my numbers'}
            disabled={!!nextRefresh}
            size="md"
            variant="secondary"
            loading={busy}
            onPress={async () => {
              setBusy(true);
              try {
                const res = await endpoints.refreshProfile();
                if (!res.ok) return Alert.alert('Not refreshed', res.error ?? 'Please try again in a moment.');
                await loadProfile();
                refresh();
                refreshPipeline();
              } finally {
                setBusy(false);
              }
            }}
          />
          {isCreator && profile?.username ? (
            <View style={{ alignSelf: 'stretch', gap: t.spacing.md, borderTopWidth: 1, borderTopColor: t.color.hairline, paddingTop: t.spacing.lg }}>
              <View style={{ gap: 2 }}>
                <Txt variant="bodyStrong">Tell brands to reach you here</Txt>
                <Txt variant="footnote" tone="muted">
                  Add this line to your Instagram bio. We look for it each time your follower count updates. Your badge does not depend on it.
                </Txt>
              </View>
              <CopyForBio link={publicProfileUrl(profile.username)} />
            </View>
          ) : null}
        </Card>
      ) : (
        <>
          <View style={{ gap: 6, alignItems: 'center' }}>
            <InstagramIcon size={64} />
            <Txt variant="title1" center style={{ marginTop: 6 }}>{missing ? linkMissingWords(missing).title : 'Verify your Instagram'}</Txt>
            <Txt variant="body" tone="soft" center>
              {missing ? linkMissingWords(missing).body : 'Add your Influnet link to your Instagram and keep it there. It takes about a minute, and we never ask for your password.'}
            </Txt>
            {missing && linkMissingWords(missing).deadline ? <Txt variant="bodyStrong" tone="brand" center>{linkMissingWords(missing).deadline}</Txt> : null}
          </View>

          <InstagramAccount handle={igHandle} onChanged={changed} />

          {igHandle ? (
            <PressableScale onPress={() => router.push('/verification-guide')} accessibilityRole="button" accessibilityLabel="Watch how to verify, 40 seconds">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, padding: t.spacing.md, paddingRight: t.spacing.lg, borderRadius: t.radii.xl, backgroundColor: t.color.brandSoft }}>
                <View style={{ width: 56, height: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.brand }}>
                  <Play size={24} color={t.color.white} fill={t.color.white} />
                </View>
                <View style={{ flex: 1 }}>
                  <Txt variant="bodyStrong">Watch how to do it</Txt>
                  <Txt variant="footnote" tone="soft">40 seconds, on a phone like yours</Txt>
                </View>
                <ChevronRight size={18} color={t.color.brand} />
              </View>
            </PressableScale>
          ) : null}

          {!igHandle ? null : !link ? (
            <Button
              label="Get my link"
              onPress={initiate}
              loading={busy}
            />
          ) : (
            <>
              <Card style={{ gap: t.spacing.md }}>
                <Txt variant="caption" tone="muted" style={{ textTransform: 'uppercase', letterSpacing: 0.8 }}>
                  Step 1: copy your bio text and link
                </Txt>
                <CopyForBio link={link} />
              </Card>

              <Card style={{ gap: t.spacing.md }}>
                <Txt variant="caption" tone="muted" style={{ textTransform: 'uppercase', letterSpacing: 0.8 }}>
                  Step 2: add them to your Instagram
                </Txt>
                <Txt variant="callout" tone="soft">
                  {ownershipGuide('instagram')!.steps.join('. ')}. The link
                  in Links is the one we check. Keep your account public.
                </Txt>
                <Button
                  label="Open Instagram"
                  variant="secondary"
                  icon={<ExternalLink size={16} color={t.color.content} />}
                  onPress={() => void openInstagramProfile(igHandle)}
                />
              </Card>

              <Card style={{ gap: t.spacing.md }}>
                <Txt variant="caption" tone="muted" style={{ textTransform: 'uppercase', letterSpacing: 0.8 }}>
                  Step 3: come back here
                </Txt>
                <Button label="I've added the link" onPress={confirm} loading={busy} />
              </Card>
            </>
          )}

          {data?.status && data.status !== 'none' && data.status !== 'verified' ? (
            <Badge label={`Status: ${data.status}`} tone="neutral" />
          ) : null}

          {message ? (
            <Card>
              <Txt variant="footnote" tone="warn">
                {message}
              </Txt>
            </Card>
          ) : null}
        </>
      )}
      <VerifiedCelebration
        visible={again}
        name={profile?.name?.trim().split(/\s+/)[0] || null}
        onDashboard={() => {
          setAgain(false);
          afterWindow(() => router.dismissTo('/home'));
        }}
        onSeeProfile={() => {
          setAgain(false);
          afterWindow(() => router.dismissTo('/profile'));
        }}
      />
    </ScreenScroll>
  );
}
