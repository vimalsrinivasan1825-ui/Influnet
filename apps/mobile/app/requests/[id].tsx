import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { maybeAskForPush } from '@/lib/push-prompt';
import { useSession } from '@/lib/session';
import { endpoints } from '@/lib/api';
import { refreshLevelUp } from '@/lib/level-up';
import { useInstagramLocked } from '@/lib/app-cards';
import { useFetch } from '@/lib/use-fetch';
import { formatCurrency, formatDate, timeAgo } from '@/lib/format';
import { lookForProject } from '@/lib/project-icon';
import { splitRequest } from '@/lib/request-text';
import { PROJECT_ART } from '@/lib/topic-art';
import { ArtBanner, FactList } from '@/components/detail-screen';
import { ReportLink, ReportSheet } from '@/components/report-sheet';
import { PersonAvatar } from '@/components/person-avatar';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  ScreenScroll,
  Sheet,
  SkeletonCard,
  StickyFooter,
  Txt,
  type SheetRef,
} from '@/components/ui';

/**
 * As /api/collabs/[id] sends it. The two profiles are embedded as `sender` and
 * `receiver` — the `from_user` / `to_user` names in @influnet/types are what a
 * client would like to receive, not what this route returns — and each embed
 * selects `name, role` only, so there's no avatar, handle or verified flag.
 */
interface CollabDetail {
  id: string;
  from_user_id: string;
  to_user_id: string;
  message: string;
  budget: number | null;
  status: string;
  created_at: string;
  sender?: { name: string | null; role: string | null } | null;
  receiver?: { name: string | null; role: string | null } | null;
  /** Only set when the sender is a business; null once Influnet approves them. */
  sender_business_approval_status?: string | null;
  /** Opens the other side's page. Absent on an older server. */
  other_username?: string | null;
}

const STATUS_LABEL: Record<string, string> = {
  pending: 'Waiting for an answer',
  on_hold: 'On hold',
  accepted: 'Accepted',
  declined: 'Declined',
  cancelled: 'Cancelled',
};

