/**
 * The notification center.
 *
 * Each row is an object that says what kind of thing happened, a bold line for
 * what it was, and the time. New rows are bold with a pink dot; a new request
 * carries its own View button. Rows are split into Today and Earlier.
 *
 * Every row goes to the exact place, not the general area: `notificationHref()`
 * reads the row's type as well as its stored link.
 *
 * Two tabs (packages/core/src/inbox.ts): Primary is people, and it opens with
 * the way into Requests (chats have their own tab); Secondary is what Influnet
 * itself says, and for creators it opens with who viewed their profile.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, View, type ImageSourcePropType } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { countsAsUpdate, inboxBucket, type InboxBucket } from '@influnet/core';
import { useOpenHref } from '@/lib/open-href';
import { useTheme } from '@/lib/theme';
import { endpoints } from '@/lib/api';
import { useFetch } from '@/lib/use-fetch';
import { timeAgo } from '@/lib/format';
import { notificationHref } from '@/lib/notification-link';
import { notificationArt } from '@/lib/notification-kind';
import { ART, TILE_BG } from '@/lib/topic-art';
import { useNotificationSummary } from '@/lib/notification-summary';
import { useSession } from '@/lib/session';
import { EmptyState, ErrorState, ScreenScroll, SegmentedControl, SkeletonCard, Txt } from '@/components/ui';
import type { ApiResult } from '@influnet/api';

/** Businesses have no viewers list; skip the request rather than collect a 403. */
const NO_VIEWERS: ApiResult<ViewerSummary> = { ok: true, status: 204, data: null, error: null } as ApiResult<ViewerSummary>;

interface Notification {
  id: string;
  type: string;
  title: string | null;
  body: string | null;
  read_at: string | null;
  created_at: string;
  link: string | null;
}

interface ViewerSummary {
  total: number;
  thisWeek?: number;
}

