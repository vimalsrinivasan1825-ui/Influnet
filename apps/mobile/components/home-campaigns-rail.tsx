/**
 * Open campaigns as a rail on Home.
 *
 * No match score: nothing in this product can compute one, and an invented
 * number would change which campaign someone applies to. Renders nothing when
 * the board is empty; Home has its own card for that.
 */
import { View } from 'react-native';
// gesture-handler's ScrollView, so a horizontal drag beats the tab swipe.
import { ScrollView } from 'react-native-gesture-handler';
import { useRouter } from 'expo-router';
import { campaignWorkWord, type CampaignRow } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { useCampaignWork } from '@/lib/use-campaign-work';
import { HomeSection } from '@/components/home-section';
import { CampaignTile, type TileCampaign } from '@/components/campaign-tile';

export type RailCampaign = TileCampaign;

export function HomeCampaignsRail({ campaigns, isCreator }: { campaigns: RailCampaign[]; isCreator: boolean }) {
  const t = useTheme();
  const router = useRouter();
  const { byId } = useCampaignWork(campaigns as CampaignRow[], isCreator);
  if (campaigns.length === 0) return null;
  return (
    <View>
      <HomeSection
        title={isCreator ? 'Open campaigns' : 'Your live campaigns'}
        action="See all"
        onAction={() => router.push('/campaigns' as never)}
      />
      {/* Runs to both edges, so the cut-off card shows that it scrolls. */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        // The padding is room for the tiles' shadows, which a ScrollView cuts off.
        style={{ marginHorizontal: -t.spacing.screen, marginTop: -6 }}
        contentContainerStyle={{ paddingHorizontal: t.spacing.screen, gap: 14, paddingTop: 6 }}
      >
        {campaigns.map((c) => (
          <CampaignTile key={c.id} c={c} width={172} showBrand={isCreator} work={campaignWorkWord(byId.get(c.id))} onPress={() => router.push(`/campaigns/${c.id}` as never)} />
        ))}
      </ScrollView>
    </View>
  );
}
