import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Image,
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as Clipboard from 'expo-clipboard';
import {
  BellOff,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  CornerUpLeft,
  FileText,
  Flag,
  Handshake,
  Image as ImageIcon,
  MoreVertical,
  ClipboardPaste,
  Link as LinkIcon,
  Paperclip,
  Trash2,
  UserRound,
  X,
} from 'lucide-react-native';
import { splitRequest } from '@/lib/request-text';
import type { ChatMessage, OutgoingFile } from '@/lib/chat-messages';
import { GONE_NAME, nameFor, profileRoute } from '@/lib/conversations';
import { firstLink } from '@/lib/message-links';
import { useChat } from '@/lib/use-chat';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { endpoints } from '@/lib/api';
import { useNotificationToast } from '@/lib/notification-toast';
import { useDealBrief } from '@/lib/use-deal-brief';
import { PersonAvatar } from '@/components/person-avatar';
import { TermsSheet, type DealTerms } from '@/components/chat/terms-sheet';
import { formatCurrency, formatDayLabel } from '@/lib/format';
import {
  TEXT_SCALE as TEXT_SCALE_PREVIEW,
  TEXT_SIZE_LABEL,
  useChatDisplay,
  type ChatTextSize,
} from '@/lib/use-chat-display';
import { RoundButton } from '@/components/detail-screen';
import { ChatPaper } from '@/components/chat-paper';
import { Composer, copiedImage } from '@/components/chat/composer';
import { MessageBubble, REACTIONS } from '@/components/chat/message-bubble';
import { SwipeToReply } from '@/components/chat/swipe-to-reply';
import { lookForProject } from '@/lib/project-icon';
import { ART, PROJECT_ART, TILE_BG } from '@/lib/topic-art';
import { ChatSignoffCard } from '@/components/chat-signoff-card';
import { dealStateOf, DEAL_STATE_LABEL, flowOf } from '@influnet/core';

/**
 * " · Step 2 of 12", or nothing.
 *
 * Nothing when the backend did not send a stage, and nothing when the stage is
 * one this build does not know — a strip or a counter that cannot place the
 * project must say less, not guess. The denominator comes from the project's
 * own flow: the short flows have four stages, and reporting a finished short
 * project as "step 4 of 12" would be worse than saying nothing at all.
 */
function stageLine(stage: string | null, flowKey: string | null): string {
  if (!stage) return '';
  const flow = flowOf({ flow_key: flowKey });
  const index = flow.stages.indexOf(stage);
  if (index < 0) return '';
  return ` · Step ${index + 1} of ${flow.stages.length}`;
}

import {
  Badge,
  Button,
  Card,
  KeyboardAvoider,
  Sheet,
  Txt,
  VerifiedBadge,
  type SheetRef,
} from '@/components/ui';
import { HIDE_PRO_PURCHASE } from '@/lib/use-upgrade';
import { ReportSheet } from '@/components/report-sheet';
import { maybeAskForPush } from '@/lib/push-prompt';


/**
 * As /api/conversations/[id]/deal actually sends it.
 *
 * There is no `deal` key: the route reports the negotiation as its separate
 * moving parts — a pending `proposal`, a `legacy_pending` project awaiting
 * acceptance, the live `projects`, and a `viewer` block of permissions. Reading
 * a `deal` object meant this card never appeared at all.
 */
interface DealPayload {
  /** The person on the other end — needed to open the Stream channel. */
  other_user_id?: string | null;
  partner?: { id: string; name?: string | null; role?: string | null; slug?: string | null; verified_badge?: boolean | null } | null;
  request?: { id: string; status: string } | null;
  /** Every request between the pair, newest first. */
  requests?: RequestRow[];
  projects?: {
    id: string;
    title: string;
    budget: number | null;
    status: string;
    /** Both absent on an older backend; the banner falls back to a status line. */
    current_stage?: string | null;
    flow_key?: string | null;
    description?: string | null;
    advance_amount?: number | null;
    due_date?: string | null;
    created_at?: string | null;
  }[];
  proposal?: {
    id: string;
    title: string;
    description: string | null;
    budget: number | null;
    proposed_by: string;
    advance_amount?: number | null;
    due_date?: string | null;
    flow_key?: string | null;
    deliverables?: string | null;
    is_barter?: boolean | null;
    barter_details?: string | null;
  } | null;
  legacy_pending?: { id: string; title: string; budget: number | null } | null;
  viewer?: {
    awaiting_me?: boolean;
    can_respond_to_proposal?: boolean;
    can_withdraw_proposal?: boolean;
    /** Terms can go out: they've agreed to talk, nothing pending, no live project. */
    can_propose?: boolean;
  };
}

interface RequestRow {
  id: string;
  from_user_id: string;
  status: string;
  message: string | null;
  budget: number | null;
  created_at: string;
}

/** Photos and files on one message. */
const MAX_FILES = 10;

/** A day separator, a request or a message, flattened into one list for the FlatList. */
type ListItem =
  | { kind: 'separator'; id: string; label: string }
  | { kind: 'request'; id: string; request: RequestRow }
  | { kind: 'message'; id: string; message: ChatMessage };

/**
 * The thread: accepted requests and messages in the order they were sent, with a
 * day-label pill before each calendar day. The request came before the chat it
 * opened, so it reads as the first thing said.
 */
