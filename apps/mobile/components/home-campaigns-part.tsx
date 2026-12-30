/**
 * The foot of Home: campaigns, topics and the plan. It asks for its own list, so
 * nobody waits for campaigns they have not scrolled to.
 */
import { useEffect, useMemo } from 'react';
import { Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { endpoints } from '@/lib/api';
import { campaignsKey } from '@/lib/home-data';
import { useFetch } from '@/lib/use-fetch';
import { useTheme } from '@/lib/theme';
import { useGround } from '@/components/home-cards';
import { HomeCampaignsRail, type RailCampaign } from '@/components/home-campaigns-rail';
import { HomeSection } from '@/components/home-section';
import { HomeBrowseCampaigns } from '@/components/home-setup-card';
import { ProBar } from '@/components/pro-bar';
import { TopicRail } from '@/components/topic-rail';
import { Txt } from '@/components/ui';

export function HomeCampaignsPart({ isCreator, showSetup, pulled }: { isCreator: boolean; showSetup: boolean; /** Home is being pulled to refresh. */ pulled: boolean }) {
  const t = useTheme();
  const router = useRouter();
  const ground = useGround();
  // `{campaigns}` is this route's own envelope. A creator sees the open board, a
  // brand its own: other brands' listings on its Home would be a competitor feed.
  const { data, loading, revalidate } = useFetch(() => endpoints.campaigns<{ campaigns: RailCampaign[] }>(isCreator ? {} : { mine: true }), { cacheKey: campaignsKey(!isCreator) });
  useEffect(() => {
    if (pulled) revalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pulled]);
  const live = useMemo(() => (data?.campaigns ?? []).filter((c) => !c.status || c.status === 'live').slice(0, 8), [data?.campaigns]);

  if (loading) {
    return (
      <View accessibilityLabel="Loading campaigns" accessibilityRole="progressbar">
        <HomeSection title={isCreator ? 'Open campaigns' : 'Your live campaigns'} />
        <View style={{ flexDirection: 'row', gap: 14 }}>
          {[0, 1].map((i) => <View key={i} style={[ground, { flex: 1, height: 210 }]} />)}
        </View>
      </View>
    );
  }
  return (
    <>
      {/* With nothing on the board a creator sees nothing; a brand is asked to post one. */}
      {live.length > 0 || isCreator ? null : showSetup ? (
        <HomeBrowseCampaigns isCreator={false} />
      ) : (
        <Pressable
          onPress={() => router.push('/campaigns' as never)}
          accessibilityRole="button"
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: t.spacing.xl, opacity: pressed ? 0.5 : 1 })}
        >
          <Image source={require('@/assets/home/campaigns.png')} contentFit="contain" accessible={false} style={{ width: 52, height: 52 }} />
          <View style={{ flex: 1, gap: 1 }}>
            <Txt variant="bodyStrong">Post a campaign</Txt>
            <Txt variant="footnote" tone="muted">Let creators come to you.</Txt>
          </View>
          <ChevronRight size={18} color={t.color.contentMuted} />
        </Pressable>
      )}
      {/* No match score on these cards: nothing in this product can compute one. */}
      <HomeCampaignsRail campaigns={live} isCreator={isCreator} />
      {isCreator && live.length > 0 ? (
        <View>
          <HomeSection title="Browse by topic" />
          <TopicRail
            // `at` makes a second tap on the same topic a new search.
            onSelect={(topic) => router.push({ pathname: '/campaigns', params: { q: topic, at: String(Date.now()) } } as never)}
          />
        </View>
      ) : null}
      <ProBar offerOnly />
    </>
  );
}
