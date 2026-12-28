/**
 * "Update ready · Restart", sitting on top of the tab bar. Live app only, and only
 * for an update marked important (lib/update-policy.ts).
 *
 * It is part of the tab bar rather than placed above it: an earlier bar worked out
 * its own position and jumped whenever the tab bar or the keyboard moved.
 */
import { Pressable, View } from 'react-native';
import { RefreshCw, X } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { hideUpdateStrip, useUpdateStrip } from '@/lib/update-strip';
import { Txt } from '@/components/ui';

const TEXT = {
  ready: 'Update ready',
  restarting: 'Restarting…',
  stuck: 'Close Influnet and open it again',
};

export function UpdateStrip() {
  const t = useTheme();
  const { state, restart } = useUpdateStrip();
  if (state === 'hidden') return null;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        height: 44,
        marginBottom: 6,
        paddingLeft: 16,
        paddingRight: 6,
        borderRadius: 22,
        backgroundColor: t.color.surfaceCard,
        borderWidth: 1,
        borderColor: t.color.hairline,
        boxShadow: '0 8px 24px -10px rgba(23,20,29,0.25)',
      }}
    >
      <RefreshCw size={15} color={t.color.brand} />
      <Txt numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ flex: 1, fontSize: 14, lineHeight: 18, fontWeight: '600' }}>
        {TEXT[state]}
      </Txt>
      {state === 'ready' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Restart to update"
          onPress={restart}
          hitSlop={6}
          style={{ height: 32, paddingHorizontal: 14, borderRadius: 16, justifyContent: 'center', backgroundColor: t.color.brand }}
        >
          <Txt maxFontSizeMultiplier={1.2} style={{ fontSize: 13, lineHeight: 17, fontWeight: '700', color: t.color.white }}>Restart</Txt>
        </Pressable>
      ) : null}
      {state !== 'restarting' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Hide"
          onPress={hideUpdateStrip}
          hitSlop={6}
          style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}
        >
          <X size={16} color={t.color.contentMuted} />
        </Pressable>
      ) : null}
    </View>
  );
}
