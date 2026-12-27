/** One campaign in a list of your own: its picture, what it pays, where it stands. */
import { View } from 'react-native';
import { Image } from 'expo-image';
import { useTheme } from '@/lib/theme';
import { TILE_BG, campaignArt } from '@/lib/topic-art';
import { Card, PressableScale, Txt } from '@/components/ui';

export function CampaignRowCard({ id, title, categories, meta, status, loud, onPress }: {
  id: string;
  title: string;
  categories?: string[] | null;
  meta: string;
  status: string;
  /** Something for you to do, or good news. */
  loud?: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel={[title, meta, status].filter(Boolean).join('. ')}>
      <Card style={{ borderRadius: 26, padding: 14, flexDirection: 'row', gap: 14, alignItems: 'center' }}>
        <View style={{ width: 64, height: 64, borderRadius: 20, backgroundColor: TILE_BG, alignItems: 'center', justifyContent: 'center' }}>
          <Image source={campaignArt(categories, id)} contentFit="contain" accessible={false} style={{ width: 46, height: 46 }} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Txt variant="title3" numberOfLines={2}>{title}</Txt>
          {meta ? <Txt variant="footnote" tone="muted" numberOfLines={1}>{meta}</Txt> : null}
          <Txt variant="footnote" numberOfLines={2} style={{ fontWeight: '700', color: loud ? t.color.brand : t.color.contentSoft }}>{status}</Txt>
        </View>
      </Card>
    </PressableScale>
  );
}