export default function RequestDetail() {
  const t = useTheme();
  const router = useRouter();
  const locked = useInstagramLocked();
  // `action` comes from the Accept / Decline buttons on the list card.
  const { id, action } = useLocalSearchParams<{ id: string; action?: 'accept' | 'decline' }>();
  const me = useSession((s) => s.profile?.id);

  const acceptSheet = useRef<SheetRef>(null);
  const reportSheet = useRef<SheetRef>(null);
  const declineSheet = useRef<SheetRef>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data, error, loading, refreshing, refresh } = useFetch(() =>
    endpoints.getCollab<{ collab: CollabDetail }>(id), { cacheKey: `request:${id}` }
  );

  const collab = data?.collab;
  const isIncoming = collab?.to_user_id === me;
  const other = isIncoming ? collab?.sender : collab?.receiver;
  const otherName = other?.name ?? null;
  // The embedded sender/receiver carry no id; the request's own columns do.
  const otherId = collab ? (isIncoming ? collab.from_user_id : collab.to_user_id) : null;
  const { title, body } = splitRequest(collab?.message);
  const canAct = isIncoming && (collab?.status === 'pending' || collab?.status === 'on_hold');
  const isHeld = collab?.status === 'on_hold';
  // The one path back for a creator who declined and changed their mind —
  // Discover is business-only, so this is the only way to re-initiate.
  const canReopen = isIncoming && collab?.status === 'declined';
  // Sending is no longer gated on admin approval — this is the creator-facing
  // precaution in its place.
  const unverifiedSender =
    isIncoming && collab?.sender_business_approval_status && collab.sender_business_approval_status !== 'approved';

  // Read now, so it stops counting as unread on Home.
  const unanswered = isIncoming && collab?.status === 'pending';
  useEffect(() => {
    if (unanswered) void endpoints.markCollabsOpened([id]);
  }, [unanswered, id]);

  const asked = useRef(false);
  useEffect(() => {
    if (!action || !canAct || asked.current) return;
    asked.current = true;
    if (action === 'accept' && locked) return void router.push('/verification');
    // After the push animation, or the sheet opens against a moving screen.
    const timer = setTimeout(() => (action === 'accept' ? acceptSheet : declineSheet).current?.expand(), 350);
    return () => clearTimeout(timer);
  }, [action, canAct, locked, router]);

  /** `leave`: the request is answered, so the chat takes this screen's place. */
  async function openChat(leave = false) {
    if (!otherId) return;
    setBusy(true);
    const res = await endpoints.createConversation<{ conversation: { id: string } }>({ other_user_id: otherId });
    setBusy(false);
    const chat = res.data?.conversation?.id;
    const to = { pathname: '/conversations/[id]' as const, params: { id: chat ?? '', name: otherName ?? '' } };
    if (chat) return leave ? router.replace(to) : router.push(to);
    if (leave) router.replace('/messages');
    else setActionError(res.error ?? 'Could not open the chat.');
  }

  const page = collab?.other_username;
  const openProfile = page ? () => router.push(other?.role === 'business_owner'
    ? { pathname: '/business/[username]', params: { username: page } }
    : { pathname: '/creator/[username]', params: { username: page, name: otherName ?? '' } }) : undefined;

  async function setStatus(status: 'accepted' | 'declined' | 'pending' | 'on_hold' | 'cancelled') {
    setBusy(true);
    setActionError(null);

    const res = await endpoints.updateCollabStatus(id, status);
    setBusy(false);
    acceptSheet.current?.close();
    declineSheet.current?.close();

    if (!res.ok) {
      setActionError(res.error);
      return;
    }
    // A creator's answer can earn stars; a polite no counts the same.
    if (isIncoming) void refreshLevelUp();

    // Accepting opens a conversation — the deal gets negotiated there before
    // anyone commits to a project. Take the user straight to it.
    if (status === 'accepted') {
      void maybeAskForPush('request_accepted');
      await openChat(true);
    }
    else refresh();
  }

  return (
    <View style={{ flex: 1, backgroundColor: t.color.surfaceCard }}>
      <ScreenScroll refreshing={refreshing} onRefresh={refresh}>
        {loading ? (
          <SkeletonCard />
        ) : error ? (
          <ErrorState message={error} onRetry={refresh} />
        ) : collab ? (
          <>
            <ArtBanner art={PROJECT_ART[lookForProject(title ?? body, collab.id).glyph]} />

            <View style={{ gap: t.spacing.md, marginTop: t.spacing.sm }}>
              <Pressable
                onPress={openProfile}
                disabled={!openProfile}
                accessibilityRole={openProfile ? 'button' : undefined}
                accessibilityLabel={openProfile ? `See ${otherName ?? 'their'} profile` : undefined}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, opacity: pressed ? 0.6 : 1 })}
              >
                <PersonAvatar id={otherId} role={other?.role} username={page} name={otherName} size={40} />
                <View style={{ flexShrink: 1 }}>
                  <Txt variant="bodyStrong" numberOfLines={1}>{otherName ?? 'Someone'}</Txt>
                  {openProfile ? <Txt variant="footnote" style={{ fontWeight: '600', color: t.color.brand }}>View profile</Txt> : null}
                </View>
                {isHeld ? <Badge label="On hold" tone="neutral" /> : null}
                {unverifiedSender ? <Badge label="Not verified yet" tone="neutral" /> : null}
                {openProfile ? <ChevronRight size={18} color={t.color.contentMuted} /> : null}
              </Pressable>
              <View style={{ gap: 4 }}>
                <Txt variant="title1">{title ?? 'Collaboration request'}</Txt>
                <Txt variant="footnote" tone="muted">
                  {isIncoming ? 'Received' : 'Sent'} {timeAgo(collab.created_at)}
                </Txt>
              </View>
            </View>

            <FactList
              rows={[
                { label: isIncoming ? 'Offer' : 'Your offer', value: collab.budget ? formatCurrency(collab.budget) : 'Open budget' },
                { label: isIncoming ? 'From' : 'To', value: other?.role === 'business_owner' ? 'Brand' : 'Creator' },
                { label: 'Date', value: formatDate(collab.created_at) },
                { label: 'Status', value: STATUS_LABEL[collab.status] ?? collab.status },
              ]}
            />

            {body ? (
              <View style={[{ backgroundColor: t.color.surfaceCard, borderRadius: 24, padding: 18, gap: 6 }, t.shadows.card]}>
                <Txt variant="footnote" tone="muted">
                  {isIncoming ? 'Their message' : 'Your message'}
                </Txt>
                <Txt variant="body" tone="soft">
                  {body}
                </Txt>
              </View>
            ) : null}

            {actionError ? (
              <Card style={{ backgroundColor: t.color.dangerSoft, borderColor: t.color.danger }}>
                <Txt variant="footnote" tone="danger">
                  {actionError}
                </Txt>
              </Card>
            ) : null}

            {/* Report or block whoever this request is with (App Store 1.2). */}
            {otherId ? <ReportLink name={otherName ?? 'this person'} onPress={() => reportSheet.current?.expand()} /> : null}
          </>
        ) : null}
      </ScreenScroll>

      {canAct ? (
        <StickyFooter>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button label="Decline" variant="secondary" style={{ flex: 1 }} onPress={() => declineSheet.current?.expand()} />
            <Button label={locked ? 'Verify to accept' : 'Accept'} variant="brand" style={{ flex: 1.4 }} onPress={() => (locked ? router.push('/verification') : acceptSheet.current?.expand())} />
          </View>
          <Button
            label={isHeld ? 'Take off hold' : 'Put on hold'}
            variant="ghost"
            size="md"
            onPress={() => setStatus(isHeld ? 'pending' : 'on_hold')}
            loading={busy}
          />
        </StickyFooter>
      ) : collab?.status === 'accepted' ? (
        <StickyFooter>
          <Button label="Open the chat" variant="brand" onPress={() => void openChat()} loading={busy} />
        </StickyFooter>
      ) : canReopen ? (
        <StickyFooter>
          <Button label="Changed your mind? Reopen" onPress={() => setStatus('pending')} loading={busy} />
        </StickyFooter>
      ) : null}

      {collab && otherId ? (
        <ReportSheet
          sheetRef={reportSheet}
          reportedId={otherId}
          reportedName={otherName ?? 'this person'}
          context={{ kind: 'request', requestId: collab.id }}
        />
      ) : null}

      <Sheet ref={acceptSheet} title="Accept this request?">
        <Txt variant="body" tone="soft">
          Accepting opens a conversation with {otherName ?? 'them'}. You'll agree the scope,
          deliverables and price there — nothing is committed until you both approve a project.
        </Txt>
        <Button label="Accept" variant="brand" onPress={() => setStatus('accepted')} loading={busy} />
      </Sheet>

      <Sheet ref={declineSheet} title="Decline this request?">
        <Txt variant="body" tone="soft">
          They'll see that you passed. You can reopen it yourself later if you change your mind.
        </Txt>
        <Button label="Decline" variant="danger" onPress={() => setStatus('declined')} loading={busy} />
      </Sheet>
    </View>
  );
}
