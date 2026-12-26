/** Things still to do that nobody is waiting on, as plain rows: one tap, one place each. */
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { Txt } from '@/components/ui';

export interface InboxItem {
  key: string;
  icon: ReactNode;
  title: string;
  body: string;
  onPress: () => void;
}

export function HomeInbox({ items }: { items: InboxItem[] }) {
  const t = useTheme();
  return (
    <View>
      {items.map((item, i) => (
        <Pressable
          key={item.key}
          onPress={item.onPress}
          accessibilityRole="button"
          accessibilityLabel={`${item.title}. ${item.body}`}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 14,
            minHeight: 64,
            paddingVertical: 11,
            borderTopWidth: i > 0 ? 1 : 0,
            borderTopColor: t.color.hairline,
            opacity: pressed ? 0.5 : 1,
          })}
        >
          <View
            style={{
              width: 42,
              height: 42,
              borderRadius: 21,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: t.color.surface,
            }}
          >
            {item.icon}
          </View>
          <View style={{ flex: 1, gap: 1 }}>
            <Txt variant="bodyStrong" numberOfLines={1}>
              {item.title}
            </Txt>
            <Txt variant="footnote" tone="muted" numberOfLines={1}>
              {item.body}
            </Txt>
          </View>
          <ChevronRight size={18} color={t.color.contentMuted} />
        </Pressable>
      ))}
    </View>
  );
}
