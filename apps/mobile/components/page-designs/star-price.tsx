import { View } from 'react-native';
import { Image } from 'expo-image';
import { STAR_ART } from '@/lib/level-up-art';
import { Txt } from '@/components/ui';

/** A number of stars, with the app's own star. */
export function StarPrice({ stars, size = 18, color }: { stars: number; size?: number; color?: string }) {
  return (
    <View accessible accessibilityLabel={`${stars} stars`} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Image source={STAR_ART} contentFit="contain" style={{ width: size, height: size }} />
      <Txt variant="bodyStrong" style={{ fontVariant: ['tabular-nums'], ...(color ? { color } : null) }}>{stars.toLocaleString('en-IN')}</Txt>
    </View>
  );
}
