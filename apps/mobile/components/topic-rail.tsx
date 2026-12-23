/** Topics as pictures: a rail of tiles, each with its object and name. */
import { View } from 'react-native';
import { Image } from 'expo-image';
// gesture-handler's ScrollView, so a horizontal drag beats the tab swipe.
import { ScrollView } from 'react-native-gesture-handler';
import { NICHES } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { TILE_BG, topicArt } from '@/lib/topic-art';
import { PressableScale, Txt } from '@/components/ui';

/** Short names, so every label fits its tile on one line. */
const SHORT: Record<string, string> = {
  'Fashion & Beauty': 'Beauty',
  'Tech & Gadgets': 'Tech',
  'Food & Cooking': 'Food',
  'Fitness & Health': 'Fitness',
  Entertainment: 'Fun',
  'Home Decor': 'Home',
  'Art & Design': 'Art',
  Environment: 'Green',
};

const TILE = 76;

export function TopicRail({ selected, onSelect }: { selected?: string; onSelect: (topic: string) => void }) {
  const t = useTheme();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ marginHorizontal: -t.spacing.screen }}
      contentContainerStyle={{ paddingHorizontal: t.spacing.screen, gap: 10 }}
    >
      {NICHES.map((topic) => {
        const art = topicArt(topic);
        const on = selected?.toLowerCase() === topic.toLowerCase();
        return (
          <PressableScale
            key={topic}
            onPress={() => onSelect(topic)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={topic}
            style={{ width: TILE }}
          >
            <View
              style={{
                width: TILE,
                height: TILE,
                borderRadius: 24,
                backgroundColor: on ? t.color.content : TILE_BG,
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: 2,
                borderColor: on ? t.color.brand : TILE_BG,
              }}
            >
              <Image source={art} contentFit="contain" accessible={false} style={{ width: 48, height: 48 }} />
            </View>
            <Txt variant="caption" center numberOfLines={1} style={{ marginTop: 7, fontWeight: on ? '800' : '600', color: on ? t.color.content : t.color.contentSoft }}>
              {SHORT[topic] ?? topic}
            </Txt>
          </PressableScale>
        );
      })}
    </ScrollView>
  );
}
