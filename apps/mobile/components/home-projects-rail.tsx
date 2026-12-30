/**
 * Live projects as a swipeable rail: who it is with, what happens next, and how
 * far along it is.
 *
 * One rail replaced three things that each described the same projects — the
 * "Also waiting on you" cards, the "Waiting on others" list and a six-step
 * count strip. Whose move it is and how long it has been quiet are marks on the
 * project, not reasons to list it twice.
 */
import { View } from 'react-native';
// gesture-handler's ScrollView, so a horizontal drag beats the tab swipe.
import { ScrollView } from 'react-native-gesture-handler';
import { useTheme } from '@/lib/theme';
import { useGround } from '@/components/home-cards';
import { ProjectIcon } from '@/components/project-cover';
import { PressableScale, ProgressBar, Txt } from '@/components/ui';

export interface RailProject {
  id: string;
  title: string;
  partner: string;
  nextAction: string;
  yourMove: boolean;
  /** Days with no activity; 0 when it is recent enough not to mention. */
  idleDays: number;
  stageIndex: number;
  stageTotal: number;
}

const CARD_WIDTH = 236;

export function HomeProjectsRail({
  projects,
  onOpen,
  flat,
}: {
  projects: RailProject[];
  onOpen: (id: string) => void;
  /** On a creator's Home, where the cards have a ground and no shadow. */
  flat?: boolean;
}) {
  const t = useTheme();
  const ground = useGround();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      // Room for the cards' shadows, which a ScrollView would cut off, taken
      // back by the margins so nothing around it moves.
      style={{ marginHorizontal: -t.spacing.screen, marginTop: -10, marginBottom: -38 }}
      contentContainerStyle={{ paddingHorizontal: t.spacing.screen, gap: t.spacing.md, paddingTop: 10, paddingBottom: 44 }}
    >
      {projects.map((p) => {
        const status = p.idleDays
          ? { label: `${p.idleDays} days quiet`, color: t.color.warn }
          : p.yourMove
            ? { label: 'Your move', color: t.color.brand }
            : { label: 'With them', color: t.color.contentMuted };
        return (
          <PressableScale
            key={p.id}
            onPress={() => onOpen(p.id)}
            accessibilityRole="button"
            accessibilityLabel={`${p.title} with ${p.partner}. ${status.label}: ${p.nextAction}. Stage ${p.stageIndex + 1} of ${p.stageTotal}.`}
            style={{ width: CARD_WIDTH }}
          >
            <View
              style={[{ flex: 1, backgroundColor: t.color.surfaceCard, borderRadius: t.radii.lg, padding: 16, gap: 14 }, flat ? ground : t.shadows.card]}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}>
                <ProjectIcon title={p.title} seed={p.id} size={42} />
                <View style={{ flex: 1, gap: 1 }}>
                  <Txt variant="callout" numberOfLines={1} style={{ fontWeight: '600' }}>
                    {p.title}
                  </Txt>
                  <Txt variant="footnote" tone="muted" numberOfLines={1}>
                    {p.partner}
                  </Txt>
                </View>
              </View>
              {/* Two lines reserved so every card in the rail ends level. */}
              <Txt variant="footnote" tone="soft" numberOfLines={2} style={{ minHeight: 36 }}>
                {p.nextAction}
              </Txt>
              <View style={{ gap: 8 }}>
                <ProgressBar progress={(p.stageIndex + 1) / p.stageTotal} color={t.color.content} style={{ backgroundColor: flat ? t.color.hairlineStrong : t.color.hairline }} />
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Txt variant="caption" style={{ color: status.color }}>
                    {status.label}
                  </Txt>
                  <Txt variant="caption" tone="muted">
                    {p.stageIndex + 1} of {p.stageTotal}
                  </Txt>
                </View>
              </View>
            </View>
          </PressableScale>
        );
      })}
    </ScrollView>
  );
}
