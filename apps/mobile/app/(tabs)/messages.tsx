/**
 * Messages — an inbox, in the shape every phone already taught its owner.
 *
 * ── WHAT THE ROWS OWE YOU ─────────────────────────────────────────────
 *
 * Who, what they last said, when, whether it is your turn, and how much of it
 * there is — in one glance. Three signals carry "your turn", and they are
 * deliberately redundant because peripheral vision only reliably catches one
 * of them at a time:
 *
 *   the card TINTS toward the role accent   — catchable while scrolling past
 *   the text goes heavier and darker        — catchable when skimming names
 *   a counted badge                         — the exact answer, once you look
 *
 * A message you sent is prefixed "You:", so a quiet thread is obviously
 * waiting on them rather than looking like they never replied.
 *
 * ── WHERE THE NUMBERS COME FROM ───────────────────────────────────────
 *
 * The list is /api/conversations. The unread COUNT and the online dot are
 * Stream, via useInboxLive — Postgres holds pre-Stream history only, so it can
 * say who spoke last but never how many are unread, and presence is a
 * websocket fact that no table knows. Both degrade to nothing: when Stream is
 * unconfigured or unreachable the rows keep their names, previews, times and
 * the from-them bolding, and simply carry no badge and no dot.
 *
 * ── GROUPED BY WHAT THE CHAT IS ABOUT ─────────────────────────────────
 *
 * Live projects, then requests and proposals, then finished work, each newest
 * first. The switch under the search narrows it to one group. Nothing is ever
 * hidden by the grouping: All shows every chat, and a search looks through all.
 *
 * ── THE HEADER DOES NOT SCROLL ────────────────────────────────────────
 *
 * Title and search sit OUTSIDE `ScreenScroll` rather than in its `header`
 * slot. An inbox is the one screen where you scroll a long way and still want
 * to search from where you are, and a search field that has to be scrolled
 * back to is a search field people stop using.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, View, type ImageSourcePropType } from 'react-native';
import { Image } from 'expo-image';
import { ProjectIcon } from '@/components/project-cover';
import { ART } from '@/lib/topic-art';
import { SUPPORT_NAME } from '@influnet/core';
import { SupportChatRow } from '@/components/support-chat-row';
import { HOME_ART } from '@/lib/home-art';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Pin, Search, X } from 'lucide-react-native';
import { VerifyCard } from '@/components/verify-card';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { endpoints } from '@/lib/api';
import { useFetch, invalidateFetchCache } from '@/lib/use-fetch';
import { formatCurrency, formatInboxTime } from '@/lib/format';
import { warmChats } from '@/lib/chat-cache';
import { useInboxLive, type InboxLive } from '@/lib/use-inbox-live';
import {
  toConversationRows,
  type ChatGroup,
  type ConversationRow,
  type RawConversation,
  type RawConversationProject,
  type RawConversationProposal,
} from '@/lib/conversations';
import { useFirstCollab } from '@/lib/first-collab';
import { CollabChatRow } from '@/components/first-collab/card';
import { PersonAvatar } from '@/components/person-avatar';
import { AppHeader } from '@/components/app-header';
import {
  Appear,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  PressableScale,
  Screen,
  ScreenScroll,
  SectionLabel,
  SegmentedControl,
  SkeletonCard,
  Txt,
} from '@/components/ui';

/** Chats per page. Searching looks through all of them. */
const PAGE = 30;
const SEARCH_LIMIT = 500;

type Tab = 'all' | ChatGroup;
const TABS: Tab[] = ['all', 'projects', 'requests', 'finished'];
const GROUPS: { key: ChatGroup; tab: string; title: string; art: ImageSourcePropType; empty: string }[] = [
  { key: 'projects', tab: 'Projects', title: 'In a project', art: HOME_ART.projects, empty: 'No chats about a live project.' },
  { key: 'requests', tab: 'Requests', title: 'Requests and proposals', art: HOME_ART.proposal, empty: 'No deals being discussed.' },
  { key: 'finished', tab: 'Finished', title: 'Finished', art: ART.trophy, empty: 'No finished projects yet.' },
];

