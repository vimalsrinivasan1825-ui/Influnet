/**
 * Influnet Support: one chat with the team, in the app's pink so it never looks
 * like a chat with a brand or a creator. The team answers from the console
 * (/dashboard/admin/support); /api/support/chat joins it all into one thread.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, AppState, FlatList, Platform, Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { ArrowUp, ChevronLeft } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { showsAnswerButtons, SUPPORT_LINE, SUPPORT_NAME, SUPPORT_TOPICS, SUPPORT_WAITING, supportAnswerPlace, supportWelcome, type SupportChatMessage, type SupportWait } from '@influnet/core';
import { RoundButton } from '@/components/detail-screen';
import { Button, Chip, ChipWrap, Field, KeyboardAvoider, Txt } from '@/components/ui';
import { track } from '@/lib/analytics';
import { endpoints } from '@/lib/api';
import { appVersion } from '@/lib/build-info';
import { formatDayLabel, formatMessageTime } from '@/lib/format';
import { useNotificationSummary } from '@/lib/notification-summary';
import { useNotificationToast } from '@/lib/notification-toast';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { useFetch } from '@/lib/use-fetch';

const LINK = '/dashboard/support';
/** A reply also arrives by notification; this covers a phone where that is off. */
const LOOK_AGAIN_MS = 8000;

type Row = SupportChatMessage & { sending?: boolean };
interface Chat { messages: SupportChatMessage[]; unread: number; solved: boolean; wait?: SupportWait }