export default function NotificationsScreen() {
  const t = useTheme();
  const router = useRouter();
  const openHref = useOpenHref();
  const isCreator = useSession((s) => s.profile?.role) === 'influencer';

  // /api/notifications returns the rows as a bare array, not an envelope.
  // Accept either so a later route change to { notifications } can't silently
  // empty this screen again.
  const { data, error, loading, refreshing, refresh } = useFetch(() =>
    endpoints.listNotifications<Notification[] | { notifications: Notification[] }>(), { cacheKey: 'notifications' }
  );
  const notifications = useMemo(() => (Array.isArray(data) ? data : (data?.notifications ?? [])), [data]);

  const viewers = useFetch<ViewerSummary>(
    useCallback(
      () => (isCreator ? endpoints.profileViewers<ViewerSummary>() : Promise.resolve(NO_VIEWERS)),
      [isCreator],
    ),
    { cacheKey: isCreator ? 'profile-viewers' : undefined },
  );

  const [tab, setTab] = useState<InboxBucket>('primary');
  const summary = useNotificationSummary((s) => s.summary);

  // Seeing a tab is the read receipt — no separate "mark all" chore.
  // Rows keep their unread look until the next refresh, so what was new when
  // you opened the screen still reads as new while you're on it.
  useEffect(() => {
    const unread = notifications.filter((n) => !n.read_at && inboxBucket(n.type) === tab).map((n) => n.id);
    if (!unread.length) return;
    // The route's schema is { action, notificationIds } and `action` is
    // required — the old `{ ids }` body failed validation with a 400 every
    // time, so nothing was ever marked read and the unread count only grew.
    void endpoints
      .markNotificationsRead({ action: 'mark_read', notificationIds: unread })
      .then(() => useNotificationSummary.getState().refresh());
  }, [notifications, tab]);

  // Chats have their own tab, so their notices are not repeated here.
  const shown = notifications.filter((n) => n.type !== 'message' && inboxBucket(n.type) === tab);
  const isToday = (n: Notification) => new Date(n.created_at).toDateString() === new Date().toDateString();
  const today = shown.filter(isToday);
  const earlier = shown.filter((n) => !isToday(n));
  const unreadIn = (b: InboxBucket) =>
    notifications.filter((n) => !n.read_at && countsAsUpdate(n.type) && inboxBucket(n.type) === b).length;
  const requests = summary?.pending_requests_count ?? 0;
  const viewerTotal = viewers.data?.total ?? 0;
  const viewerWeek = viewers.data?.thisWeek;

  const renderRow = (n: Notification, i: number) => {
    const href = notificationHref(n);
    const unread = !n.read_at;
    // The request is the one row with something to answer, so it alone gets a button.
    const ask = n.type === 'collab_request' && !!href && unread;
    return (
      <Pressable
        key={n.id}
        disabled={!href}
        onPress={href ? () => openHref(href) : undefined}
        accessibilityRole={href ? 'button' : undefined}
        accessibilityLabel={`${unread ? 'New. ' : ''}${n.title ?? 'Update'}${n.body ? `. ${n.body}` : ''}`}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 14,
          paddingVertical: 15,
          borderTopWidth: i ? 1 : 0,
          borderTopColor: t.color.hairline,
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <View style={{ width: 54, height: 54, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: TILE_BG }}>
          <Image source={notificationArt(n.type, n.title)} contentFit="contain" accessible={false} style={{ width: 38, height: 38 }} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Txt style={{ fontSize: 15.5, lineHeight: 21, fontWeight: unread ? '700' : '500' }} numberOfLines={2}>
            {n.title ?? 'Update'}
          </Txt>
          {n.body ? (
            <Txt variant="footnote" tone="muted" numberOfLines={2}>
              {n.body}
            </Txt>
          ) : null}
          <Txt variant="caption" tone="muted">{timeAgo(n.created_at)}</Txt>
        </View>
        {ask ? (
          <View style={{ height: 38, paddingHorizontal: 18, borderRadius: 19, backgroundColor: t.color.content, justifyContent: 'center' }}>
            <Txt style={{ fontSize: 13.5, lineHeight: 18, fontWeight: '700', color: t.color.white }}>View</Txt>
          </View>
        ) : unread ? (
          <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: t.color.brand }} />
        ) : null}
      </Pressable>
    );
  };

  const door = (art: ImageSourcePropType, title: string, body: string, count: number, onPress: () => void) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${body}`}
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 14,
          padding: 14,
          paddingRight: 18,
          borderRadius: 26,
          backgroundColor: t.color.surfaceCard,
          opacity: pressed ? 0.7 : 1,
        },
        t.shadows.card,
      ]}
    >
      <Image source={art} contentFit="contain" accessible={false} style={{ width: 54, height: 54 }} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Txt variant="title3">{title}</Txt>
        <Txt variant="footnote" tone="muted" numberOfLines={2}>{body}</Txt>
      </View>
      {count > 0 ? (
        <View style={{ minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 7, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.brand }}>
          <Txt style={{ fontSize: 12, lineHeight: 15, fontWeight: '800', color: t.color.white }}>{count > 99 ? '99+' : count}</Txt>
        </View>
      ) : null}
      <ChevronRight size={18} color={t.color.contentMuted} />
    </Pressable>
  );

  const section = (label: string, rows: Notification[]) =>
    rows.length ? (
      <View>
        <Txt variant="footnote" tone="muted" style={{ fontWeight: '600' }}>
          {label}
        </Txt>
        {rows.map(renderRow)}
      </View>
    ) : null;

  return (
    <ScreenScroll
      refreshing={refreshing}
      onRefresh={() => {
        refresh();
        viewers.refresh();
      }}
      contentContainerStyle={{ gap: t.spacing.lg }}
    >
      <SegmentedControl<InboxBucket>
        segments={[
          { value: 'primary', label: 'Primary', count: unreadIn('primary') + (isCreator ? requests : 0) },
          { value: 'secondary', label: 'Secondary', count: unreadIn('secondary') },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'primary' ? (
        <View style={{ gap: 6 }}>
          {isCreator
            ? door(ART.plane, 'Requests', requests ? `${requests} waiting for your answer` : 'From brands', requests, () => router.dismissTo('/requests'))
            : door(ART.plane, 'Sent requests', requests ? `${requests} waiting on creators` : 'What you sent to creators', 0, () => router.dismissTo('/requests'))}
        </View>
      ) : null}

      {tab === 'secondary' && isCreator && viewerTotal > 0
        ? door(
            ART.search,
            typeof viewerWeek === 'number' && viewerWeek > 0
              ? `${viewerWeek} ${viewerWeek === 1 ? 'person' : 'people'} viewed your profile this week`
              : `${viewerTotal} ${viewerTotal === 1 ? 'person has' : 'people have'} viewed your profile`,
            "See who's been looking",
            0,
            () => router.push('/profile-viewers'),
          )
        : null}

      {loading ? (
        <>
          <SkeletonCard />
          <SkeletonCard />
        </>
      ) : error ? (
        <ErrorState message={error} onRetry={refresh} />
      ) : shown.length === 0 ? (
        <EmptyState
          art={ART.megaphone}
          title="Nothing new"
          body={tab === 'primary' ? 'Answers to your requests and project updates land here.' : 'Profile views, reminders and news from Influnet land here.'}
        />
      ) : (
        <>
          {section('Today', today)}
          {section('Earlier', earlier)}
        </>
      )}
    </ScreenScroll>
  );
}
