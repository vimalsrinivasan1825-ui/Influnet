/**
 * Home's loading state, drawn in the shape of Home, so the content lands where
 * the eye already is:
 *
 *   next move (white card) → two rows → money (ink card) → project rail
 *
 * Rarely seen: launch loads Home behind the splash (lib/home-data.ts), so this
 * is mostly for a pull from a dead cache or a slow first sign-in.
 */
import { View } from 'react-native';
import { useTheme } from '@/lib/theme';
import { Skeleton } from '@/components/ui';

export function HomeSkeleton() {
  const t = useTheme();
  const outline = { borderWidth: 1, borderColor: t.color.hairline, backgroundColor: t.color.surfaceCard } as const;
  // Blocks sitting on the ink card.
  const onInk = 'rgba(255,255,255,0.14)';

  return (
    <View style={{ gap: t.spacing.md }} accessibilityLabel="Loading your home" accessibilityRole="progressbar">
      <View style={[outline, { borderRadius: t.radii.xl, padding: 20, gap: 18 }]}>
        <View style={{ flexDirection: 'row', gap: 14 }}>
          <Skeleton height={60} width={60} radius={16} />
          <View style={{ flex: 1, gap: 9, paddingTop: 3 }}>
            <Skeleton height={11} width="32%" />
            <Skeleton height={20} width="84%" radius={8} />
            <Skeleton height={11} width="56%" />
          </View>
        </View>
        <Skeleton height={6} radius={3} />
        <Skeleton height={54} radius={27} />
      </View>

      <View>
        {[0.58, 0.44].map((w, i) => (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, height: 64 }}>
            <Skeleton height={42} width={42} radius={21} />
            <View style={{ flex: 1, gap: 8 }}>
              <Skeleton height={13} width={`${Math.round(w * 100)}%` as `${number}%`} />
              <Skeleton height={10} width={`${Math.round(w * 80)}%` as `${number}%`} />
            </View>
          </View>
        ))}
      </View>

      <View style={{ backgroundColor: t.color.content, borderRadius: t.radii.xl, padding: 22, gap: 12, height: 220 }}>
        <Skeleton height={11} width="38%" tone={onInk} />
        <Skeleton height={34} width="56%" radius={9} tone={onInk} />
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
          {[24, 40, 30, 52, 36, 64].map((h, i) => (
            <View key={i} style={{ flex: 1 }}>
              <Skeleton height={h} radius={7} tone={onInk} />
            </View>
          ))}
        </View>
      </View>

      <Skeleton height={18} width={130} radius={7} style={{ marginTop: t.spacing.xl }} />
      <View style={{ flexDirection: 'row', gap: t.spacing.md, marginRight: -t.spacing.screen, overflow: 'hidden' }}>
        {[0, 1].map((i) => (
          <View key={i} style={[outline, { width: 236, borderRadius: t.radii.lg, padding: 16, gap: 16 }]}>
            <View style={{ flexDirection: 'row', gap: 11 }}>
              <Skeleton height={42} width={42} radius={11} />
              <View style={{ flex: 1, gap: 8, paddingTop: 4 }}>
                <Skeleton height={13} width="80%" />
                <Skeleton height={10} width="52%" />
              </View>
            </View>
            <Skeleton height={5} radius={3} />
          </View>
        ))}
      </View>
    </View>
  );
}
