/**
 * "You're in the top 5% on Influnet", with Share. Drawn only for creators whose
 * proven Instagram following earns it (get_creator_rank, migration 215).
 */
import { Platform, Share, View } from 'react-native';
import { Image } from 'expo-image';
import { Share2 } from 'lucide-react-native';
import { followerRankLabel, type FollowerRank } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { publicProfileUrl } from '@/lib/site';
import { Button, Card, TopBlush, Txt } from '@/components/ui';

const TROPHY = require('../assets/home/caught-up.png');

export function RankCard({ rank, username }: { rank: FollowerRank; username: string | null }) {
  const t = useTheme();
  const place = followerRankLabel(rank).replace('Top', 'top');

  async function share() {
    if (!username) return;
    const url = publicProfileUrl(username);
    const text = `I'm in the ${place}!`;
    // iOS appends `url` itself; sending it in both fields repeats the link.
    await Share.share(Platform.OS === 'ios' ? { message: text, url } : { message: `${text} ${url}` }).catch(() => {});
  }

  return (
    <Card style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, borderWidth: 0 }}>
      <TopBlush radius={t.radii.lg} />
      <Image source={TROPHY} contentFit="contain" accessible={false} style={{ width: 60, height: 66 }} />
      <View style={{ flex: 1, gap: 6 }}>
        <Txt variant="title2">You&apos;re in the {place}</Txt>
        <Txt variant="footnote" tone="muted">
          Ranked by Instagram followers. Brands see this on your profile.
        </Txt>
        {username ? (
          <Button
            label="Share"
            size="md"
            variant="secondary"
            icon={<Share2 size={16} color={t.color.content} />}
            onPress={() => void share()}
          />
        ) : null}
      </View>
    </Card>
  );
}
