/**
 * Home's loading state, drawn in the shape of Home, so the content lands where
 * the eye already is: money → four shortcuts → the data cards. The coloured top
 * above it draws its own (home-hero.tsx).
 *
 * Rarely seen: launch loads Home behind the splash (lib/home-data.ts), so this
 * is mostly for a pull from a dead cache or a slow first sign-in.
 */
import { View } from 'react-native';
import { useTheme } from '@/lib/theme';
import { Skeleton } from '@/components/ui';

export function HomeSkeleton() {
  const t = useTheme();
  const outline = { backgroundColor: t.color.surfaceCard, borderRadius: t.radii.xl, ...t.shadows.card };
  const row = { flexDirection: 'row', alignItems: 'center', gap: 14 } as const;

  return (
    <View style={{ gap: t.spacing.md }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[outline, row, { padding: 16 }]}>
        <View style={{ flex: 1, gap: 10 }}>
          <Skeleton height={11} width="42%" />
          <Skeleton height={26} width="66%" />
          <Skeleton height={11} width="50%" />
        </View>
        <Skeleton height={84} width={84} radius={24} />
      </View>

      <View style={{ flexDirection: 'row', gap: 9 }}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={[outline, { flex: 1, borderRadius: 20, alignItems: 'center', gap: 9, paddingTop: 13, paddingBottom: 12 }]}>
            <Skeleton height={32} width={32} radius={10} />
            <Skeleton height={10} width="60%" />
          </View>
        ))}
      </View>

      {[0, 1].map((r) => (
        <View key={r} style={{ flexDirection: 'row', gap: 12 }}>
          {[0, 1].map((i) => (
            <View key={i} style={[outline, { flex: 1, borderRadius: 24, minHeight: 124, padding: 14, gap: 10 }]}>
              <Skeleton height={11} width="60%" />
              <Skeleton height={20} width="74%" />
              <Skeleton height={11} width="50%" />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
