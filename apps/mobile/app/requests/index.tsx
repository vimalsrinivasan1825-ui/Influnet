/**
 * Collaboration requests.
 *
 * A request only travels one way, brand to creator, so each role sees one half:
 * creators what came in, brands what they sent. The list splits by whose turn
 * it is, and opens on the first group that has anything in it.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, ChevronRight } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { maybeAskForPush } from '@/lib/push-prompt';
import { useSession } from '@/lib/session';
import { endpoints } from '@/lib/api';
import { useFetch } from '@/lib/use-fetch';
import { useLiveRefresh } from '@/lib/realtime';
import { splitRequest } from '@/lib/request-text';
import { ART, TILE_BG } from '@/lib/topic-art';
import { RoundButton } from '@/components/detail-screen';
import { ApprovalBanner } from '@/components/approval-banner';
import { RequestCard, type RequestCardData } from '@/components/request-card';
import {
  Appear,
  EmptyState,
  ErrorState,
  PressableScale,
  Screen,
  ScreenScroll,
  SegmentedControl,
  SkeletonCard,
  Txt,
} from '@/components/ui';

/**
 * A row from /api/collabs.
 *
 * The route embeds the two profiles as `sender` and `receiver` — NOT as the
 * `from_user` / `to_user` that @influnet/types declares. Reading the declared
 * names is why every row rendered as "Someone". Each embed selects only
 * `name, role`, so there is no avatar or company name to show here.
 */
interface CollabRow {
  id: string;
  from_user_id: string;
  to_user_id: string;
  message?: string | null;
  budget: number | null;
  status: string;
  created_at: string;
  sender?: { name: string | null; role: string | null } | null;
  receiver?: { name: string | null; role: string | null } | null;
  deal_state?: string;
  /**
   * `current_stage` and `flow_key` are absent on an older backend, and both
   * readers below tolerate that by drawing no strip — which is correct, since
   * a strip with no stage would claim the work had not started.
   */
  project: {
    id: string;
    title: string;
    status: string;
    current_stage?: string | null;
    flow_key?: string | null;
  } | null;
  /** Only set when the sender is a business; null once Influnet approves them. */
  sender_business_approval_status?: string | null;
}

const STATE_TONE: Record<string, 'ok' | 'warn' | 'brand' | 'neutral' | 'danger'> = {
  pending: 'warn',
  on_hold: 'neutral',
  in_progress: 'brand',
  in_discussion: 'brand',
  completed: 'ok',
  declined: 'danger',
  cancelled: 'neutral',
  project_cancelled: 'neutral',
};

const STATE_LABEL: Record<string, string> = {
  pending: 'Awaiting reply',
  on_hold: 'On hold',
  in_progress: 'In progress',
  in_discussion: 'In discussion',
  completed: 'Completed',
  declined: 'Declined',
  cancelled: 'Cancelled',
  project_cancelled: 'Project cancelled',
};

type FilterKey = 'pending' | 'active' | 'closed';

function isActionRequired(state: string) {
  return state === 'pending' || state === 'on_hold' || state === 'in_discussion';
}

function isActive(state: string) {
  return state === 'in_progress';
}

function isClosed(state: string) {
  return (
    state === 'completed' ||
    state === 'declined' ||
    state === 'cancelled' ||
    state === 'project_cancelled'
  );
}

