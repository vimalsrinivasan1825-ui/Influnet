/**
 * The "this just happened for the first time" card: first view, first request,
 * first project, first payment. At most four in an account's life (see
 * lib/use-first-milestone.ts). A 3D scene of what happened.
 *
 * A card and not a toast: it usually happens while the app is shut, so it waits
 * on Home until it is closed or followed. Both mark it as seen.
 */
import { Pressable, useWindowDimensions, View, type ImageSourcePropType } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { X } from 'lucide-react-native';
import { FIRST_ART, HOME_ART } from '@/lib/home-art';
import { useTheme } from '@/lib/theme';
import type { Milestone, MilestoneKey } from '@/lib/use-first-milestone';
import { Button, Txt } from '@/components/ui';

const ART: Record<MilestoneKey, ImageSourcePropType> = {
  first_view: HOME_ART.views,
  first_request: FIRST_ART.request,
  first_project: FIRST_ART.project,
  first_payment: FIRST_ART.payment,
};

export function HomeMilestoneCard({ milestone, onAcknowledge }: { milestone: Milestone; onAcknowledge: () => void }) {
  const t = useTheme();
  const router = useRouter();
  const art = ART[milestone.key];
  const size = useWindowDimensions().width < 350 ? 68 : 88;
  return (
    <View style={[{ padding: 18, gap: 16, borderRadius: t.radii.xl, backgroundColor: t.color.surfaceCard }, t.shadows.card]}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 14 }}>
        <Image source={art} contentFit="contain" accessible={false} style={{ width: size, height: size }} />
        <View style={{ flex: 1, gap: 3, alignSelf: 'center' }}>
          <Txt variant="title3">{milestone.title}</Txt>
          <Txt variant="footnote" tone="soft">{milestone.body}</Txt>
        </View>
        <Pressable onPress={onAcknowledge} accessibilityRole="button" accessibilityLabel="Close" hitSlop={12}>
          <X size={20} color={t.color.contentMuted} />
        </Pressable>
      </View>
      <Button
        label={milestone.cta}
        size="md"
        onPress={() => {
          onAcknowledge();
          router.push(milestone.href as never);
        }}
      />
    </View>
  );
}
