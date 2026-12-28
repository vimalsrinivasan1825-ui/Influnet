/** One campaign in a list of your own: its picture, what it pays, where it stands. */
import { View } from 'react-native';
import { Image } from 'expo-image';
import { ArrowRight } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { TILE_BG, campaignArt } from '@/lib/topic-art';
import { Button, Card, PressableScale, Txt } from '@/components/ui';

export function CampaignRowCard({ id, title, categories, meta, status, loud, action, onPress }: {
  id: string;
  title: string;
  categories?: string[] | null;
  meta: string;
  status: string;
  /** Something for you to do, or good news. */
  loud?: boolean;
  /** Where the work went on: a button under the row. */
  action?: { label: string; onPress: () => void };
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel={[title, meta, status].filter(Boolean).join('. ')}>
      <Card style={{ borderRadius: 26, padding: 14, gap: 12 }}>
        <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
        <View style={{ width: 64, height: 64, borderRadius: 20, backgroundColor: TILE_BG, alignItems: 'center', justifyContent: 'center' }}>
          <Image source={campaignArt(categories, id)} contentFit="contain" accessible={false} style={{ width: 46, height: 46 }} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Txt variant="title3" numberOfLines={2}>{title}</Txt>
          {meta ? <Txt variant="footnote" tone="muted" numberOfLines={1}>{meta}</Txt> : null}
          <Txt variant="footnote" numberOfLines={2} style={{ fontWeight: '600', color: loud ? t.color.brand : t.color.contentSoft }}>{status}</Txt>
        </View>
        </View>
        {action ? <Button label={action.label} variant="brand" size="md" icon={<ArrowRight size={17} color={t.color.white} />} iconPosition="right" onPress={action.onPress} /> : null}
      </Card>
    </PressableScale>
  );
}
