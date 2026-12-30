/** A part of Home below the first screen: grey shapes until it is nearly reached (lib/home-reach.ts). */
import { memo, type ReactNode } from 'react';
import { View } from 'react-native';
import { useTheme } from '@/lib/theme';
import { useHomeReach } from '@/lib/home-reach';
import { useGround } from '@/components/home-cards';
import { NoEntrance } from '@/components/ui';

/** Still, not shimmering: a shimmer redraws on every frame of the scroll that shows it. */
const Shapes = memo(function Shapes() {
  const ground = useGround();
  const t = useTheme();
  return (
    <View accessibilityLabel="Loading more" accessibilityRole="progressbar" style={{ gap: 12 }}>
      <View style={[ground, { height: 20, width: '38%', borderRadius: 10, marginTop: t.spacing.md }]} />
      <View style={[ground, { height: 150 }]} />
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={[ground, { flex: 1, height: 150 }]} />
        <View style={[ground, { flex: 1, height: 150 }]} />
      </View>
    </View>
  );
});

/** `children` is a function so nothing in it exists before its turn. */
export function LaterPart({ part, children }: { part: number; children: () => ReactNode }) {
  const here = useHomeReach((s) => s.reached >= part);
  const next = useHomeReach((s) => s.reached === part - 1);
  // No entrance: a card fading in under a moving finger reads as a glitch.
  if (here) return <NoEntrance>{children()}</NoEntrance>;
  return next ? <Shapes /> : null;
}
