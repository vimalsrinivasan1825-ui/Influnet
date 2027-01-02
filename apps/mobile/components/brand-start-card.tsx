/**
 * The top of a business's Home until its first request: the creator they came for, or how
 * to find one (owner, 2027-01-02). It also opens the guide by itself now and then, because
 * 37 of 39 businesses had never opened a creator.
 */
import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { SOURCE_TEXT, START_TEXT } from '@influnet/core';
import { guideDue, guideShown, loadBrandSource } from '@/lib/brought-by';
import { usePopupBusy } from '@/lib/popup-busy';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { ART } from '@/lib/topic-art';
import { useFetch } from '@/lib/use-fetch';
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

export function BrandStartCard({ waiting, focused }: { waiting: boolean; focused: boolean }) {
  const t = useTheme();
  const router = useRouter();
  const { data, loading } = useFetch(loadBrandSource, { cacheKey: 'brand-source' });
  const creator = data?.creator && !data.sent ? data.creator : null;
  useGuideNowAndThen(focused && !loading && !!data && !data.sent, creator || !data?.source ? '/brought-by' : '/how-it-works');

  const card = [{ gap: 16, padding: 18, borderRadius: 26, backgroundColor: t.color.surfaceCard }, t.shadows.card];
  if (creator) {
    return (
      <View style={card}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Avatar uri={creator.avatar_url} name={creator.name} seed={creator.user_id} size={64} />
          <View style={{ flex: 1, gap: 3 }}>
            <Txt variant="title2">{SOURCE_TEXT.known(creator.name)}</Txt>
            <Txt variant="footnote" tone="soft">{waiting ? START_TEXT.waiting : 'Say what you need. You can chat once they accept.'}</Txt>
          </View>
        </View>
        <Button variant="brand" label={SOURCE_TEXT.send} size="md" onPress={() => router.push({ pathname: '/requests/new', params: { to: creator.user_id, name: creator.name } })} />
        <Button variant="ghost" label={SOURCE_TEXT.someoneElse} size="md" onPress={() => router.push({ pathname: '/brought-by', params: { ask: '1' } })} />
      </View>
    );
  }
  return (
    <View style={card}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View style={{ flex: 1, gap: 3 }}>
          <Txt variant="title2">{START_TEXT.title}</Txt>
          <Txt variant="footnote" tone="soft">{waiting ? START_TEXT.waiting : START_TEXT.ready}</Txt>
        </View>
        <Image source={ART.search} contentFit="contain" accessible={false} style={{ width: 68, height: 68 }} />
      </View>
      <View style={{ gap: 10 }}>
        {START_TEXT.steps.map((step, i) => (
          <View key={step} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.brandSoft }}>
              <Txt variant="caption" style={{ color: t.color.brand, fontWeight: '700' }}>{i + 1}</Txt>
            </View>
            <Txt variant="callout" style={{ flex: 1 }}>{step}</Txt>
          </View>
        ))}
      </View>
      <Button label={START_TEXT.button} size="md" onPress={() => router.push({ pathname: '/brought-by', params: { ask: '1' } })} />
    </View>
  );
}