export default function MessagesScreen() {
  const t = useTheme();
  const router = useRouter();
  const myUserId = useSession((s) => s.session?.user.id);
  const isCreator = useSession((s) => s.profile?.role) === 'influencer';

  const { state: collab } = useFirstCollab();
  const [opening, setOpening] = useState<number | null>(null);
  const [query, setQuery] = useState('');

  // `from` is the side the new list glides in from: the side that was tapped.
  const [{ tab, from }, setTab] = useState<{ tab: Tab; from: 'below' | 'left' | 'right' }>({ tab: 'all', from: 'below' });
  const pick = (next: Tab) =>
    setTab((now) => ({ tab: next, from: TABS.indexOf(next) > TABS.indexOf(now.tab) ? 'right' : 'left' }));

  // Home's cards open one group. Read once, so coming back later by the tab bar
  // does not jump there again.
  const { show } = useLocalSearchParams<{ show?: string }>();
  useEffect(() => {
    if (!show) return;
    if (TABS.includes(show as Tab)) setTab({ tab: show as Tab, from: 'below' });
    router.setParams({ show: undefined });
  }, [show, router]);

  const [shown, setShown] = useState(PAGE);
  // Once a search has started, keep the full list: dropping back to a page on
  // clearing the box would make chats vanish while you look at them.
  const searched = useRef(false);
  if (query.trim()) searched.current = true;
  const limit = searched.current ? SEARCH_LIMIT : shown;

  const { data, error, loading, refreshing, refresh, revalidate, setData } = useFetch(
    () =>
      endpoints.listConversations<{
        conversations: RawConversation[];
        projects: RawConversationProject[];
        proposals?: RawConversationProposal[];
        has_more?: boolean;
      }>(limit),
    { cacheKey: 'conversations' },
  );

  // A bigger limit is a new question; ask it without blanking the list.
  const asked = useRef(limit);
  useEffect(() => {
    if (asked.current === limit) return;
    asked.current = limit;
    revalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [limit]);

  // Unread counts and presence, straight off the chat socket. Additive: an
  // empty map is the normal state on an environment without Stream.
  const live = useInboxLive();

  // Already newest-first out of toConversationRows. Nothing re-sorts it — an
  // inbox that promotes unread above recent is an inbox where the reply you
  // just got is not where you last saw it.
  const allChats = toConversationRows(data?.conversations, data?.projects, myUserId, data?.proposals);

  // Read the top chats off the disk now, so tapping one paints at once.
  const topIds = allChats.slice(0, 12).map((c) => c.id).join();
  useEffect(() => {
    if (topIds) warmChats(topIds.split(','));
  }, [topIds]);

  // Only projects with no conversation yet. The rest are the same threads
  // `allChats` already lists, and listing a thread twice makes the shorter
  // list feel like different work.
  const chatlessProjects = (data?.projects ?? []).filter(
    (p) => !p.conversation_id && p.partner?.id,
  );

  const q = query.trim().toLowerCase();
  const { chats, projects } = useMemo(() => {
    if (!q) return { chats: allChats, projects: chatlessProjects };
    const match = (...fields: (string | null | undefined)[]) =>
      fields.some((f) => f?.toLowerCase().includes(q));
    return {
      chats: allChats.filter((c) => match(c.name, c.preview, c.projectTitle)),
      projects: chatlessProjects.filter((p) =>
        match(p.title, p.partner?.company_name, p.partner?.name),
      ),
    };
    // allChats/chatlessProjects are derived fresh from `data` each render, so
    // `data` is the real dependency — listing the arrays would defeat the memo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, data]);

  /**
   * Threads with something unread.
   *
   * Prefers Stream's count and falls back to the from-them bit, so the header
   * subtitle says the same thing the rows do on every environment rather than
   * reading zero wherever Stream is off.
   */
  const isUnread = (c: ConversationRow) => (live.get(c.id)?.unread ?? (c.lastFromThem ? 1 : 0)) > 0;
  const unreadCount = allChats.filter(isUnread).length;

  /** Pin / unpin from a long-press. Free caps at 3 — a 402 says so. */
  async function togglePin(row: ConversationRow) {
    const put = (pinned: boolean) => setData((d) => d && { ...d, conversations: d.conversations.map((c) => (c.id === row.id ? { ...c, pinned } : c)) });
    // Straight away: the list asks the server again afterwards.
    put(!row.pinned);
    const res = await endpoints.setConversationPinned(row.id, !row.pinned);
    if (!res.ok) {
      put(!!row.pinned);
      Alert.alert(
        res.status === 402 ? 'Pin limit reached' : 'Could not update',
        res.error ?? 'Please try again.',
      );
      return;
    }
    revalidate();
  }

  function onLongPressRow(row: ConversationRow) {
    Alert.alert(row.name ?? 'Chat', undefined, [
      { text: row.pinned ? 'Unpin' : 'Pin to top', onPress: () => void togglePin(row) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  /** Open a project's chat, creating the conversation if it doesn't exist yet. */
  async function openProject(project: RawConversationProject) {
    const partnerName = project.partner?.company_name || project.partner?.name || 'Chat';

    if (project.conversation_id) {
      router.push({
        pathname: '/conversations/[id]',
        params: { id: project.conversation_id, name: partnerName, role: project.partner?.role ?? '', username: project.partner?.username ?? '' },
      });
      return;
    }

    if (!project.partner?.id) return;
    setOpening(project.project_id);

    const res = await endpoints.createConversation<{ conversation: { id: string } }>({
      other_user_id: project.partner.id,
    });
    setOpening(null);

    if (res.ok && res.data?.conversation?.id) {
      invalidateFetchCache('conversations');
      router.push({
        pathname: '/conversations/[id]',
        params: { id: res.data.conversation.id, name: partnerName, role: project.partner.role ?? '', username: project.partner.username ?? '' },
      });
    }
  }

  const hasAnything = allChats.length > 0 || chatlessProjects.length > 0;
  const openRow = (row: ConversationRow) =>
    router.push({ pathname: '/conversations/[id]', params: { id: row.id, name: row.name ?? 'Chat', role: row.role ?? '', username: row.username ?? '' } });
  // A search ignores the switch: looking for a person should find them.
  const showing: Tab = q ? 'all' : tab;
  const pinned = showing === 'all' && !q ? chats.filter((c) => c.pinned) : [];
  const sections = GROUPS.filter((g) => showing === 'all' || showing === g.key)
    .map((g) => ({ ...g, rows: chats.filter((c) => c.group === g.key && !pinned.includes(c)) }))
    .filter((g) => g.rows.length > 0);
  // Projects nobody has talked in yet belong with the live ones.
  const startable = showing === 'all' || showing === 'projects' ? projects : [];
  let order = 0;
  const noResults = !!q && chats.length === 0 && projects.length === 0;

  return (
    <Screen padded={false} style={{ backgroundColor: t.color.surfaceCard }}>
      {/* Pinned. Outside the scroller on purpose — see the note at the top. */}
      <View style={{ backgroundColor: t.color.surfaceCard }}>
        <AppHeader
          title="Messages"
          subtitle={
            unreadCount > 0
              ? `${unreadCount} unread`
              : isCreator
                ? 'Stay in touch with brands'
                : 'Chats with creators'
          }
        />

        {hasAnything ? (
          <View style={{ paddingHorizontal: t.spacing.screen, paddingBottom: t.spacing.md, gap: t.spacing.md }}>
            <Field
              value={query}
              onChangeText={setQuery}
              placeholder="Search conversations"
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              left={<Search size={17} color={t.color.contentMuted} />}
              right={
                query ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Clear search"
                    hitSlop={10}
                    onPress={() => setQuery('')}
                  >
                    <X size={17} color={t.color.contentMuted} />
                  </Pressable>
                ) : undefined
              }
            />
            {q ? null : (
              <SegmentedControl<Tab>
                segments={[
                  { value: 'all', label: 'All' },
                  ...GROUPS.map((g) => ({ value: g.key, label: g.tab, dot: allChats.some((c) => c.group === g.key && isUnread(c)) })),
                ]}
                value={tab}
                onChange={pick}
              />
            )}
          </View>
        ) : null}
      </View>

      <ScreenScroll
        refreshing={refreshing}
        onRefresh={refresh}
        centerShort={!loading && !error && !hasAnything && !collab?.collab}
      >
        {query.trim() ? null : <VerifyCard on="messages" />}
        {/* Its own pink card, never one of the chats: help is always in the same place. */}
        {!q || SUPPORT_NAME.toLowerCase().includes(q) ? <SupportChatRow /> : null}
        {query.trim() ? null : <CollabChatRow state={collab} />}
        {loading ? (
          <>
            <SkeletonCard />
            <SkeletonCard />
          </>
        ) : error ? (
          <ErrorState message={error} onRetry={refresh} />
        ) : !hasAnything ? collab?.collab ? null : (
          <EmptyState
            art={ART.chat}
            title="No conversations yet"
            body={isCreator ? 'Accept a request from a brand and your chat opens here. That is where you agree the terms.' : "When a creator accepts your request, your chat opens here. That is where you agree the terms."}
          />
        ) : (
          <>
            {noResults ? (
              <Card>
                <Txt variant="footnote" tone="muted" center>
                  Nothing matches “{query.trim()}”.
                </Txt>
              </Card>
            ) : null}

            {/* A new key per tab, so the list glides in when the switch moves. */}
            <View key={q ? 'search' : tab} style={{ gap: t.spacing.md }}>
              {pinned.length > 0 ? (
                <Appear index={order++} from={from} distance={28}>
                  <SectionLabel>Pinned</SectionLabel>
                  {pinned.map((row) => (
                    <ConversationCard key={row.id} row={row} live={live} onPress={() => openRow(row)} onLongPress={() => onLongPressRow(row)} />
                  ))}
                </Appear>
              ) : null}
              {sections.map((g) => (
                <Appear key={g.key} index={order++} from={from} distance={28}>
                  {/* One group on its own is already named by the switch. */}
                  {showing === 'all' ? (
                    <View accessibilityRole="header" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 6, paddingBottom: 4 }}>
                      <Image source={g.art} contentFit="contain" accessible={false} style={{ width: 34, height: 34 }} />
                      <Txt variant="title3">{g.title}</Txt>
                      <Txt variant="footnote" tone="muted">{g.rows.length}</Txt>
                    </View>
                  ) : null}
                  {g.rows.map((row) => (
                    <ConversationCard key={row.id} row={row} live={live} onPress={() => openRow(row)} onLongPress={() => onLongPressRow(row)} />
                  ))}
                </Appear>
              ))}
              {showing !== 'all' && sections.length === 0 && startable.length === 0 ? (
                <Appear from={from} distance={28}>
                  <Txt variant="callout" tone="muted" center style={{ paddingVertical: t.spacing['3xl'] }}>
                    {GROUPS.find((g) => g.key === showing)?.empty}
                  </Txt>
                </Appear>
              ) : null}
            </View>

            {data?.has_more && !q ? (
              <Button
                label="Show older chats"
                variant="ghost"
                onPress={() => setShown((n) => Math.min(n + PAGE, SEARCH_LIMIT))}
              />
            ) : null}

            {/* Projects with nobody talking in them yet. A different action —
                these CREATE a conversation rather than opening one — so they
                are named as such rather than mixed into the list above. */}
            {startable.length > 0 ? (
              <>
                <SectionLabel>Project chats not started</SectionLabel>
                {startable.map((p) => (
                  <PressableScale
                    key={p.project_id}
                    onPress={() => openProject(p)}
                    accessibilityRole="button"
                    accessibilityLabel={`Start a chat about ${p.title}`}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 7 }}>
                      <ProjectIcon title={p.title} seed={String(p.project_id)} size={56} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Txt variant="bodyStrong" numberOfLines={1}>
                          {p.partner?.company_name || p.partner?.name || 'Partner'}
                        </Txt>
                        <Txt variant="footnote" tone="muted" numberOfLines={1}>
                          {opening === p.project_id ? 'Opening…' : p.title}
                        </Txt>
                      </View>
                    </View>
                  </PressableScale>
                ))}
              </>
            ) : null}

            {/* Always last, always present. "Who else could I be talking to"
                is a live question at any list length. */}
            <SectionLabel>Start a new chat</SectionLabel>
            {/* A creator has no creator to look up — the card already told them
                a conversation starts from a brand's request, and now it goes
                there instead of to a lookup screen they cannot use. */}
            <PressableScale
              onPress={() => router.push(isCreator ? '/requests' : '/search')}
              accessibilityRole="button"
              accessibilityLabel={isCreator ? 'See your requests' : 'Find a creator'}
            >
              <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: t.color.surfaceCard, borderRadius: 26, padding: 14, paddingRight: 20 }, t.shadows.card]}>
                <Image source={ART.chat} contentFit="contain" accessible={false} style={{ width: 64, height: 64 }} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Txt variant="bodyStrong">{isCreator ? 'See your requests' : 'Find a creator'}</Txt>
                  <Txt variant="footnote" tone="soft">
                    {isCreator ? 'Accept one and a chat opens with the brand.' : 'Send a request to start a chat.'}
                  </Txt>
                </View>
              </View>
            </PressableScale>
          </>
        )}
      </ScreenScroll>
    </Screen>
  );
}

