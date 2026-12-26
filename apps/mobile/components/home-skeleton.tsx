/**
 * Home's loading state, drawn in the shape of Home, so the content lands where
 * the eye already is: level → needs you first → four shortcuts → four data cards.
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
    <View style={{ gap: t.spacing.md }} accessibilityLabel="Loading your home" accessibilityRole="progressbar">
      <View style={[outline, row, { paddingVertical: 10, paddingLeft: 12, paddingRight: 18 }]}>
        <Skeleton height={72} width={72} radius={24} />
        <View style={{ flex: 1, gap: 9 }}>
          <Skeleton height={18} width="46%" />
          <Skeleton height={8} radius={4} />
          <Skeleton height={11} width="62%" />
        </View>
      </View>

      <View style={[outline, { padding: 16, gap: 14 }]}>
        <View style={row}>
          <Skeleton height={52} width={52} radius={26} />
          <View style={{ flex: 1, gap: 8 }}>
            <Skeleton height={11} width="34%" />
            <Skeleton height={16} width="58%" />
            <Skeleton height={11} width="48%" />
          </View>
        </View>
        <Skeleton height={46} radius={23} />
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