function buildThread(messages: ChatMessage[], requests: RequestRow[]): ListItem[] {
  const entries = [
    ...requests.map((q) => ({ at: q.created_at, item: { kind: 'request', id: `req-${q.id}`, request: q } as ListItem })),
    ...messages.map((m) => ({ at: m.created_at, item: { kind: 'message', id: m.id, message: m } as ListItem })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  const items: ListItem[] = [];
  let lastDay: string | null = null;
  for (const { at, item } of entries) {
    const day = at.slice(0, 10);
    if (day !== lastDay) {
      items.push({ kind: 'separator', id: `sep-${day}`, label: formatDayLabel(at) });
      lastDay = day;
    }
    items.push(item);
  }
  return items;
}

/** What was asked for, in the asker's own words, at the top of the chat it opened. */
/** The request card as something to answer or copy. It lives in our table, not in Stream. */
const asMessage = (r: RequestRow): ChatMessage => ({
  id: `request:${r.id}`, body: r.message ?? '', sender_user_id: r.from_user_id, created_at: r.created_at,
  deleted: false, attachments: [], reactions: [], quoted: null,
});

function RequestBubble({ request, mine, scale, onActions }: { request: RequestRow; mine: boolean; scale: number; onActions: (m: ChatMessage) => void }) {
  const t = useTheme();
  const { title, body } = splitRequest(request.message);
  return (
    <Pressable
      onLongPress={() => onActions(asMessage(request))}
      style={{
        alignSelf: mine ? 'flex-end' : 'flex-start',
        maxWidth: '88%',
        gap: 6,
        padding: 15,
        borderRadius: t.radii.lg,
        borderWidth: 1,
        borderColor: t.color.hairline,
        backgroundColor: t.color.surfaceCard,
      }}
    >
      <Txt variant="caption" tone="brand" style={{ fontWeight: '700' }}>{mine ? 'Your request' : 'Their request'}</Txt>
      {title ? <Txt variant="body" style={{ fontWeight: '700', fontSize: 16 * scale, lineHeight: 23 * scale }}>{title}</Txt> : null}
      {body ? <Txt variant="body" style={{ fontSize: 16 * scale, lineHeight: 23 * scale }}>{body}</Txt> : null}
      {request.budget ? <Txt variant="footnote" tone="soft" style={{ fontWeight: '600' }}>Budget {formatCurrency(request.budget)}</Txt> : null}
    </Pressable>
  );
}

/** What the card renders — folded down from the parts above. */
interface DealSummary {
  status: string;
  budget: number | null;
  deliverables: string | null;
  projectId: string | null;
  /** True when the other side has put something to you. */
  awaitingMe: boolean;
  /**
   * Set only when `proposal` is the live thing on the table — the one case
   * this screen can act on directly (accept / decline / withdraw). Legacy
   * pending projects and live projects are informational only here.
   */
  proposalId: string | null;
  canRespond: boolean;
  canWithdraw: boolean;
  /** True when this side may put fresh terms on the table. */
  canPropose: boolean;
  /** propose_project() hangs the proposal off the collab request, so it's required. */
  collabRequestId: string | null;
  /**
   * Set only when there is live work. These are what turn the bar at the top
   * of the thread from a status line into the project itself — the thing the
   * conversation is actually about, pinned where it is always readable.
   */
  projectTitle: string | null;
  currentStage: string | null;
  flowKey: string | null;
  /** Every term on the table (or agreed), so the sheet is never a blank card. */
  terms: DealTerms | null;
  /** True when the project is finished or cancelled — shown as a settled record. */
  settled: boolean;
}

/**
 * Pick the one thing worth saying about this collaboration right now, most
 * urgent first: terms on the table beat work in progress beats small talk.
 */
function summariseDeal(payload: DealPayload | null): DealSummary | null {
  if (!payload) return null;
  const awaitingMe = !!payload.viewer?.awaiting_me;
  const canPropose = !!payload.viewer?.can_propose;
  const collabRequestId = payload.request?.id ?? null;

  if (payload.proposal) {
    return {
      status: awaitingMe ? 'Terms proposed to you' : 'Terms sent — awaiting reply',
      budget: payload.proposal.budget,
      deliverables: payload.proposal.description,
      projectId: null,
      awaitingMe,
      proposalId: payload.proposal.id,
      canRespond: !!payload.viewer?.can_respond_to_proposal,
      canWithdraw: !!payload.viewer?.can_withdraw_proposal,
      canPropose,
      collabRequestId,
      projectTitle: null,
      currentStage: null,
      flowKey: null,
      settled: false,
      terms: {
        title: payload.proposal.title,
        description: payload.proposal.description ?? null,
        budget: payload.proposal.budget ?? null,
        advance: payload.proposal.advance_amount ?? null,
        dueDate: payload.proposal.due_date ?? null,
        flowKey: payload.proposal.flow_key ?? 'full',
        deliverables: payload.proposal.deliverables ?? null,
        isBarter: !!payload.proposal.is_barter,
        barterDetails: payload.proposal.barter_details ?? null,
      },
    };
  }

  if (payload.legacy_pending) {
    return {
      status: awaitingMe ? 'Project awaiting your approval' : 'Project awaiting approval',
      budget: payload.legacy_pending.budget,
      deliverables: payload.legacy_pending.title,
      projectId: null,
      awaitingMe,
      proposalId: null,
      canRespond: false,
      canWithdraw: false,
      canPropose,
      collabRequestId,
      projectTitle: null,
      currentStage: null,
      flowKey: null,
      settled: false,
      terms: null,
    };
  }

  // `payload.projects` is every non-pending_acceptance project between this
  // pair, NEWEST FIRST — it can hold more than one once a finished project
  // is followed by a new one. Picking [0] blindly meant a just-completed or
  // cancelled project (the newest row) shadowed an OLDER project that was
  // still genuinely active: the pinned card read "Project in progress" for
  // a project that had already finished, and tapping it opened that wrong
  // project instead of the one actually being worked. An open project — if
  // one exists — is always the one worth pinning here.
  const live =
    payload.projects?.find((p) => p.status !== 'completed' && p.status !== 'cancelled') ??
    payload.projects?.[0];
  if (live) {
    return {
      // Reflects the actual row instead of asserting "in progress" for
      // whatever this happened to be — the same status→label mapping the
      // Projects tab uses (dealStateOf), so a completed or cancelled project
      // surfaced here (no open one exists) reads accurately rather than as
      // live work.
      status: DEAL_STATE_LABEL[dealStateOf(live.status)],
      budget: live.budget,
      deliverables: live.title,
      projectId: live.id,
      awaitingMe: false,
      proposalId: null,
      canRespond: false,
      canWithdraw: false,
      canPropose,
      collabRequestId,
      projectTitle: live.title,
      currentStage: live.current_stage ?? null,
      flowKey: live.flow_key ?? null,
      settled: live.status === 'completed' || live.status === 'cancelled',
      terms: {
        title: live.title,
        description: live.description ?? null,
        budget: live.budget,
        advance: live.advance_amount ?? null,
        dueDate: live.due_date ?? null,
        flowKey: live.flow_key ?? 'full',
        deliverables: null,
        isBarter: false,
        barterDetails: null,
      },
    };
  }

  if (payload.request?.status === 'accepted') {
    return {
      status: 'Talking — no terms yet',
      budget: null,
      deliverables: null,
      projectId: null,
      awaitingMe: false,
      proposalId: null,
      canRespond: false,
      canWithdraw: false,
      canPropose,
      collabRequestId,
      projectTitle: null,
      currentStage: null,
      flowKey: null,
      settled: false,
      terms: null,
    };
  }

  return null;
}

const FLOW_LABEL: Record<string, string> = {
  full: 'Full 12-stage pipeline',
  short_pay_after: 'Quick · deliver first, then pay',
  short_pay_before: 'Quick · pay first (advance), then deliver',
};

function TermRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 16 }}>
      <Txt variant="footnote" tone="muted">
        {label}
      </Txt>
      <Txt variant="footnote" style={{ flexShrink: 1, textAlign: 'right' }}>
        {value}
      </Txt>
    </View>
  );
}

