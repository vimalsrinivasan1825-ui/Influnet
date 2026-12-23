/**
 * Every stage of a project as one numbered rail: done in ink, the current one
 * ringed, the rest pale. A row opens its stage.
 */
import { Pressable, View } from 'react-native';
import { Check, SkipForward } from 'lucide-react-native';
import type { StageFlow } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { Txt } from '@/components/ui';

export interface StageProgressEntry {
  completed?: boolean;
  skipped?: boolean;
  owner_signoff_at?: string | null;
  creator_signoff_at?: string | null;
  completed_at?: string | null;
}

const shortDay = (iso?: string | null) => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

const DOT = 34;

export function StageRail({
  flow,
  currentStage,
  stageProgress,
  finished,
  note,
  onOpenStage,
}: {
  flow: StageFlow;
  currentStage: string;
  stageProgress: Record<string, StageProgressEntry> | null | undefined;
  finished?: boolean;
  /** One line under the current stage: whose move it is. */
  note?: string | null;
  onOpenStage: (stage: string) => void;
}) {
  const t = useTheme();
  const current = flow.stages.indexOf(currentStage);

  return (
    <View>
      {flow.stages.map((stage, i) => {
        const entry = stageProgress?.[stage];
        const skipped = !!entry?.skipped;
        const done = !skipped && (finished || i < current || !!entry?.completed);
        const now = !finished && i === current;
        const last = i === flow.stages.length - 1;
        const label = flow.labels[stage] ?? stage;
        const side = skipped ? 'Skipped' : done ? shortDay(entry?.completed_at) : null;

        return (
          <Pressable
            key={stage}
            onPress={() => onOpenStage(stage)}
            accessibilityRole="button"
            accessibilityLabel={`Stage ${i + 1}, ${label}, ${skipped ? 'skipped' : done ? 'done' : now ? 'current' : 'not started'}`}
            style={({ pressed }) => ({ flexDirection: 'row', gap: 14, opacity: pressed ? 0.7 : 1 })}
          >
            <View style={{ width: DOT, alignItems: 'center' }}>
              <View
                style={{
                  width: DOT,
                  height: DOT,
                  borderRadius: DOT / 2,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: done || now ? t.color.content : t.color.surface,
                }}
              >
                {done ? (
                  <Check size={16} color={t.color.white} strokeWidth={3} />
                ) : skipped ? (
                  <SkipForward size={14} color={t.color.contentMuted} />
                ) : (
                  <Txt style={{ fontSize: 13, lineHeight: 17, fontWeight: '800', color: now ? t.color.white : t.color.contentMuted }}>{i + 1}</Txt>
                )}
              </View>
              {!last ? <View style={{ flex: 1, width: 2, minHeight: 12, backgroundColor: i < current || finished ? t.color.content : t.color.hairlineStrong }} /> : null}
            </View>
            <View style={{ flex: 1, minHeight: DOT, paddingBottom: last ? 0 : 14, justifyContent: 'flex-start' }}>
              <View style={{ minHeight: DOT, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Txt variant="callout" numberOfLines={1} style={{ flex: 1, fontWeight: now ? '800' : done ? '600' : '500', color: done || now ? t.color.content : t.color.contentMuted }}>
                  {label}
                </Txt>
                {side ? (
                  <Txt variant="footnote" tone="muted">
                    {side}
                  </Txt>
                ) : null}
                {now ? <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: t.color.brand }} /> : null}
              </View>
              {now && note ? (
                <Txt variant="footnote" tone="muted">
                  {note}
                </Txt>
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
