/**
 * Influnet Pro as a gold bar with a slow shine. Profile, Settings, Home and
 * the side menu use it. Draws nothing where plans do not exist (paid plans off, or a brand).
 */
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronRight, Crown } from 'lucide-react-native';
import { useEntitlements } from '@/lib/use-entitlements';
import { HIDE_PRO_PURCHASE } from '@/lib/use-upgrade';
import { PressableScale, Txt } from '@/components/ui';
import { GOLD, GoldGround } from '@/components/pro/gold';

const INK = GOLD.ink;

export function ProBar({ offerOnly = false, onOpen, paused = false, compact = false }: {
  /** Only where Pro can be bought and is not yet. */
  offerOnly?: boolean;
  /** Given the way in, to run when it is ready to: the side menu closes first. */
  onOpen?: (open: () => void) => void;
  /** Out of sight for now: no shine. */
  paused?: boolean;
  /** Lower, for the side menu, where everything has to fit. */
  compact?: boolean;
}) {
  const router = useRouter();
  const { isPro, enabled, entitlements } = useEntitlements();

  if (!enabled || !entitlements || entitlements.billingApplies === false) return null;
  if (offerOnly && (isPro || HIDE_PRO_PURCHASE)) return null;
  const line = isPro ? 'Everything is unlocked' : HIDE_PRO_PURCHASE ? 'You’re on the Free plan' : 'See what you get';

  const disc = compact ? 34 : 42;

  return (
    <PressableScale onPress={() => {
        const open = () => router.push('/billing');
        if (onOpen) onOpen(open);
        else open();
      }} accessibilityRole="button" accessibilityLabel={`Influnet Pro. ${line}.`}>
      <View style={{ borderRadius: 24, boxShadow: '0px 8px 20px -8px rgba(217,152,28,0.7)' }}>
        <View style={{ borderRadius: 24, overflow: 'hidden', borderWidth: 1, borderColor: GOLD.edge, flexDirection: 'row', alignItems: 'center', gap: compact ? 12 : 14, paddingVertical: compact ? 7 : 12, paddingLeft: 14, paddingRight: 16 }}>
          <GoldGround paused={paused} />
          <View style={{ width: disc, height: disc, borderRadius: disc / 2, backgroundColor: INK, alignItems: 'center', justifyContent: 'center' }}>
            <Crown size={disc / 2} color="#FFD866" />
          </View>
          <View style={{ flex: 1 }}>
            <Txt variant={compact ? 'callout' : 'title3'} style={{ color: INK, fontWeight: '600' }}>Influnet Pro</Txt>
            <Txt variant={compact ? 'caption' : 'footnote'} style={{ color: INK, fontWeight: '500' }}>{line}</Txt>
          </View>
          <ChevronRight size={20} color={INK} />
        </View>
      </View>
    </PressableScale>
  );
}
