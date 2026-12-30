/**
 * Every network a creator can add, stacked like the badges at the top of Home: one
 * in front, the rest smaller around it. In colour once connected and
 * grey until then, so the card shows what is still missing (owner, 2026-12-30).
 * The three-tile version with "+2" is social-stack.tsx.
 */
import { View } from 'react-native';
import { Image } from 'expo-image';
import { SOCIAL_NETWORKS } from '@influnet/core';
import { SOCIAL_ART } from '@/lib/home-art';

/** Connected ones first, so they stand nearest the front. */
export function stackOrder(connected: string[]) {
  const all = SOCIAL_NETWORKS.map((n) => ({ key: n.key as string, label: n.label, on: connected.includes(n.key) })).filter((n) => SOCIAL_ART[n.key]);
  return [...all.filter((n) => n.on), ...all.filter((n) => !n.on)];
}

/**
 * `width` is the whole stack's; it stands on its bottom edge. Three in front, and the
 * last two look out over them: five in a row hid the grey ones in this little room.
 */
export function NetworkStack({ connected, width }: { connected: string[]; width: number }) {
  const w = width;
  // Size, middle from the left, bottom, and which is in front.
  const places = [
    [0.44, 0.5, 0, 5],
    [0.34, 0.17, 0, 4],
    [0.34, 0.83, 0, 4],
    [0.32, 0.31, 0.29, 3],
    [0.32, 0.69, 0.29, 3],
  ];
  return (
    <View pointerEvents="none" style={{ width: w, height: w * 0.61 }}>
      {stackOrder(connected).slice(0, places.length).map((n, i) => {
        const [size, x, bottom, zIndex] = places[i];
        return (
          <Image key={n.key} source={SOCIAL_ART[n.key][n.on ? 'on' : 'off']} contentFit="contain" accessible={false} style={{ position: 'absolute', left: w * (x - size / 2), bottom: w * bottom, width: w * size, height: w * size, zIndex }} />
        );
      })}
    </View>
  );
}