function TermBlock({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ gap: 4 }}>
      <Txt variant="footnote" tone="muted">
        {label}
      </Txt>
      <Txt variant="callout" tone="soft">
        {value}
      </Txt>
    </View>
  );
}

function ActionRow({ icon: Icon, label, onPress, danger, first }: { icon: typeof Copy; label: string; onPress: () => void; danger?: boolean; first?: boolean }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 54, borderTopWidth: first ? 0 : 1, borderTopColor: t.color.hairline, opacity: pressed ? 0.5 : 1 })}
    >
      <Icon size={20} color={danger ? t.color.danger : t.color.content} />
      <Txt variant="body" style={{ fontWeight: '600', color: danger ? t.color.danger : t.color.content }}>{label}</Txt>
    </Pressable>
  );
}

/** A new conversation is a new screen, even if the router reuses this one. */
export default function ConversationRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ConversationScreen key={id} />;
}

function ConversationScreen() {
  const t = useTheme();
  const router = useRouter();
  const displaySheet = useRef<SheetRef>(null);
  // Report / block the other person, from the ⋮ menu (App Store 1.2, Google
  // UGC policy): a chat is where abuse actually arrives, so it can't live only
  // on the profile screen.
  const reportSheet = useRef<SheetRef>(null);
  const insets = useSafeAreaInsets();
  const { id, name, ...from } = useLocalSearchParams<{ id: string; name?: string; role?: string; username?: string }>();
  const me = useSession((s) => s.profile?.id);
  // Per-account, so a shared device does not hand the second person the first
  // person's text size. See lib/use-chat-display.ts.
  const { display, update, scale } = useChatDisplay(me);
  const theirs = display.wallpaper ? t.color.surfaceCard : TILE_BG;

  const listRef = useRef<FlatList<ListItem>>(null);
  const dealSheet = useRef<SheetRef>(null);
  const chat = useChat<DealPayload>(id, me);
  const { messages, load } = chat;
  const deal = useMemo(() => summariseDeal(chat.deal), [chat.deal]);
  const partner = chat.deal?.partner ?? null;
  // The screen that opened this chat may not know the name (a notification
  // doesn't), and some pass the word 'Chat' instead, so the loaded one wins.
  // The other person's account was deleted, which takes them out of the chat.
  const gone = !!chat.deal && !chat.deal.other_user_id;
  // Nobody can open a chat with themselves (the database refuses it), but if one
  // ever turns up it says so and takes no messages.
  const isMe = !!me && partner?.id === me;
  const closed = gone || isMe;
  const title = gone ? GONE_NAME : (isMe && nameFor(partner?.name ?? null, true)) || partner?.name || name || 'Chat';
  // The server's answer first, then what the screen that opened this chat knew.
  const role = partner?.role ?? from.role;
  const slug = partner?.slug ?? from.username;
  const requests = useMemo(
    () => (chat.deal?.requests ?? []).filter((q) => q.status === 'accepted' && q.message?.trim()),
    [chat.deal],
  );
  /** Scrolled up into the history: a new message must not pull the reader down. */
  const [away, setAway] = useState(false);
  const [missed, setMissed] = useState(0);
  const [respondBusy, setRespondBusy] = useState(false);
  const [respondError, setRespondError] = useState<string | null>(null);

  // Sending terms: the step that turns an agreed chat into a real project.
  const termsSheet = useRef<SheetRef>(null);
  // Set while someone edits the other side's terms.
  const [counter, setCounter] = useState<{ proposalId: string; terms: DealTerms } | null>(null);
  const brief = useDealBrief(chat.deal, me);

  // Reply-to and reaction-picker state — both open from a long-press on a
  // bubble, via the same action sheet.
  const actionSheet = useRef<SheetRef>(null);
  const [actionTarget, setActionTarget] = useState<ChatMessage | null>(null);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  /** Reading back to an older message, to learn whether it can take a reaction. */
  const [finding, setFinding] = useState(false);
  const attachSheet = useRef<SheetRef>(null);
  const [files, setFiles] = useState<OutgoingFile[]>([]);
  const [canPaste, setCanPaste] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [viewerUrl, setViewerUrl] = useState<string | null>(null);

  const page = closed ? null : profileRoute(role, slug, partner?.name || name);
  const openProfile = page ? () => router.push(page) : undefined;
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/messages'));

  /** Newest first: the list is drawn from the bottom up, so it opens at the end. */
  const listItems = useMemo(() => buildThread(messages, requests).reverse(), [messages, requests]);

  // Count what arrives while the reader is up in the history.
  const newest = messages[messages.length - 1];
  const lastSeen = useRef(newest?.id);
  useEffect(() => {
    if (!newest || newest.id === lastSeen.current) return;
    lastSeen.current = newest.id;
    if (away && newest.sender_user_id !== me) setMissed((n) => n + 1);
  }, [newest, away, me]);

  const toEnd = useCallback((animated: boolean) => listRef.current?.scrollToOffset({ offset: 0, animated }), []);

  function openTerms(editing: typeof counter = null) {
    setCounter(editing);
    dealSheet.current?.close();
    termsSheet.current?.expand();
  }

  /**
   * Accept, decline, or withdraw the proposal currently on the table — the
   * one deal action the web app had that mobile didn't: this sheet used to
   * just point people at the web app to do it.
   */
  async function respondToProposal(action: 'accept' | 'decline' | 'withdraw') {
    if (!deal?.proposalId) return;
    setRespondBusy(true);
    setRespondError(null);

    const res = await endpoints.respondToDeal<{
      conversions: { used: number; limit: number } | null;
    }>(id, { proposal_id: deal.proposalId, action });
    setRespondBusy(false);

    if (!res.ok) {
      setRespondError(res.error);
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    dealSheet.current?.close();
    if (action === 'accept') void maybeAskForPush('project_started');

    // Positive confirmation of where the brand now stands on the free project
    // cap — the server only fills this in when the caller owns the new project
    // and is on a metered Free plan (see the deal route).
    const conv = action === 'accept' ? res.data?.conversions : null;
    if (conv) {
      const left = conv.limit - conv.used;
      useNotificationToast.getState().push({
        id: `local:conversions:${Date.now()}`,
        type: 'upsell',
        title: 'Project started',
        body:
          left > 0
            ? `You've used ${conv.used} of ${conv.limit} free project conversions — ${left} left.`
            : `You've used all ${conv.limit} free project conversions.${HIDE_PRO_PURCHASE ? '' : ' Upgrade to Pro for unlimited.'}`,
        link: HIDE_PRO_PURCHASE ? null : '/dashboard/billing',
        receivedAt: Date.now(),
      });
    }

    void load();
  }

  function send(body: string) {
    chat.send(body, files, replyTo);
    setFiles([]);
    setReplyTo(null);
    setNotice(null);
    toEnd(false);
  }

  const { react, resend, isLive, locate } = chat;
  const onReact = useCallback((message: ChatMessage, type: string) => {
    void Haptics.selectionAsync();
    void react(message, type).then((ok) => setNotice(ok ? null : "Couldn't add that reaction. Check your connection and try again."));
  }, [react]);

  const openActions = useCallback((message: ChatMessage) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setActionTarget(message);
    actionSheet.current?.expand();
    if (isLive(message) || message.id.startsWith('request:')) return;
    setFinding(true);
    void locate(message).then((real) => {
      setFinding(false);
      if (real) setActionTarget((now) => (now?.id === message.id ? real : now));
    });
  }, [isLive, locate]);

  const startReply = useCallback((message: ChatMessage) => {
    setReplyTo(message);
    actionSheet.current?.close();
    if (isLive(message) || message.id.startsWith('request:')) return;
    void locate(message).then((real) => {
      if (real) setReplyTo((now) => (now?.id === message.id ? real : now));
    });
  }, [isLive, locate]);

  async function copy(text: string) {
    await Clipboard.setStringAsync(text);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    actionSheet.current?.close();
  }

  function confirmDelete(message: ChatMessage) {
    actionSheet.current?.close();
    Alert.alert('Delete this message?', 'It is removed for both of you.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => void chat.remove(message).then((ok) => setNotice(ok ? null : "Couldn't delete that message. Try again.")),
      },
    ]);
  }

  const addFiles = (more: OutgoingFile[]) => setFiles((now) => [...now, ...more].slice(0, MAX_FILES));

  function openAttach() {
    setCanPaste(false);
    // Only asks whether there is a picture, which shows no permission prompt.
    void Clipboard.hasImageAsync().then(setCanPaste, () => {});
    attachSheet.current?.expand();
  }

  async function pasteImage() {
    attachSheet.current?.close();
    const file = await copiedImage();
    if (file) addFiles([file]);
  }

  /** Chosen photos wait above the message box, so a caption can go with them. */
  async function pickImages() {
    attachSheet.current?.close();
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setNotice('Allow photo library access in Settings to send images.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.85,
      allowsMultipleSelection: true,
      selectionLimit: MAX_FILES,
    });
    if (result.canceled) return;
    addFiles(result.assets.map((a, i) => ({
      uri: a.uri,
      name: a.fileName || `photo-${Date.now()}-${i}.jpg`,
      mime: a.mimeType || 'image/jpeg',
      size: a.fileSize ?? undefined,
      image: true,
    })));
  }

  async function pickDocument() {
    attachSheet.current?.close();
    const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
    if (result.canceled || !result.assets[0]) return;
    const a = result.assets[0];
    const mime = a.mimeType || 'application/octet-stream';
    addFiles([{ uri: a.uri, name: a.name, mime, size: a.size ?? undefined, image: mime.startsWith('image/') }]);
  }

  const partnerName = gone ? GONE_NAME : partner?.name || 'Them';
  const { otherRead } = chat;
  const renderItem = useCallback(({ item }: { item: ListItem }) => {
    if (item.kind === 'separator') {
      return (
        <View style={{ alignItems: 'center', paddingVertical: t.spacing.sm }}>
          <View style={{ borderRadius: t.radii.pill, paddingHorizontal: 12, paddingVertical: 4, backgroundColor: theirs }}>
            <Txt variant="caption" tone="soft">{item.label}</Txt>
          </View>
        </View>
      );
    }
    if (item.kind === 'request') {
      return (
        <SwipeToReply disabled={closed} onReply={() => startReply(asMessage(item.request))}>
          <RequestBubble request={item.request} mine={item.request.from_user_id === me} scale={scale} onActions={openActions} />
        </SwipeToReply>
      );
    }
    const message = item.message;
    const mine = message.sender_user_id === me;
    return (
      <SwipeToReply disabled={closed || message.deleted || !!message.status} onReply={() => startReply(message)}>
      <MessageBubble
        message={message}
        mine={mine}
        theirs={theirs}
        scale={scale}
        seen={mine && !!otherRead && Date.parse(message.created_at) <= Date.parse(otherRead)}
        quotedSender={message.quoted?.sender_user_id === me ? 'You' : partnerName}
        onActions={openActions}
        onImage={setViewerUrl}
        onReact={onReact}
        onRetry={resend}
      />
      </SwipeToReply>
    );
  }, [t, theirs, me, scale, otherRead, partnerName, openActions, onReact, resend, startReply, closed]);

  // Nothing agreed yet, so the strip opens the terms themselves, already filled in.
  const fresh = !!deal?.canPropose && !deal.terms;
  const stripTitle = deal?.projectTitle ?? (fresh ? brief?.title || null : null);
  const stripStatus = fresh && brief !== undefined ? 'Review and send' : deal?.status;
  const stripBudget = deal?.budget ?? (fresh ? brief?.budget : null);

  const dealFooter = (
    <>
        {respondError ? (
          <Card style={{ backgroundColor: t.color.dangerSoft, borderColor: t.color.danger }}>
            <Txt variant="footnote" tone="danger">
              {respondError}
            </Txt>
          </Card>
        ) : null}

        {deal?.canRespond ? (
          <View style={{ gap: t.spacing.sm }}>
            <Button
              label="Accept these terms"
              onPress={() => respondToProposal('accept')}
              loading={respondBusy}
            />
            <Button
              label="Edit terms & send back"
              variant="secondary"
              onPress={() => {
                if (deal.proposalId && deal.terms) openTerms({ proposalId: deal.proposalId, terms: deal.terms });
              }}
            />
            <Button
              label="Decline"
              variant="ghost"
              onPress={() => respondToProposal('decline')}
              loading={respondBusy}
            />
          </View>
        ) : deal?.canWithdraw ? (
          <Button
            label="Withdraw these terms"
            variant="secondary"
            onPress={() => respondToProposal('withdraw')}
            loading={respondBusy}
          />
        ) : deal?.canPropose ? (
          <View style={{ gap: t.spacing.sm }}>
            <Txt variant="footnote" tone="muted">
              Agreed the scope in chat? Put it in writing — they accept, and the project opens.
            </Txt>
            <Button
              label="Propose project terms"
              icon={<Handshake size={16} color={t.color.white} />}
              onPress={() => openTerms()}
            />
          </View>
        ) : (
          <Txt variant="footnote" tone="muted">
            {deal?.awaitingMe
              ? 'Terms are waiting on you.'
              : 'Nothing is committed until you both approve a project. Agree the scope here first.'}
          </Txt>
        )}

        {deal?.projectId ? (
          <Button
            label="Open the project"
            onPress={() => {
              dealSheet.current?.close();
              router.push({ pathname: '/projects/[id]', params: { id: deal.projectId! } });
            }}
          />
        ) : null}
    </>
  );

  return (
    <View style={{ flex: 1, backgroundColor: t.color.surfaceCard }}>
      {/* Drawn here, not in the phone's own bar: that one does not pass taps on to
          the name, and the menu beside it stopped answering too (2026-12-28). */}
      <View style={{ paddingTop: insets.top + 6, paddingBottom: 8, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <RoundButton label="Back" onPress={goBack}><ChevronLeft size={22} color={t.color.content} /></RoundButton>
        <Pressable
          onPress={openProfile}
          disabled={!openProfile}
          accessibilityRole={openProfile ? 'button' : 'header'}
          accessibilityLabel={openProfile ? `${title}. View profile` : title}
          style={({ pressed }) => ({ flex: 1, minWidth: 0, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, opacity: pressed ? 0.6 : 1 })}
        >
          <PersonAvatar id={partner?.id} role={role} username={slug} name={title} size={40} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt variant="title3" numberOfLines={1}>{title}</Txt>
            {openProfile || chat.typing || chat.online ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                {openProfile ? <Txt variant="footnote" style={{ fontWeight: '600', color: t.color.brand }}>View profile</Txt> : null}
                {chat.typing || chat.online ? (
                  <Txt variant="caption" tone="soft" numberOfLines={1} style={{ flexShrink: 1, fontWeight: '600' }}>
                    {`${openProfile ? '· ' : ''}${chat.typing ? 'typing…' : 'Online'}`}
                  </Txt>
                ) : null}
              </View>
            ) : null}
          </View>
        </Pressable>
        <RoundButton label="Chat options" onPress={() => displaySheet.current?.expand()}><MoreVertical size={20} color={t.color.content} /></RoundButton>
      </View>
    <KeyboardAvoider>
      {/*
        The deal bar — the web's side panel, compressed to something you can
        always see while you are negotiating. Pinned above the message list, so
        it never scrolls away from a conversation that is entirely about it.

        Two shapes. Once there is a live project it names the WORK: title on
        the first line, state and stage on the second. Before that there is no
        project to name, so it stays the single status line it always was —
        "Terms proposed to you", "Talking — no terms yet" — which is the whole
        truth at that point.
      */}
      {deal && !closed ? (
        <Pressable
          onPress={() => (fresh ? openTerms() : dealSheet.current?.expand())}
          accessibilityRole="button"
          accessibilityLabel={`${stripTitle ?? 'Deal'}. ${stripStatus}. Open deal terms`}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: t.spacing.md,
            marginHorizontal: 16,
            marginTop: 2,
            marginBottom: 8,
            padding: 10,
            paddingRight: 14,
            borderRadius: 22,
            backgroundColor: TILE_BG,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <Image
            source={stripTitle ? PROJECT_ART[lookForProject(stripTitle, deal.projectId ?? deal.collabRequestId ?? id).glyph] : ART.briefcase}
            resizeMode="contain"
            accessible={false}
            style={{ width: 42, height: 42 }}
          />
          <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
            {stripTitle ? (
              <Txt variant="callout" style={{ fontWeight: '700' }} numberOfLines={1}>
                {stripTitle}
              </Txt>
            ) : null}
            {/* Pink only when it is waiting on you. */}
            <Txt variant="footnote" numberOfLines={1} style={{ fontWeight: '600', color: deal.awaitingMe ? t.color.brand : t.color.contentSoft }}>
              {stripStatus}
              {deal.projectTitle ? stageLine(deal.currentStage, deal.flowKey) : ''}
              {stripBudget ? ` · ${formatCurrency(stripBudget)}` : ''}
            </Txt>
          </View>
          <ChevronRight size={17} color={t.color.contentMuted} />
        </Pressable>
      ) : null}

      {notice || chat.error ? (
        <View
          style={{
            paddingHorizontal: t.spacing.screen,
            paddingVertical: t.spacing.sm,
            backgroundColor: t.color.warnSoft,
          }}
        >
          <Txt variant="footnote" tone="warn" center>
            {notice || chat.error}
          </Txt>
        </View>
      ) : null}

      {/* The paper sits under the list, not behind the whole screen: the deal
          bar and the composer are chrome and belong on the app's own surface.
          `flex: 1` on the wrapper is what gives the list its height. */}
      <ChatPaper enabled={display.wallpaper}>
      <FlatList
        ref={listRef}
        data={listItems}
        inverted
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        style={{ backgroundColor: 'transparent' }}
        contentContainerStyle={{ padding: t.spacing.screen, gap: t.spacing.sm }}
        initialNumToRender={16}
        keyboardShouldPersistTaps="handled"
        onEndReached={() => void chat.loadOlder()}
        onEndReachedThreshold={0.6}
        // Reading history stays put when a message arrives; at the end, follow it.
        maintainVisibleContentPosition={{ minIndexForVisible: 1, autoscrollToTopThreshold: 80 }}
        scrollEventThrottle={64}
        onScroll={(e) => {
          const up = e.nativeEvent.contentOffset.y > 320;
          if (up !== away) setAway(up);
          if (!up && missed) setMissed(0);
        }}
      />
      {chat.loading && !listItems.length ? (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={t.color.contentMuted} />
        </View>
      ) : null}
      {away ? (
        <Pressable
          onPress={() => toEnd(true)}
          accessibilityRole="button"
          accessibilityLabel={missed ? `${missed} new. Go to the latest message` : 'Go to the latest message'}
          style={{
            position: 'absolute',
            right: 14,
            bottom: 14,
            width: 42,
            height: 42,
            borderRadius: 21,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: t.color.surfaceCard,
            borderWidth: 1,
            borderColor: t.color.hairline,
          }}
        >
          <ChevronDown size={21} color={t.color.content} />
          {missed ? (
            <View style={{ position: 'absolute', top: -7, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.brand }}>
              <Txt variant="caption" style={{ fontSize: 11, lineHeight: 14, fontWeight: '700', color: t.color.white }}>{missed > 99 ? '99+' : missed}</Txt>
            </View>
          ) : null}
        </Pressable>
      ) : null}
      </ChatPaper>

      {/* The design's in-thread sign-off: shown only while the live project's
          current stage is a sign-off waiting on you. */}
      {deal?.projectId ? <ChatSignoffCard projectId={deal.projectId} me={me} onSigned={() => void load()} /> : null}

      {replyTo ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: t.spacing.sm,
            paddingHorizontal: t.spacing.screen,
            paddingVertical: t.spacing.sm,
            borderTopWidth: 1,
            borderTopColor: t.color.hairline,
            backgroundColor: t.color.surfaceMuted,
          }}
        >
          <CornerUpLeft size={15} color={t.color.brand} />
          <View style={{ flex: 1 }}>
            <Txt variant="caption" style={{ fontWeight: '700', color: t.color.brand }}>
              Replying to {replyTo.sender_user_id === me ? 'yourself' : partner?.name || 'them'}
            </Txt>
            <Txt variant="caption" tone="muted" numberOfLines={1}>
              {replyTo.body || 'Message'}
            </Txt>
          </View>
          <Pressable onPress={() => setReplyTo(null)} hitSlop={8}>
            <X size={16} color={t.color.contentMuted} />
          </Pressable>
        </View>
      ) : null}

      {closed ? (
        <View style={{ paddingHorizontal: t.spacing.screen, paddingTop: t.spacing.md, paddingBottom: insets.bottom + t.spacing.md, borderTopWidth: 1, borderTopColor: t.color.hairline }}>
          <Txt variant="footnote" tone="muted" center>
            {isMe ? 'This is your own account, so you can’t send messages here.' : 'This account was deleted. You can read the chat, but not send messages.'}
          </Txt>
        </View>
      ) : (
      <Composer
        draft={chat.savedDraft}
        replyingTo={replyTo?.id}
        files={files}
        bottom={insets.bottom}
        onDraft={chat.onDraft}
        onFiles={setFiles}
        onAttach={openAttach}
        onSend={send}
      />
      )}

    </KeyboardAvoider>

      {/* Outside the avoider: a sheet lifts itself, and inside it would be
          lifted twice. */}
      <Sheet ref={dealSheet} title="Deal terms" maxHeight={0.75} footer={dealFooter}>
        {/* Ownership trust signal — only meaningful when the other side is a
            creator, i.e. only a business viewer ever sees this. */}
        {partner?.role === 'influencer' ? (
          partner.verified_badge ? (
            <Badge
              label="Verified by Influnet"
              tone="verified"
              icon={<VerifiedBadge size={13} />}
            />
          ) : (
            <Card style={{ gap: 2 }}>
              <Txt variant="footnote" style={{ fontWeight: '700', color: t.color.warn }}>
                Ownership not verified
              </Txt>
              <Txt variant="footnote" style={{ color: t.color.warn }}>
                {partner.name || 'This creator'} hasn&apos;t confirmed they control the
                social accounts on their profile.
              </Txt>
            </Card>
          )
        ) : null}

        <Card style={{ gap: t.spacing.sm }}>
          <TermRow label="Status" value={deal?.status ?? 'Negotiating'} />
          {deal?.terms ? (
            <>
              <TermRow label="Title" value={deal.terms.title} />
              <TermRow label="Type" value={FLOW_LABEL[deal.terms.flowKey] ?? 'Full pipeline'} />
              <TermRow
                label="Budget"
                value={deal.terms.isBarter ? 'Barter' : formatCurrency(deal.terms.budget)}
              />
              {deal.terms.advance ? (
                <TermRow label="Advance" value={formatCurrency(deal.terms.advance)} />
              ) : null}
              {deal.terms.dueDate ? <TermRow label="Delivery date" value={deal.terms.dueDate} /> : null}
              {deal.terms.description ? (
                <TermBlock label="What's involved" value={deal.terms.description} />
              ) : null}
              {deal.terms.deliverables ? (
                <TermBlock label="Deliverables" value={deal.terms.deliverables} />
              ) : null}
              {deal.terms.isBarter && deal.terms.barterDetails ? (
                <TermBlock label="Being exchanged" value={deal.terms.barterDetails} />
              ) : null}
            </>
          ) : (
            <TermRow label="Budget" value={formatCurrency(deal?.budget)} />
          )}
        </Card>
      </Sheet>

      {/*
        Display options. The reason this menu exists is text size: a thread is
        the one screen in this app people read for minutes at a stretch, and
        the size that suits reading is routinely not the size someone wants for
        every button on their phone.
      */}
      <Sheet ref={displaySheet} title="Chat options">
        <View style={{ gap: t.spacing.xl }}>
          {openProfile ? (
            <Pressable
              onPress={() => {
                displaySheet.current?.close();
                openProfile();
              }}
              accessibilityRole="button"
              accessibilityLabel={`View ${title}'s profile`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, paddingVertical: t.spacing.sm }}
            >
              <UserRound size={19} color={t.color.contentSoft} />
              <Txt variant="bodyStrong" style={{ flex: 1, fontSize: 15 }}>View profile</Txt>
              <ChevronRight size={16} color={t.color.contentMuted} />
            </Pressable>
          ) : null}

          <View style={{ gap: t.spacing.sm }}>
            <Txt variant="caption" tone="muted" style={{ textTransform: 'uppercase', letterSpacing: 0.6 }}>
              Text size
            </Txt>
            <View style={{ flexDirection: 'row', gap: t.spacing.sm }}>
              {(['small', 'default', 'large', 'xl'] as ChatTextSize[]).map((size) => {
                const active = display.textSize === size;
                return (
                  <Pressable
                    key={size}
                    onPress={() => update({ textSize: size })}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`Text size ${TEXT_SIZE_LABEL[size]}`}
                    style={{
                      flex: 1,
                      paddingVertical: t.spacing.md,
                      borderRadius: t.radii.md,
                      borderWidth: 1.5,
                      borderColor: active ? t.color.brand : t.color.hairlineStrong,
                      backgroundColor: active ? t.color.brandSoft : 'transparent',
                      alignItems: 'center',
                    }}
                  >
                    {/* Each option is set AT the size it selects, so the
                        control is its own preview and nobody has to apply a
                        setting to find out what it does. */}
                    <Txt
                      style={{
                        fontSize: 15 * TEXT_SCALE_PREVIEW[size],
                        fontWeight: active ? '700' : '500',
                        color: active ? t.color.brand : t.color.contentSoft,
                      }}
                    >
                      {TEXT_SIZE_LABEL[size]}
                    </Txt>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <Pressable
            onPress={() => update({ wallpaper: !display.wallpaper })}
            accessibilityRole="switch"
            accessibilityState={{ checked: display.wallpaper }}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: t.spacing.md,
              paddingVertical: t.spacing.sm,
            }}
          >
            <ImageIcon size={19} color={t.color.contentSoft} />
            <View style={{ flex: 1 }}>
              <Txt variant="bodyStrong" style={{ fontSize: 15 }}>
                Chat wallpaper
              </Txt>
              <Txt variant="caption" tone="muted">
                The patterned paper behind messages
              </Txt>
            </View>
            <View
              style={{
                width: 46,
                height: 27,
                borderRadius: 14,
                padding: 3,
                backgroundColor: display.wallpaper ? t.color.brand : t.color.hairlineStrong,
                alignItems: display.wallpaper ? 'flex-end' : 'flex-start',
              }}
            >
              <View
                style={{ width: 21, height: 21, borderRadius: 11, backgroundColor: t.color.white }}
              />
            </View>
          </Pressable>

          {/* Muting is a notification preference and lives with the others.
              Linked rather than duplicated — two places to mute a chat is two
              places for them to disagree. */}
          <Pressable
            onPress={() => {
              displaySheet.current?.close();
              router.push('/settings');
            }}
            accessibilityRole="button"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: t.spacing.md,
              paddingVertical: t.spacing.sm,
            }}
          >
            <BellOff size={19} color={t.color.contentSoft} />
            <View style={{ flex: 1 }}>
              <Txt variant="bodyStrong" style={{ fontSize: 15 }}>
                Notifications
              </Txt>
              <Txt variant="caption" tone="muted">
                Manage message alerts in Settings
              </Txt>
            </View>
            <ChevronRight size={16} color={t.color.contentMuted} />
          </Pressable>

          {partner?.id ? (
            <Pressable
              onPress={() => {
                displaySheet.current?.close();
                reportSheet.current?.expand();
              }}
              accessibilityRole="button"
              accessibilityLabel={`Report or block ${partner.name || 'this person'}`}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: t.spacing.md,
                paddingVertical: t.spacing.sm,
              }}
            >
              <Flag size={19} color={t.color.danger} />
              <View style={{ flex: 1 }}>
                <Txt variant="bodyStrong" style={{ fontSize: 15, color: t.color.danger }}>
                  Report or block
                </Txt>
                <Txt variant="caption" tone="muted">
                  Tell us about {partner.name || 'this person'}, or stop them contacting you
                </Txt>
              </View>
              <ChevronRight size={16} color={t.color.contentMuted} />
            </Pressable>
          ) : null}
        </View>
      </Sheet>

      {partner?.id ? (
        <ReportSheet
          sheetRef={reportSheet}
          reportedId={partner.id}
          reportedName={partner.name || 'this person'}
          context={{ kind: 'profile' }}
        />
      ) : null}

      <TermsSheet
        sheetRef={termsSheet}
        conversationId={id}
        requestId={deal?.collabRequestId ?? null}
        brief={brief}
        counter={counter}
        partner={partner}
        onSent={() => {
          setCounter(null);
          void load();
        }}
      />

      {/* Long-press on a bubble: react, or reply to it. */}
      <Sheet ref={actionSheet} title={actionTarget?.sender_user_id === me ? 'Your message' : `From ${partnerName}`} onClose={() => setActionTarget(null)}>
        {actionTarget ? (
          <>
            <Txt variant="callout" tone="soft" numberOfLines={2}>
              {actionTarget.body.replace(/\s+/g, ' ').trim() || (actionTarget.attachments[0]?.type === 'image' ? 'Photo' : 'File')}
            </Txt>
            {closed ? null : isLive(actionTarget) ? (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', borderRadius: 30, padding: 6, backgroundColor: TILE_BG }}>
                {REACTIONS.map((r) => {
                  const on = actionTarget.reactions.some((x) => x.type === r.type && x.mine);
                  return (
                    <Pressable
                      key={r.type}
                      accessibilityRole="button"
                      accessibilityLabel={`React ${r.emoji}`}
                      accessibilityState={{ selected: on }}
                      onPress={() => {
                        onReact(actionTarget, r.type);
                        actionSheet.current?.close();
                      }}
                      style={({ pressed }) => ({
                        width: 44,
                        height: 44,
                        borderRadius: 22,
                        alignItems: 'center',
                        justifyContent: 'center',
                        borderWidth: 1.5,
                        borderColor: on ? t.color.brand : 'transparent',
                        backgroundColor: on || pressed ? t.color.surfaceCard : 'transparent',
                      })}
                    >
                      <Txt style={{ fontSize: 25, lineHeight: 32 }}>{r.emoji}</Txt>
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <Txt variant="footnote" tone="muted">
                {finding
                  ? 'Loading reactions…'
                  : actionTarget.id.startsWith('request:')
                    ? 'This is the request that opened the chat. You can reply to it, but not react.'
                    : 'You can reply to this message, but not react to it right now.'}
              </Txt>
            )}
            <View>
              {closed ? null : <ActionRow icon={CornerUpLeft} label="Reply" onPress={() => startReply(actionTarget)} first />}
              {actionTarget.body ? <ActionRow first={closed} icon={Copy} label="Copy text" onPress={() => void copy(actionTarget.body)} /> : null}
              {firstLink(actionTarget.body) ? <ActionRow icon={LinkIcon} label="Copy link" onPress={() => void copy(firstLink(actionTarget.body)!)} /> : null}
              {actionTarget.sender_user_id === me && isLive(actionTarget) ? (
                <ActionRow icon={Trash2} label="Delete for everyone" danger onPress={() => confirmDelete(actionTarget)} />
              ) : null}
            </View>
          </>
        ) : null}
      </Sheet>

      <Sheet ref={attachSheet} title="Send">
        <Button label="Photos" icon={<Paperclip size={16} color={t.color.white} />} onPress={pickImages} />
        {canPaste ? (
          <Button
            label="Paste copied image"
            variant="secondary"
            icon={<ClipboardPaste size={16} color={t.color.brand} />}
            onPress={pasteImage}
          />
        ) : null}
        <Button
          label="Document"
          variant="secondary"
          icon={<FileText size={16} color={t.color.brand} />}
          onPress={pickDocument}
        />
      </Sheet>

      {/* Full-screen image viewer — tap any photo bubble to open, tap anywhere to close. */}
      <Modal visible={!!viewerUrl} transparent animationType="fade" onRequestClose={() => setViewerUrl(null)}>
        <Pressable
          onPress={() => setViewerUrl(null)}
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center' }}
        >
          {viewerUrl ? (
            <Image
              source={{ uri: viewerUrl }}
              style={{ width: '100%', height: '80%' }}
              resizeMode="contain"
            />
          ) : null}
          <Pressable
            onPress={() => setViewerUrl(null)}
            hitSlop={12}
            style={{
              position: 'absolute',
              top: insets.top + t.spacing.md,
              right: t.spacing.screen,
              width: 36,
              height: 36,
              borderRadius: 18,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: 'rgba(255,255,255,0.15)',
            }}
          >
            <X size={20} color="#fff" />
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}
