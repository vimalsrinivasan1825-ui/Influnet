/**
 * One project in a list: its object, what it is, who with and for how much, then
 * how far along and whose move.
 *
 * Pass both the title and the id: this card and the project's own screen must
 * feed lib/project-icon.ts the same way, or one project wears two faces.
 *
 * A date shows only when one was set, and turns amber inside three days. An
 * "overdue" label on a deadline nobody chose would be a scolding for nothing.
 */
import { View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { flowOf } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { formatCurrency } from '@/lib/format';
import { lookForProject } from '@/lib/project-icon';
import { ProjectIcon } from '@/components/project-cover';
import { Badge, Card, PressableScale, ProgressBar, Txt } from '@/components/ui';

export interface ProjectCardData {
  id: string;
  title: string;
  status: string;
  current_stage: string;
  flow_key?: string | null;
  budget: number | null;
  due_date?: string | null;
  created_at?: string | null;
  partner: string;
  /** Resolved by the caller from styleForStatus. */
  statusLabel: string;
  statusFg: string;
  statusBg: string;
  /** True when this side is the one holding the project up. */
  yourMove?: boolean;
}

/** Whole days until the deadline. Negative once it has passed; null with none. */
function daysUntil(due?: string | null): number | null {
  if (!due) return null;
  const ms = new Date(due).getTime();
  if (Number.isNaN(ms)) return null;
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  return Math.round((new Date(ms).setHours(0, 0, 0, 0) - start.getTime()) / 86_400_000);
}

function dueLabel(days: number | null): string | null {
  if (days === null) return null;
  if (days < 0) return `${Math.abs(days)} ${Math.abs(days) === 1 ? 'day' : 'days'} overdue`;
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  return `Due in ${days} days`;
}

export function ProjectCard({ data, onPress }: { data: ProjectCardData; onPress: () => void }) {
  const t = useTheme();

  const look = lookForProject(data.title, data.id);
  const flow = flowOf({ flow_key: data.flow_key });
  const index = flow.stages.indexOf(data.current_stage);
  // An unknown stage means this build and the database disagree about the
  // flow. Reporting it as step zero of twelve would be a claim; reporting no
  // progress at all is the truth.
  const known = index >= 0;
  const step = known ? index + 1 : null;
  const progress = known ? step! / flow.stages.length : 0;

  const days = daysUntil(data.due_date);
  const due = dueLabel(days);
  const late = days !== null && days <= 3;

  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${data.title} with ${data.partner}. ${data.statusLabel}.${
        step ? ` Step ${step} of ${flow.stages.length}.` : ''
      }${due ? ` ${due}.` : ''}`}
    >
      <Card style={{ borderRadius: 28, padding: 16, gap: 16 }}>
        <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
          <ProjectIcon look={look} size={68} />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Txt variant="title3" numberOfLines={2}>
              {data.title}
            </Txt>
            <Txt variant="footnote" tone="muted" numberOfLines={1}>
              {[data.partner, data.budget ? formatCurrency(data.budget) : null].filter(Boolean).join(' · ')}
            </Txt>
          </View>
          <ChevronRight size={18} color={t.color.contentMuted} />
        </View>

        {known ? (
          <ProgressBar progress={progress} color={t.color.content} style={{ backgroundColor: t.color.hairline }} />
        ) : null}

        {/* One line under the bar: where it stands, and the date only when
            someone set one. */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm, marginTop: known ? -6 : 0 }}>
          <Badge label={data.yourMove ? 'Your move' : data.statusLabel} fg={data.yourMove ? t.color.white : data.statusFg} bg={data.yourMove ? t.color.content : data.statusBg} />
          <View style={{ flex: 1 }} />
          {due ? (
            <Txt variant="caption" numberOfLines={1} style={{ fontWeight: '700', color: late ? t.color.warn : t.color.contentSoft }}>
              {due}
            </Txt>
          ) : step ? (
            <Txt variant="caption" tone="muted">
              Step {step} of {flow.stages.length}
            </Txt>
          ) : null}
        </View>
      </Card>
    </PressableScale>
  );
}
