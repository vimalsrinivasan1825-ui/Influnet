/**
 * Home's section heading: a plain ink title with one quiet link on the right.
 *
 * Sections on Home are told apart by a heading and space, not by putting each
 * one in its own box. Only three things on the screen are cards: the next
 * move, the money, and a project you can open.
 */
import { Pressable, View } from 'react-native';
import { useTheme } from '@/lib/theme';
import { Txt } from '@/components/ui';

export function HomeSection({
  title,
  action,
  onAction,
}: {
  title: string;
  action?: string;
  onAction?: () => void;
}) {
  const t = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: t.spacing.xl,
        marginBottom: t.spacing.md,
      }}
    >
      <Txt variant="title2" accessibilityRole="header" style={{ fontSize: 19, lineHeight: 24 }}>
        {title}
      </Txt>
      {action && onAction ? (
        <Pressable
          onPress={onAction}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel={`${action}, ${title}`}
          style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}
        >
          <Txt variant="footnote" tone="soft" style={{ fontWeight: '700' }}>
            {action}
          </Txt>
        </Pressable>
      ) : null}
    </View>
  );
}
