/**
 * Everything else waiting on a decision, as plain rows on the page.
 *
 * Replaces the "You have N things to review" card: a row per item says the same
 * thing in the order it matters, and every row goes to its own place instead of
 * one shared "Review now" button that only ever opened the first.
 */
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { Txt } from '@/components/ui';

export interface InboxItem {
  key: string;
  icon: ReactNode;
  /** How many decisions this row stands for. */
  count: number;
  title: string;
  body: string;
  /** Button label when this item leads the screen instead of being a row. */
  button: string;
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
