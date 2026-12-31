/**
 * "4 things need you": the opening card while Inzu is switched off. Comes up from the
 * bottom with the list scene standing on it, one row per thing and a button for the first.
 */
import { useEffect } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { ArrowRight, ChevronRight } from 'lucide-react-native';
import { SCENE_TINT } from '@/lib/home-art';
import { useTheme } from '@/lib/theme';
import { shownToday, type TodayItem } from '@/lib/today';
import { FloatingScene } from '@/components/insight-hero';
import { MedalPopup } from '@/components/level-up/medal-popup';
import { TintGround } from '@/components/level-up/tint-ground';
import { Appear, Button, Txt } from '@/components/ui';

const NUMBER = ['', 'One thing needs', 'Two things need', 'Three things need', 'Four things need'];

export function TodayList({ items, name, onClose }: { items: TodayItem[]; name: string | null; onClose: () => void }) {
  const t = useTheme();
  const [first] = items;
  // The whole card has to fit: on a short phone everything in it is smaller.
  const short = useWindowDimensions().height < 640;
  const art = short ? 36 : 50;
  useEffect(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    shownToday();
  }, []);
  const go = (item: TodayItem) => {
    onClose();
    item.onPress();
  };
  return (
    <MedalPopup
      onClose={onClose}
      medal={<FloatingScene scene="today" size={short ? 150 : 188} />}
      ground={<TintGround tint={SCENE_TINT.today} curve={22} />}
      head={
        <Appear index={4} distance={10} style={{ alignItems: 'center' }}>
          <Txt variant={short ? 'title1' : 'display'} center numberOfLines={2} accessibilityRole="header">{NUMBER[items.length] ?? `${items.length} things need`} you</Txt>
          <Txt variant="body" tone="soft" center style={{ marginTop: 2, marginBottom: 8 }}>
            {items.length > 1 ? `${name ? `${name}, start` : 'Start'} with the first one.` : `${name ? `${name}, someone` : 'Someone'} is waiting on you.`}
          </Txt>
        </Appear>
      }
    >
      <View style={{ marginTop: -6 }}>
        {items.map((item, i) => (
          <Appear key={item.key} index={5 + i}>
            <Pressable
              onPress={() => go(item)}
              accessibilityRole="button"
              accessibilityLabel={`${item.title}. ${item.body}`}
              style={({ pressed }) => ({
                flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: short ? 5 : 9,
                borderTopWidth: i ? 1 : 0, borderTopColor: t.color.hairline, opacity: pressed ? 0.5 : 1,
              })}
            >
              <Image source={item.art} contentFit="contain" accessible={false} style={{ width: art, height: art }} />
              <View style={{ flex: 1, gap: 1 }}>
                <Txt variant="bodyStrong" numberOfLines={1}>{item.title}</Txt>
                <Txt variant="footnote" tone="muted" numberOfLines={1}>{item.body}</Txt>
              </View>
              <ChevronRight size={18} color={t.color.contentMuted} />
            </Pressable>
          </Appear>
        ))}
      </View>
      <Button variant="brand" size={short ? 'md' : undefined} label={first.button} onPress={() => go(first)} icon={<ArrowRight size={18} color={t.color.white} />} iconPosition="right" />
    </MedalPopup>
  );
}
