/**
 * The top of a business's Home until its first project: a short list they finish themselves.
 * The first request is the step that counts (owner, 2027-01-02). It also opens the guide by itself now and then, because
 * 37 of 39 businesses had never opened a creator.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { Check, ChevronRight } from 'lucide-react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { SOURCE_TEXT, START_TEXT, brandStartSteps } from '@influnet/core';
import { guideDue, guideShown, loadBrandSource } from '@/lib/brought-by';
import { usePopupBusy } from '@/lib/popup-busy';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { ART } from '@/lib/topic-art';
import { useFetch } from '@/lib/use-fetch';
import { Burst, spring, track, useMoment } from '@/components/landing';
import { Avatar, Button, Txt } from '@/components/ui';

/** Opens the guide by itself now and then (lib/brought-by.ts). */
function useGuideNowAndThen(on: boolean, to: '/brought-by' | '/how-it-works') {
  const router = useRouter();
  const userId = useSession((s) => s.profile?.id);
  const clear = usePopupBusy((s) => s.open === 0 && !s.asking);
  const done = useRef(false);
  useEffect(() => {
    if (!on || !clear || !userId || done.current) return;
    let live = true;
    // A moment, so a notification that opened the app or a pop-up goes first.
    const timer = setTimeout(async () => {
      const due = await guideDue(userId);
      if (!live) return;
      done.current = true;
      if (!due) return;
      // The question screen counts itself.
      if (to === '/how-it-works') await guideShown(userId);
      router.push(to);
    }, 2500);
    return () => { live = false; clearTimeout(timer); };
  }, [on, clear, userId, to, router]);
}

/** Set when the first request goes out, and read once by the card: that tick is the big one. */
let justSent = false;
export const firstRequestSent = () => { justSent = true; };

/** The tick of a finished step. `fresh`: it was done a moment ago, so it lands with a burst. */
function Tick({ fresh }: { fresh: boolean }) {
  const t = useTheme();
  const still = useReducedMotion();
  const { clock } = useMoment({
    length: 1100, still: still || !fresh, ready: true,
    beats: [[120, () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)]],
  });
  const scale = useMemo(() => track(clock, 80, 520, spring), [clock]);
  const colors = useMemo(() => [t.color.brand, '#F2A900', '#7B4DFF'], [t.color.brand]);
  return (
    <View style={{ width: 28, height: 28, alignItems: 'center', justifyContent: 'center' }}>
      {fresh && !still ? <Burst clock={clock} at={120} size={44} colors={colors} /> : null}
      <Animated.View style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.brand, transform: fresh && !still ? [{ scale }] : [] }}>
        <Check size={16} strokeWidth={3} color={t.color.white} />
      </Animated.View>
    </View>
  );
}

export function BrandStartCard({ waiting, focused }: { waiting: boolean; focused: boolean }) {
  const t = useTheme();
  const router = useRouter();
  const { data, loading } = useFetch(loadBrandSource, { cacheKey: 'brand-source' });
  const { steps, done, title, note } = brandStartSteps(data);
  const sent = done > 2;
  const creator = sent ? null : data?.creator ?? null;
  const status = data?.request?.status;
  useGuideNowAndThen(focused && !loading && !!data && !sent, creator || !data?.source ? '/brought-by' : '/how-it-works');

  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    if (!focused || !sent || !justSent) return;
    justSent = false;
    setFresh(true);
  }, [focused, sent]);

  const find = () => router.push({ pathname: '/brought-by', params: { ask: '1' } });
  const ask = () => creator && router.push({ pathname: '/requests/new', params: { to: creator.user_id, name: creator.name } });
  // The button under the list and a tap on the step itself do the same thing.
  const next = !sent ? (creator ? { label: SOURCE_TEXT.send, go: ask } : { label: START_TEXT.button, go: find })
    : status === 'accepted' ? { label: 'Open the chat', go: () => router.push('/messages') }
      : status === 'declined' || status === 'cancelled' ? { label: START_TEXT.button, go: find }
        : { label: 'See your request', go: () => router.push('/requests') };

  return (
    <View style={[{ gap: 14, padding: 18, borderRadius: 26, backgroundColor: t.color.surfaceCard }, t.shadows.card]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View style={{ flex: 1, gap: 3 }}>
          <Txt variant="title2">{title}</Txt>
          <Txt variant="footnote" tone="soft">{note ?? (waiting ? START_TEXT.waiting : START_TEXT.ready)}</Txt>
        </View>
        {creator
          ? <Avatar uri={creator.avatar_url} name={creator.name} seed={creator.user_id} size={60} />
          : <Image source={sent ? ART.plane : ART.search} contentFit="contain" accessible={false} style={{ width: 68, height: 68 }} />}
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }} accessible accessibilityLabel={`${done} of ${steps.length} steps done`}>
        <View style={{ flex: 1, flexDirection: 'row', gap: 5 }}>
          {steps.map((s) => <View key={s.key} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: s.state === 'done' ? t.color.brand : t.color.surfaceMuted }} />)}
        </View>
        <Txt variant="caption" tone="muted" style={{ fontWeight: '700' }}>{done} of {steps.length}</Txt>
      </View>

      <View>
        {steps.map((s, i) => {
          const now = s.state === 'now';
          return (
            <Pressable
              key={s.key}
              onPress={now ? next.go : undefined}
              disabled={!now}
              accessibilityRole={now ? 'button' : undefined}
              accessibilityLabel={`${s.title}. ${s.state === 'done' ? 'Done' : s.note}`}
              style={({ pressed }) => ({
                flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingVertical: 8, paddingHorizontal: 10, marginHorizontal: -10, borderRadius: 16,
                backgroundColor: now ? t.color.brandSoft : 'transparent', opacity: pressed ? 0.7 : 1,
              })}
            >
              {s.state === 'done' ? <Tick key={fresh && s.key === 'request' ? 'fresh' : 'tick'} fresh={fresh && s.key === 'request'} /> : (
                <View style={{ width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: now ? t.color.brand : t.color.hairline, alignItems: 'center', justifyContent: 'center' }}>
                  <Txt variant="caption" style={{ fontWeight: '700', color: now ? t.color.brand : t.color.contentMuted }}>{i + 1}</Txt>
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Txt variant={now ? 'bodyStrong' : 'callout'} tone={now ? undefined : 'soft'}>{s.title}</Txt>
                {now || (s.state === 'done' && s.key !== 'account') ? <Txt variant="footnote" tone="muted" numberOfLines={2}>{s.note}</Txt> : null}
              </View>
              {now ? <ChevronRight size={18} color={t.color.brand} /> : null}
            </Pressable>
          );
        })}
      </View>

      <Button variant={sent ? 'secondary' : 'brand'} label={next.label} size="md" onPress={next.go} />
      {creator ? <Button variant="ghost" label={SOURCE_TEXT.someoneElse} size="md" onPress={find} /> : null}
    </View>
  );
}