export default function SupportChatScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const name = useSession((s) => s.profile?.name);
  const [text, setText] = useState('');
  const [topic, setTopic] = useState<string | null>(null);
  const [sending, setSending] = useState<Row | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [pressed, setPressed] = useState<'helped' | 'person' | null>(null);

  const { data, error, loading, revalidate, refresh, setData } = useFetch(
    () => endpoints.getSupportChat<Chat>({ read: true }),
    { cacheKey: 'support-chat' },
  );

  useFocusEffect(
    useCallback(() => {
      const timer = setInterval(() => {
        if (AppState.currentState === 'active') revalidate();
      }, LOOK_AGAIN_MS);
      return () => clearInterval(timer);
    }, [revalidate]),
  );

  // The reply is on this screen: show it here, not as a card over it.
  const arrived = useNotificationToast((s) => s.queue.find((n) => n.link === LINK)?.id);
  useEffect(() => {
    if (!arrived) return;
    useNotificationToast.getState().dismiss(arrived);
    revalidate();
    void endpoints
      .markNotificationsRead({ action: 'mark_read', notificationIds: [arrived] })
      .then(() => useNotificationSummary.getState().refresh())
      .catch(() => {});
  }, [arrived, revalidate]);

  const messages = data?.messages;
  const rows = useMemo<Row[]>(() => [...(sending ? [sending] : []), ...[...(messages ?? [])].reverse()], [messages, sending]);

  async function send() {
    const message = text.trim();
    if (!message || sending) return;
    setText('');
    setFailed(null);
    setSending({ id: 'sending', body: message, from_admin: false, created_at: new Date().toISOString(), sending: true });
    const res = await endpoints.sendSupportMessage<{ message: SupportChatMessage; reply?: SupportChatMessage | null }>({
      message,
      category: topic ?? undefined,
      context: { route: 'support-chat', platform: Platform.OS, app_version: appVersion() ?? undefined },
    });
    setSending(null);
    if (!res.ok || !res.data) {
      // Nothing typed is ever lost.
      setText((now) => (now ? `${message}\n${now}` : message));
      setFailed(res.error ?? 'Your message was not sent. Please try again.');
      return;
    }
    const { message: sent, reply } = res.data;
    if (!messages?.length) track('support_ticket_opened', { category: topic ?? 'other' });
    const fresh = reply ? [sent, reply] : [sent];
    setData((now) => ({ unread: 0, solved: false, wait: reply ? null : 'person', messages: [...(now?.messages ?? []).filter((m) => !fresh.some((f) => f.id === m.id)), ...fresh] }));
  }

  async function press(action: 'helped' | 'person') {
    if (pressed) return;
    setPressed(action);
    setFailed(null);
    const res = await endpoints.answerSupport<Chat>(action);
    setPressed(null);
    if (!res.ok || !res.data) return setFailed(res.error ?? 'That did not work. Please try again.');
    setData(() => res.data!);
  }

  const last = messages?.[messages.length - 1];
  const place = supportAnswerPlace(last?.auto_key);
  const buttons = !sending && showsAnswerButtons(last, data);

  const ready = !!text.trim() && !sending;

  return (
    <View style={{ flex: 1, backgroundColor: t.color.surfaceCard }}>
      <View style={{ paddingTop: insets.top + 6, paddingBottom: 12, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: t.color.brandSoft }}>
        <RoundButton label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/messages'))}>
          <ChevronLeft size={22} color={t.color.content} />
        </RoundButton>
        <Image source={require('@/assets/icon.png')} accessible={false} style={{ width: 40, height: 40, borderRadius: 13 }} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt variant="title3" numberOfLines={1} accessibilityRole="header" style={{ color: t.color.brandStrong }}>{SUPPORT_NAME}</Txt>
          <Txt variant="caption" tone="soft" numberOfLines={1}>{SUPPORT_LINE}</Txt>
        </View>
      </View>

      <KeyboardAvoider>
        {loading && !data ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={t.color.brand} /></View>
        ) : error && !data ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 }}>
            <Txt variant="body" tone="soft" center>Could not load the chat.</Txt>
            <Button label="Try again" variant="secondary" size="md" onPress={refresh} />
          </View>
        ) : (
          <FlatList
            data={rows}
            inverted
            keyExtractor={(m) => m.id}
            keyboardShouldPersistTaps="handled"
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: t.spacing.screen, gap: t.spacing.sm }}
            renderItem={({ item, index }) => {
              const day = formatDayLabel(item.created_at);
              const older = rows[index + 1];
              return (
                <View style={{ gap: t.spacing.sm }}>
                  {!older || formatDayLabel(older.created_at) !== day ? <Txt variant="caption" tone="muted" center>{day}</Txt> : null}
                  <Bubble team={item.from_admin} auto={!!item.auto_key} body={item.body} when={item.sending ? 'Sending…' : formatMessageTime(item.created_at)} />
                </View>
              );
            }}
            // Inverted, so the footer is the top: where the chat begins.
            ListFooterComponent={
              <View style={{ gap: t.spacing.md, paddingBottom: t.spacing.sm }}>
                <Bubble team body={supportWelcome(name)} />
                {rows.length ? null : (
                  <ChipWrap>
                    {SUPPORT_TOPICS.map((s) => (
                      <Chip key={s.key} label={s.label} selected={topic === s.key} onPress={() => setTopic(topic === s.key ? null : s.key)} />
                    ))}
                  </ChipWrap>
                )}
              </View>
            }
            ListHeaderComponent={
              sending ? null : buttons ? (
                <View style={{ gap: t.spacing.sm, paddingTop: 4, alignItems: 'flex-start' }}>
                  {place ? <Button size="md" variant="brand" label={place.label} onPress={() => router.push(place.href as Href)} /> : null}
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.sm }}>
                    <Button size="md" variant="secondary" label="That helped" loading={pressed === 'helped'} disabled={!!pressed} onPress={() => void press('helped')} />
                    <Button size="md" variant="secondary" label="Talk to a person" loading={pressed === 'person'} disabled={!!pressed} onPress={() => void press('person')} />
                  </View>
                </View>
              ) : data?.solved || data?.wait === 'person' ? (
                <Txt variant="caption" tone="muted" center style={{ paddingTop: t.spacing.sm }}>{data.solved ? 'Marked as solved. Still need help? Just write again.' : SUPPORT_WAITING}</Txt>
              ) : null
            }
          />
        )}

        <View style={{ backgroundColor: t.color.surfaceCard, paddingBottom: insets.bottom + t.spacing.sm, paddingHorizontal: 14, paddingTop: t.spacing.sm, gap: 6 }}>
          {failed ? <Txt variant="footnote" tone="danger">{failed}</Txt> : null}
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.spacing.sm }}>
            <Field
              containerStyle={{ flex: 1 }}
              value={text}
              onChangeText={setText}
              maxLength={5000}
              placeholder="Ask us anything"
              accessibilityLabel="Message to Influnet Support"
              multiline
              style={{ minHeight: 44, maxHeight: 120 }}
            />
            <Pressable
              onPress={() => void send()}
              disabled={!ready}
              accessibilityRole="button"
              accessibilityLabel="Send message"
              style={{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: ready ? t.color.brand : t.color.hairlineStrong }}
            >
              <ArrowUp size={21} color={t.color.white} strokeWidth={2.4} />
            </Pressable>
          </View>
        </View>
      </KeyboardAvoider>
    </View>
  );
}

function Bubble({ team, auto, body, when }: { team: boolean; auto?: boolean; body: string; when?: string }) {
  const t = useTheme();
  return (
    <View style={{ alignSelf: team ? 'flex-start' : 'flex-end', maxWidth: '82%', gap: 3 }}>
      <View
        style={{
          backgroundColor: team ? t.color.brandSoft : t.color.brand,
          borderRadius: t.radii.lg,
          borderBottomLeftRadius: team ? 6 : t.radii.lg,
          borderBottomRightRadius: team ? t.radii.lg : 6,
          paddingHorizontal: 15,
          paddingVertical: 11,
        }}
      >
        {auto ? <Txt variant="caption" style={{ fontWeight: '700', color: t.color.brandStrong, marginBottom: 3 }}>Automatic answer</Txt> : null}
        <Txt variant="body" selectable style={{ color: team ? t.color.content : t.color.white }}>{body}</Txt>
      </View>
      {when ? <Txt variant="caption" tone="muted" style={{ alignSelf: team ? 'flex-start' : 'flex-end' }}>{when}</Txt> : null}
    </View>
  );
}