/**
 * One conversation: a plain row on the page. Unread is said three ways that do
 * not need a box: a darker preview, a bolder name and the count.
 */
function ConversationCard({
  row,
  live,
  onPress,
  onLongPress,
}: {
  row: ConversationRow;
  live: InboxLive;
  onPress: () => void;
  onLongPress?: () => void;
}) {
  const t = useTheme();

  const state = live.get(row.id);
  // Stream's count where we have it; the from-them bit where we don't. The
  // fallback drives the tint but shows no number, because "some" is what that
  // bit means and rendering it as "1" would be a figure we cannot support.
  const unreadCount = state?.unread ?? 0;
  const unread = unreadCount > 0 || (state === undefined && row.lastFromThem);

  // The deal's own line under the message: what this chat is about.
  const terms = row.proposal ? `Proposal${row.proposal.budget != null ? ` for ${formatCurrency(row.proposal.budget)}` : ''}` : null;
  const about = terms
    ? row.proposal!.fromMe ? `${terms}, waiting for them` : `${terms}, waiting for you`
    : row.preview ? row.projectTitle : null;

  const preview = row.preview
    ? `${row.lastFromThem ? '' : 'You: '}${row.preview}`
    : row.projectTitle
      ? `About ${row.projectTitle}`
      : 'No messages yet';

  return (
    <PressableScale
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={300}
      accessibilityRole="button"
      accessibilityLabel={`${row.name ?? 'Chat'}${row.pinned ? ', pinned' : ''}${
        unreadCount > 0 ? `, ${unreadCount} unread` : unread ? ', unread' : ''
      }. ${preview}. ${about ?? ''}`}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 14,
          paddingVertical: 7,
        }}
      >
        <View>
          {/* Seeded on the user id so this person is this colour everywhere. */}
          <PersonAvatar id={row.otherUserId} role={row.role} username={row.username} name={row.name} size={56} />
          {state?.online ? (
            <View
              style={{
                position: 'absolute',
                right: 0,
                bottom: 0,
                width: 13,
                height: 13,
                borderRadius: 7,
                backgroundColor: t.color.brand2,
                // Ringed in the card's own colour so it reads as a cut-out
                // rather than as a sticker floating over the avatar.
                borderWidth: 2.5,
                borderColor: t.color.surfaceCard,
              }}
            />
          ) : null}
        </View>

        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: t.spacing.sm }}>
            <Txt
              variant="bodyStrong"
              numberOfLines={1}
              style={{ flex: 1, fontWeight: unread ? '700' : '600' }}
            >
              {row.name ?? 'Chat'}
            </Txt>
            {row.pinned ? (
              <Pin size={12} color={t.color.contentMuted} fill={t.color.contentMuted} />
            ) : null}
            <Txt
              variant="caption"
              style={{
                color: unread ? t.color.brand : t.color.contentMuted,
                fontWeight: unread ? '700' : '500',
              }}
            >
              {formatInboxTime(row.lastMessageAt ?? row.updated_at)}
            </Txt>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
            <Txt
              variant="footnote"
              numberOfLines={1}
              style={{
                flex: 1,
                color: unread ? t.color.content : t.color.contentMuted,
                fontWeight: unread ? '600' : '400',
              }}
            >
              {preview}
            </Txt>

            {unreadCount > 0 ? (
              <View
                style={{
                  minWidth: 21,
                  height: 21,
                  paddingHorizontal: 6,
                  borderRadius: 11,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: t.color.brand,
                }}
              >
                <Txt
                  variant="caption"
                  style={{ color: t.color.white, fontSize: 11, fontWeight: '700' }}
                >
                  {unreadCount > 99 ? '99+' : unreadCount}
                </Txt>
              </View>
            ) : null}
          </View>

          {about ? (
            <Txt variant="caption" numberOfLines={1} style={{ color: row.proposal && !row.proposal.fromMe ? t.color.brand : t.color.contentMuted }}>
              {about}
            </Txt>
          ) : null}
        </View>
      </View>
    </PressableScale>
  );
}
