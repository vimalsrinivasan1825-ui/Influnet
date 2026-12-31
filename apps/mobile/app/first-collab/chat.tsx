/**
 * The guided chat with Influnet. There is nobody typing on the other side and
 * nowhere to type on this one: they tap a question, the answer is written already.
 */
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft } from 'lucide-react-native';
import { collabChat, collabQuestion, collabSay, COLLAB_QUESTIONS, firstCollabCard, QUICK_QUESTIONS } from '@influnet/core';
import { noteCollabOpen, useCollabPreview, useFirstCollab } from '@/lib/first-collab';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { ChatPaper } from '@/components/chat-paper';
import { RoundButton } from '@/components/detail-screen';
import { Appear, Button, ErrorState, Sheet, Txt, type SheetRef } from '@/components/ui';

const LOGO = require('@/assets/icon.png');
const GROUPS = [...new Set(COLLAB_QUESTIONS.map((q) => q.group))];
/** Long enough to read as an answer, short enough not to wait for. */
const REPLY_MS = 700;

export default function FirstCollabChat() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { state, error, loading, refresh, step, busy, problem } = useFirstCollab();
  const preview = useCollabPreview();
  const own = useSession((s) => s.profile?.name)?.trim().split(/\s+/)[0] ?? null;
  const name = preview?.name ?? own;
  const scroll = useRef<ScrollView>(null);
  const more = useRef<SheetRef>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const c = state?.collab ?? null;

  useEffect(() => {
    if (!preview) noteCollabOpen('chat');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ask = async (key: string) => {
    if (asking) return;
    more.current?.close();
    setAsking(key);
    await Promise.all([step({ action: 'ask', key }), new Promise((r) => setTimeout(r, REPLY_MS))]);
    setAsking(null);
  };

  const lines = state && c ? collabChat(state, name) : [];
  // While the answer is on its way: their question, then the dots. The saved copy
  // may land first, so its two lines are held back until the pause is over.
  const pending = asking ? collabQuestion(asking) : null;
  const landed = pending && lines.length >= 2 && lines[lines.length - 2].text === pending.ask(state?.terms) && lines[lines.length - 1].from === 'influnet';
  const shown = landed ? lines.slice(0, -2) : lines;
  const asked = new Set(state?.trail.filter((x) => x.kind === 'question').map((x) => x.detail));
  const card = state && c ? firstCollabCard(c, state.terms) : null;
  const quick = c ? QUICK_QUESTIONS[c.status].filter((k) => !asked.has(k)) : [];

  const bubble = (from: 'influnet' | 'me', text: string, key: string) => (
    <Appear key={key} index={0} distance={8} style={{ alignSelf: from === 'me' ? 'flex-end' : 'flex-start', maxWidth: '84%' }}>
      <View style={{ borderRadius: 20, borderBottomRightRadius: from === 'me' ? 6 : 20, borderBottomLeftRadius: from === 'me' ? 20 : 6, paddingHorizontal: 15, paddingVertical: 11, backgroundColor: from === 'me' ? t.color.content : t.color.surfaceCard }}>
        <Txt variant="body" style={{ color: from === 'me' ? t.color.white : t.color.content }}>{text}</Txt>
      </View>
    </Appear>
  );

  return (
    <View style={{ flex: 1, backgroundColor: t.color.surfaceCard }}>
      <View style={{ paddingTop: insets.top + 6, paddingBottom: 10, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: 1, borderBottomColor: t.color.hairline }}>
        <RoundButton label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/first-collab'))}>
          <ChevronLeft size={22} color={t.color.content} />
        </RoundButton>
        <Image source={LOGO} accessible={false} style={{ width: 40, height: 40, borderRadius: 12 }} />
        <View style={{ flex: 1 }}>
          <Txt variant="title3" numberOfLines={1}>Influnet</Txt>
          <Txt variant="caption" tone="muted" numberOfLines={1}>Automatic replies</Txt>
        </View>
      </View>

      <ChatPaper>
        <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 10, flexGrow: 1, justifyContent: 'flex-end' }} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: !loading })}>
          {!c ? (error ? <ErrorState message={error} onRetry={refresh} /> : null) : shown.map((l, i) => bubble(l.from, l.text, `${i}`))}
          {pending ? bubble('me', pending.ask(state?.terms), 'asking') : null}
          {pending ? bubble('influnet', '…', 'dots') : null}
        </ScrollView>
      </ChatPaper>

      {c && card ? (
        <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: insets.bottom + 12, gap: 10, borderTopWidth: 1, borderTopColor: t.color.hairline }}>
          {problem ? <Txt variant="footnote" tone="danger">{problem}</Txt> : null}
          {c.status === 'offered' ? (
            <Button variant="brand" size="md" label={collabSay(state?.terms, 'offer_yes')} loading={busy === 'accept'} onPress={() => void step({ action: 'accept' })} />
          ) : (
            <Button variant="brand" size="md" label={card.button} onPress={() => (router.canGoBack() ? router.dismissTo('/first-collab') : router.replace('/first-collab'))} />
          )}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {[...quick.map((k) => ({ key: k, label: collabQuestion(k)!.ask(state?.terms), onPress: () => void ask(k) })),
              { key: 'more', label: 'Ask something else', onPress: () => more.current?.expand() },
              { key: 'help', label: 'Get help', onPress: () => router.push('/support') }].map((b) => (
              <Pressable key={b.key} onPress={b.onPress} disabled={!!asking} accessibilityRole="button"
                style={({ pressed }) => ({ minHeight: 40, justifyContent: 'center', borderRadius: 20, borderWidth: 1.5, borderColor: t.color.hairlineStrong, paddingHorizontal: 14, opacity: pressed || asking ? 0.5 : 1 })}>
                <Txt variant="footnote" style={{ fontWeight: '700' }}>{b.label}</Txt>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      <Sheet ref={more} title="Ask anything" snapPoints={['75%']}>
        {GROUPS.map((g) => (
          <View key={g} style={{ gap: 2 }}>
            <Txt variant="footnote" tone="muted" style={{ fontWeight: '700', marginTop: 8 }}>{g}</Txt>
            {COLLAB_QUESTIONS.filter((q) => q.group === g).map((q) => (
              <Pressable key={q.key} onPress={() => void ask(q.key)} accessibilityRole="button" style={({ pressed }) => ({ minHeight: 48, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: t.color.hairline, opacity: pressed ? 0.5 : 1 })}>
                <Txt variant="body" tone={asked.has(q.key) ? 'muted' : 'default'}>{q.ask(state?.terms)}</Txt>
              </Pressable>
            ))}
          </View>
        ))}
      </Sheet>
    </View>
  );
}
