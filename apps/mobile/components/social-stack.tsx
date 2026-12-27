/**
 * A creator's networks as three 3D tiles: the biggest connected one in the middle
 * and in front, the next two leaning out left and right behind it. A place with
 * nothing connected holds a grey tile, so they see what they could still add
 * (owner, 2026-12-27). More than three connected shows "+2".
 */
import { View } from 'react-native';
import { Image } from 'expo-image';
import { useTheme } from '@/lib/theme';
import { SOCIAL_ART } from '@/lib/home-art';
import { Txt } from '@/components/ui';

export function SocialStack({ networks, size = 124 }: { networks: string[]; size?: number }) {
  const t = useTheme();
  const linked = networks.filter((n) => SOCIAL_ART[n]);
  const [centre, left, right] = [...linked, ...Object.keys(SOCIAL_ART).filter((n) => !linked.includes(n))];
  const more = linked.length - 3;
  const front = size * 0.5;
  const side = size * 0.41;
  const tile = (network: string, box: number, place: object) => (
    <Image source={SOCIAL_ART[network][linked.includes(network) ? 'on' : 'off']} contentFit="contain" style={[{ position: 'absolute', width: box, height: box }, place]} />
  );
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ width: size, height: size * 0.62 }}>
      {tile(left, side, { left: 0, bottom: 0, transform: [{ rotate: '-10deg' }] })}
      {tile(right, side, { right: 0, bottom: 0, transform: [{ rotate: '10deg' }] })}
      {tile(centre, front, { left: (size - front) / 2, top: 0 })}
      {more > 0 ? (
        <View style={{ position: 'absolute', right: -6, top: -6, minWidth: 28, height: 24, paddingHorizontal: 7, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.content }}>
          <Txt variant="caption" style={{ color: t.color.white, fontWeight: '700' }}>+{more}</Txt>
        </View>
      ) : null}
    </View>
  );
}
