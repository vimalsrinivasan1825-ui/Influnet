/**
 * The top of Home: the one thing that needs you first, as a card with its own
 * button, then four small cards that say how much else is waiting and jump there.
 */
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { ArrowRight } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { FlatIcon, type FlatIconName } from '@/components/flat-icon';
import { Button, PressableScale, Txt } from '@/components/ui';

export interface Need {
  key: string;
  /** A face, a project's object or an icon, about 52 points. */
  mark: ReactNode;
  title: string;
  body: string;
  button: string;
  onPress: () => void;
}

export function NeedsFirstCard({ need }: { need: Need }) {
  const t = useTheme();
  return (
    <View style={[{ backgroundColor: t.color.surfaceCard, borderRadius: t.radii.xl, padding: 16, gap: 14 }, t.shadows.card]}>
      <Pressable
        onPress={need.onPress}
        accessibilityRole="button"
        accessibilityLabel={`Needs you first: ${need.title}. ${need.body}`}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, opacity: pressed ? 0.6 : 1 })}
      >
        {need.mark}
        <View style={{ flex: 1, gap: 1 }}>
          <Txt variant="footnote" style={{ color: t.color.brand, fontWeight: '700' }}>Needs you first</Txt>
          <Txt variant="title3" numberOfLines={2}>{need.title}</Txt>
          <Txt variant="footnote" tone="muted" numberOfLines={2}>{need.body}</Txt>
        </View>
      </Pressable>
      <Button
        variant="brand"
        size="md"
        label={need.button}
        onPress={need.onPress}
        icon={<ArrowRight size={18} color={t.color.white} />}
        iconPosition="right"
      />
    </View>
  );
}

export interface Shortcut {
  key: string;
  icon: FlatIconName;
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
          <View style={[{ alignItems: 'center', gap: 7, paddingTop: 13, paddingBottom: 10, paddingHorizontal: 3, borderRadius: 20, backgroundColor: t.color.surfaceCard }, t.shadows.card]}>
            <FlatIcon name={s.icon} size={32} />
            <Txt variant="caption" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ fontWeight: '700' }}>{s.label}</Txt>
            {s.count > 0 ? (
              <View style={{ position: 'absolute', top: 6, right: 7, minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: 10, borderWidth: 1.5, borderColor: t.color.surfaceCard, backgroundColor: t.color.brand, alignItems: 'center', justifyContent: 'center' }}>
                <Txt variant="caption" style={{ color: t.color.white, fontSize: 11, lineHeight: 14, fontWeight: '800' }}>{s.count > 99 ? '99+' : s.count}</Txt>
              </View>
            ) : null}
          </View>
        </PressableScale>
      ))}
    </View>
  );
}