export default function RequestsScreen() {
  const t = useTheme();
  const router = useRouter();
  const me = useSession((s) => s.profile?.id);
  const userId = useSession((s) => s.session?.user.id);
  const isCreator = useSession((s) => s.profile?.role) === 'influencer';

  // Null until someone picks: the first group with anything in it is shown.
  const [picked, setPicked] = useState<FilterKey | null>(null);

  const { data, error, loading, refreshing, refresh, revalidate } = useFetch(
    () => endpoints.listCollabs<{ collabs: CollabRow[] }>(),
    { cacheKey: 'requests' },
  );

  // A request answered on the other side (or a new one arriving) repaints this
  // list while the user is looking at it, instead of on the next navigation.
  useLiveRefresh('requests', revalidate);

  const rows = useMemo(
    () =>
      (data?.collabs ?? []).filter((c) => (isCreator ? c.to_user_id === me : c.from_user_id === me)),
    [data, isCreator, me],
  );

  // A creator who can see a request addressed to them has just seen why
  // notifications matter, so this is the moment to ask (lib/push-prompt.ts). It
  // decides for itself and is a no-op when already granted, denied or declined.
  const incomingCount = isCreator ? rows.length : 0;
  useEffect(() => {
    if (incomingCount > 0) void maybeAskForPush('request_received');
  }, [incomingCount]);

  const { actionItems, activeItems, closedItems } = useMemo(() => {
    const stateOf = (c: CollabRow) => c.deal_state ?? c.status;
    return {
      actionItems: rows.filter((c) => isActionRequired(stateOf(c))),
      activeItems: rows.filter((c) => isActive(stateOf(c))),
      closedItems: rows.filter((c) => isClosed(stateOf(c))),
    };
  }, [rows]);

  /** Map a row onto everything the card needs, so the JSX below stays flat. */
  const toCard = useCallback(
    (c: CollabRow): RequestCardData => {
      const other = isCreator ? c.sender : c.receiver;
      const state = c.deal_state ?? c.status;
      return {
        id: c.id,
        budget: c.budget,
        created_at: c.created_at,
        partnerId: isCreator ? c.from_user_id : c.to_user_id,
        partnerName: other?.name ?? null,
        ask: splitRequest(c.message).title ?? splitRequest(c.message).body,
        state,
        stateLabel: STATE_LABEL[state] ?? state,
        stateTone: STATE_TONE[state] ?? 'neutral',
        project: c.project
          ? {
              title: c.project.title,
              current_stage: c.project.current_stage,
              flow_key: c.project.flow_key,
            }
          : null,
        // Creator-side only, and it fails safe: /api/collabs reports 'unknown'
        // rather than null when it cannot read the status, and anything that is
        // not 'approved' shows the warning.
        unverifiedSender:
          isCreator &&
          !!c.sender_business_approval_status &&
          c.sender_business_approval_status !== 'approved',
      };
    },
    [isCreator],
  );

  const openRequest = useCallback(
    (id: string, action?: 'accept' | 'decline') =>
      router.push({ pathname: '/requests/[id]', params: action ? { id, action } : { id } }),
    [router],
  );

  const groups: Record<FilterKey, CollabRow[]> = { pending: actionItems, active: activeItems, closed: closedItems };
  const first = (['pending', 'active', 'closed'] as const).find((k) => groups[k].length > 0) ?? 'pending';
  const filter = picked ?? first;
  const visible = groups[filter];

  return (
    <Screen padded={false} style={{ backgroundColor: t.color.surfaceCard }}>
      <ScreenScroll
        header={
          <>
            <RequestsHeader isCreator={isCreator} />
            <ApprovalBanner />
          </>
        }
        refreshing={refreshing}
        onRefresh={refresh}
      >
        {loading ? (
          <>
            <SkeletonCard />
            <SkeletonCard />
          </>
        ) : error ? (
          <ErrorState message={error} onRetry={refresh} />
        ) : rows.length === 0 ? (
          <>
            <EmptyState
              art={isCreator ? ART.badge : ART.search}
              title={isCreator ? 'No requests yet' : 'No requests sent yet'}
              body={
                isCreator
                  ? 'Verify your profile and connect a channel. Brands look for both before they write.'
                  : 'Find a creator whose audience fits, and send the first request.'
              }
              actionLabel={isCreator ? 'Get verified' : 'Find a creator'}
              onAction={() => router.push(isCreator ? '/verification' : '/search')}
            />
            <CampaignsBanner isCreator={isCreator} />
          </>
        ) : (
          <>
            <SegmentedControl<FilterKey>
              segments={[
                { value: 'pending', label: isCreator ? 'New' : 'Waiting', count: actionItems.length },
                { value: 'active', label: 'In progress', count: activeItems.length },
                { value: 'closed', label: 'Finished', count: closedItems.length },
              ]}
              value={filter}
              onChange={setPicked}
            />

            {visible.length === 0 ? (
              <Txt variant="callout" tone="muted" center style={{ paddingVertical: t.spacing['3xl'] }}>
                {filter === 'pending'
                  ? isCreator
                    ? 'Nothing waiting on you.'
                    : 'No creator has a request waiting.'
                  : filter === 'active'
                    ? 'No work in progress from a request.'
                    : 'Nothing finished yet.'}
              </Txt>
            ) : (
              visible.map((c, i) => (
                <Appear key={c.id} index={Math.min(i, 5)}>
                  <RequestCard
                    data={toCard(c)}
                    isCreator={isCreator}
                    featured={c.id === actionItems[0]?.id}
                    onPress={() => openRequest(c.id)}
                    onAnswer={(action) => openRequest(c.id, action)}
                  />
                </Appear>
              ))
            )}

            <CampaignsBanner isCreator={isCreator} />
          </>
        )}
      </ScreenScroll>
    </Screen>
  );
}

function RequestsHeader({ isCreator }: { isCreator: boolean }) {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ paddingTop: insets.top + 8, paddingHorizontal: t.spacing.screen, paddingBottom: t.spacing.lg }}>
      <Image
        source={ART.plane}
        contentFit="contain"
        accessible={false}
        style={{ position: 'absolute', right: 14, top: insets.top + 4, width: 132, height: 132 }}
      />
      <RoundButton label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))}>
        <ArrowLeft size={21} color={t.color.content} />
      </RoundButton>
      <Txt variant="hero" style={{ marginTop: 18 }}>
        {isCreator ? 'Requests' : 'Sent requests'}
      </Txt>
      <Txt variant="callout" tone="muted" style={{ marginTop: 4, maxWidth: 220 }}>
        {isCreator ? 'Offers from brands.' : 'What you asked creators for.'}
      </Txt>
    </View>
  );
}

/** The one way off this screen to somewhere new. */
function CampaignsBanner({ isCreator }: { isCreator: boolean }) {
  const t = useTheme();
  const router = useRouter();
  return (
    <PressableScale
      onPress={() => router.push('/campaigns')}
      accessibilityRole="button"
      accessibilityLabel={isCreator ? 'Want more requests? Browse open campaigns' : 'Reach more creators. Open campaigns'}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: TILE_BG, borderRadius: 26, padding: 14, paddingRight: 18 }}>
        <Image source={ART.gift} contentFit="contain" accessible={false} style={{ width: 62, height: 62 }} />
        <View style={{ flex: 1, gap: 2 }}>
          <Txt variant="title3">{isCreator ? 'Want more requests?' : 'Reach more creators'}</Txt>
          <Txt variant="footnote" tone="muted">
            {isCreator ? 'Apply to open campaigns from brands hiring now.' : 'Post a campaign and let creators apply to you.'}
          </Txt>
        </View>
        <ChevronRight size={18} color={t.color.contentMuted} />
      </View>
    </PressableScale>
  );
}
