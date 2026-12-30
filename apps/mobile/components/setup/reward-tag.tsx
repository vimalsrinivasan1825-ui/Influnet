/** What filling this in pays, big enough to be the reason to do it. */
import { View } from 'react-native';
import { Image } from 'expo-image';
import { STAR_ART } from '@/lib/level-up-art';
import { Txt } from '@/components/ui';

export function RewardTag({ stars }: { stars: number }) {
  return (
    <View accessible accessibilityLabel={`You get ${stars} stars`} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 8, paddingRight: 14, height: 46, borderRadius: 23, backgroundColor: '#FFF1CC' }}>
      <Image source={STAR_ART} contentFit="contain" style={{ width: 32, height: 32 }} />
      <Txt variant="title2" style={{ fontWeight: '700', color: '#7A4B00' }}>+{stars}</Txt>
    </View>
  );
}
