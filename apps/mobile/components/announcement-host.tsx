/**
 * In-app announcements the admin broadcast (migration 157).
 *
 * `modal`, and anything with a picture, is a card over the screen, shown once.
 * `banner` is a strip under the header until dismissed; it has no room for a
 * picture. `toast` is not handled here — those already arrive as notification
 * rows over Realtime and slide in through <NotificationToastHost />.
 *
 * Asked for on opening, on returning to the app, and when one arrives while the
 * app is open.
 *
 * Rendered once from the root layout. No-ops while signed out.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Megaphone, X } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { Button, Card, Overlay, Txt } from '@/components/ui';
import { endpoints } from '@/lib/api';
import { useAnnouncementCheck } from '@/lib/announcement-check';
import { useNotificationToast } from '@/lib/notification-toast';
import { useHeldForLink } from '@/lib/link-removed';
import { usePopupBusy, usePopupOpen } from '@/lib/popup-busy';
import { useSession } from '@/lib/session';
import { toMobileHref } from '@/lib/notification-link';
import { ProPaymentHost } from '@/components/pro-payment-card';

interface Announcement {
  broadcast_id: string;
  delivery_id: number;
  style: 'toast' | 'banner' | 'modal';
  title: string;
  body: string;
  image_url: string | null;
  deep_link: string | null;
  cta_label: string | null;
}

/** Someone switching apps back and forth does not need a request each time. */
const RECHECK_MS = 30_000;
/**
 * The live row lands a moment before the server marks the broadcast delivered,
 * and only a delivered one is returned, so it is asked for twice.
 */
const ARRIVAL_WAITS = [1500, 6000];

/** `ready` is false while the opening logo is up: a card must not land on top of it. */
export function AnnouncementHost({ ready }: { ready: boolean }) {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // The id, not the session: that object is replaced at every token refresh.
  const userId = useSession((s) => s.session?.user.id ?? null);
  const arrived = useAnnouncementCheck((s) => s.count);
  const checkedAt = useRef(0);
  const seen = useRef(new Set<string>());
  const closed = useRef(new Set<string>());
  const [items, setItems] = useState<Announcement[]>([]);
  const screen = useWindowDimensions();
  // Width divided by height, known once the picture loads. 4:5 is the poster shape.
  const [shape, setShape] = useState<{ url: string; ratio: number } | null>(null);

  const check = useCallback(async () => {
    if (!userId || !ready) return;
    checkedAt.current = Date.now();
    const res = await endpoints.announcements<{ announcements: Announcement[] }>();
    if (!res.ok || useSession.getState().session?.user.id !== userId) return;
    const list = (res.data?.announcements ?? []).filter(
      (a) => a.style !== 'toast' && !closed.current.has(a.broadcast_id),
    );
    setItems(list);
    for (const a of list) {
      useNotificationToast.getState().covered(a.title);
      if (seen.current.has(a.broadcast_id)) continue;
      seen.current.add(a.broadcast_id);
      void endpoints.markAnnouncement(a.broadcast_id, 'seen');
    }
  }, [userId, ready]);

  useEffect(() => {
    setItems([]);
    seen.current.clear();
    closed.current.clear();
    void check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && Date.now() - checkedAt.current > RECHECK_MS) void check();
    });
    return () => sub.remove();
  }, [check]);

  useEffect(() => {
    if (!arrived) return;
    const timers = ARRIVAL_WAITS.map((ms) => setTimeout(() => void check(), ms));
    return () => timers.forEach(clearTimeout);
  }, [arrived, check]);

  const close = useCallback(
    (a: Announcement, action: 'dismissed' | 'clicked') => {
      closed.current.add(a.broadcast_id);
      setItems((prev) => prev.filter((x) => x.broadcast_id !== a.broadcast_id));
      void endpoints.markAnnouncement(a.broadcast_id, action);
      if (action === 'clicked' && a.deep_link) {
        const href = toMobileHref(a.deep_link);
        if (href) router.navigate(href);
      }
    },
    [router],
  );

  const held = useHeldForLink();
  const asking = usePopupBusy((s) => s.asking);
  const modal = held ? undefined : items.find((a) => a.style === 'modal' || a.image_url);
  usePopupOpen(!!modal);
  // The card narrows on short phones so a poster is always shown whole: it
  // carries its own words, so nothing may be cut off.
  const ratio = shape && shape.url === modal?.image_url ? shape.ratio : 0.8;
  const cardWidth = Math.min(screen.width - 40, 420, modal?.image_url ? Math.max(260, screen.height * 0.6 * ratio) : 420);
  const banner = items.find((a) => a.style === 'banner' && !a.image_url);

  return (
    <>
      {banner ? (
        <View
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            top: insets.top + 8,
            left: 12,
            right: 12,
            zIndex: 40,
          }}
        >
          <Card style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
            <View
              style={{
                width: 34,
                height: 34,
                borderRadius: 12,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: t.color.brandSoft,
              }}
            >
              <Megaphone size={18} color={t.color.brand} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt variant="bodyStrong">{banner.title}</Txt>
              <Txt variant="footnote" tone="soft" style={{ marginTop: 2 }}>
                {banner.body}
              </Txt>
              {banner.deep_link ? (
                <Button
                  label={banner.cta_label || 'Take a look'}
                  inline
                  style={{ marginTop: 10 }}
                  onPress={() => close(banner, 'clicked')}
                />
              ) : null}
            </View>
            <Pressable onPress={() => close(banner, 'dismissed')} hitSlop={10} accessibilityLabel="Dismiss">
              <X size={16} color={t.color.contentMuted} />
            </Pressable>
          </Card>
        </View>
      ) : null}

      {/* Not a Modal: its button opens a page (see ui/overlay.tsx). */}
      {modal ? (
        <Overlay onBack={() => close(modal, 'dismissed')}>
          <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center', padding: 20 }}>
            <Card padded={false} style={{ overflow: 'hidden', width: cardWidth, maxHeight: '100%' }}>
              <ScrollView bounces={false} style={{ flexShrink: 1 }}>
              {modal.image_url ? (
                // People tap the poster itself, so it does what the button does.
                <Pressable accessible={false} disabled={!modal.deep_link} onPress={() => close(modal, 'clicked')}>
                <Image
                  source={{ uri: modal.image_url }}
                  style={{ width: cardWidth, height: cardWidth / ratio }}
                  contentFit="cover"
                  cachePolicy="disk"
                  onLoad={(e) => setShape({ url: modal.image_url!, ratio: e.source.width / e.source.height })}
                />
                </Pressable>
              ) : null}
              <View style={{ padding: 20 }}>
                <Txt variant="title2">{modal.title}</Txt>
                <Txt variant="body" tone="soft" style={{ marginTop: 8 }}>
                  {modal.body}
                </Txt>
              </View>
              </ScrollView>
              {/* Outside the scroll, so a tall poster never pushes them off a short phone. */}
              <View style={{ paddingHorizontal: 20, paddingBottom: 14, gap: 4 }}>
                {modal.deep_link ? (
                  <Button label={modal.cta_label || 'Take a look'} onPress={() => close(modal, 'clicked')} />
                ) : null}
                <Button label="Not now" variant="ghost" onPress={() => close(modal, 'dismissed')} />
              </View>
            </Card>
          </View>
        </Overlay>
      ) : null}
      {/* Two pop-ups at once would fight over the screen: the broadcast goes first. */}
      <ProPaymentHost waiting={!!modal || asking} />
    </>
  );
}
