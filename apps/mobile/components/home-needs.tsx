/**
 * What is waiting on someone: the list Home's top (home-hero.tsx) and the opening
 * card (lib/today.ts) both read, and four small cards that say how much of each
 * there is and jump there.
 */
import { View, type ImageSourcePropType } from 'react-native';
import { Image } from 'expo-image';
import { useTheme } from '@/lib/theme';
import { PressableScale, Txt } from '@/components/ui';

export interface Need {
  key: string;
  /** The 3D object for what it is: a contract, a list, a letter. */
  art: ImageSourcePropType;
  title: string;
  body: string;
  button: string;
  onPress: () => void;
}

export interface Shortcut {
  key: string;
  art: ImageSourcePropType;
  label: string;
  count: number;
  onPress: () => void;
}

export function NeedShortcuts({ items }: { items: Shortcut[] }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 9 }}>
      {items.map((s) => (
        <PressableScale
          key={s.key}
          onPress={s.onPress}
          accessibilityRole="button"
          accessibilityLabel={`${s.label}, ${s.count || 'none'} waiting`}
          style={{ flex: 1 }}
        >
          <View style={[{ alignItems: 'center', gap: 6, paddingTop: 12, paddingBottom: 10, paddingHorizontal: 3, borderRadius: 20, backgroundColor: t.color.surfaceCard }, t.shadows.card]}>
            <Image source={s.art} contentFit="contain" accessible={false} style={{ width: 46, height: 46 }} />
            <Txt variant="caption" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ fontWeight: '500' }}>{s.label}</Txt>
            {s.count > 0 ? (
              <View style={{ position: 'absolute', top: 6, right: 7, minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: 10, borderWidth: 1.5, borderColor: t.color.surfaceCard, backgroundColor: t.color.brand, alignItems: 'center', justifyContent: 'center' }}>
                <Txt variant="caption" style={{ color: t.color.white, fontSize: 11, lineHeight: 14, fontWeight: '600' }}>{s.count > 99 ? '99+' : s.count}</Txt>
              </View>
            ) : null}
          </View>
        </PressableScale>
      ))}
    </View>
  );
}
