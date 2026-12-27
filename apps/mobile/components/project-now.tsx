/**
 * The pieces every project screen is drawn from: the job card, the step rail,
 * a project in a list, and the line from start to finish. What they say comes
 * from projectMoment() and projectPath() in packages/core.
 */
import type { ReactNode } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { Check, ChevronRight } from 'lucide-react-native';
import { projectPath, type MomentProject, type ProjectAct, type ProjectMoment, type ProjectPath } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { MOMENT_ART } from '@/lib/project-view';
import { lookForProject } from '@/lib/project-icon';
import { ProjectIcon } from '@/components/project-cover';
import { Button, Card, GradientCard, PressableScale, Txt } from '@/components/ui';

/** The dark end of the job card's pink. */
const DEEP = '#8d0650';

/**
 * The one coloured card on the page: what to do now. Coloured when it is your
 * turn or the work is finished, quiet while the other side has it.
 */
export function NowCard<A extends string = ProjectAct>({ moment, label, title, line, busy, error, onAct, action, children }: {
  moment: ProjectMoment<A>;
  label: string;
  /** The list shows the job as `line` under the project's own name. */
  title?: string;
  line?: string;
  busy?: A | null;
  error?: string | null;
  onAct?: (act: A) => void;
  /** One button of the list's own, in place of the job's. */
  action?: { label: string; onPress: () => void };
  children?: ReactNode;
}) {
  const t = useTheme();
  const narrow = useWindowDimensions().width < 360;
  const loud = moment.turn === 'you' || (moment.turn === 'none' && moment.art === 'trophy');
  const ink = loud ? t.color.white : t.color.content;
  const soft = loud ? t.color.white : t.color.contentSoft;
  const art = narrow ? 88 : 112;
  const frame = (art * 136) / 112;

  const button = (b: { label: string; act: A }, second: boolean) => (
    <Button
      key={b.act}
      label={b.label}
      size={second ? 'md' : 'lg'}
      variant={loud ? 'brand' : 'secondary'}
      loading={busy === b.act}
      disabled={!!busy}
      onPress={() => onAct?.(b.act)}
      style={loud
        ? { backgroundColor: second ? 'rgba(255,255,255,0.18)' : t.color.white, minHeight: second ? 48 : 54 }
        : { borderWidth: 0, minHeight: 48 }}
      labelColor={loud && !second ? t.color.content : undefined}
    />
  );

  const inside = (
    <>
      <Image source={MOMENT_ART[moment.art]} contentFit="contain" accessible={false} style={{ position: 'absolute', right: 8 - (frame - art) / 2, top: 12 - (art * 4) / 112, width: frame, height: frame }} />
      <View style={{ paddingRight: art - 4, minHeight: art - 4, gap: 5 }}>
        <Txt variant="footnote" style={{ fontSize: 14, fontWeight: '600', color: soft }}>{label}</Txt>
        <Txt accessibilityRole="header" style={{ fontSize: 27, lineHeight: 31, fontWeight: '600', letterSpacing: -0.7, color: ink }}>
          {title ?? moment.title}
        </Txt>
      </View>
      <Txt variant="callout" style={{ fontWeight: '500', color: soft }}>{line ?? moment.line}</Txt>
      {moment.note && !title ? (
        <View style={{ borderRadius: 18, padding: 14, gap: 2, backgroundColor: loud ? 'rgba(0,0,0,0.24)' : t.color.surfaceCard }}>
          <Txt variant="footnote" style={{ fontWeight: '600', color: ink }}>{moment.note.by}</Txt>
          <Txt variant="callout" style={{ color: ink }}>{moment.note.body}</Txt>
        </View>
      ) : null}
      {children}
      {error ? (
        <View accessibilityLiveRegion="polite" style={{ borderRadius: 16, padding: 12, backgroundColor: loud ? 'rgba(0,0,0,0.3)' : t.color.dangerSoft }}>
          <Txt variant="footnote" style={{ color: loud ? t.color.white : t.color.danger }}>{error}</Txt>
        </View>
      ) : null}
      {action ? (
        <Button label={action.label} variant="brand" onPress={action.onPress} labelColor={t.color.content} style={{ backgroundColor: t.color.white, minHeight: 52 }} />
      ) : onAct && (moment.primary || moment.secondary) ? (
        <View style={{ gap: 8 }}>
          {moment.primary ? button(moment.primary, false) : null}
          {moment.secondary ? button(moment.secondary, true) : null}
        </View>
      ) : null}
    </>
  );

  return loud
    ? <GradientCard radius={30} colors={[DEEP, t.color.brand]}>{inside}</GradientCard>
    : <View style={{ borderRadius: 30, padding: t.spacing.xl, gap: t.spacing.lg, overflow: 'hidden', backgroundColor: t.color.surface }}>{inside}</View>;
}

/** Agree, Create, Review, Pay. */
export function StepRail({ path }: { path: ProjectPath }) {
  const t = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={path.steps[path.step] ? `Step ${path.step + 1} of ${path.steps.length}, ${path.steps[path.step]}` : 'All steps done'}
      style={{ flexDirection: 'row', gap: 6 }}
    >
      {path.steps.map((s, i) => (
        <View key={s} style={{ flex: 1, gap: 6 }}>
          <View style={{ height: 7, borderRadius: 4, backgroundColor: i < path.step ? t.color.content : i === path.step ? t.color.brand : t.color.surface }} />
          <Txt variant="footnote" numberOfLines={1} style={{ fontWeight: '600', color: i < path.step ? t.color.content : i === path.step ? t.color.brand : t.color.contentMuted }}>{s}</Txt>
        </View>
      ))}
    </View>
  );
}

/** One project in a list: its picture, who and how much, whose turn, how far. */
export function ProjectListCard({ project, moment, meta, onPress }: {
  project: MomentProject & { id: string };
  moment: ProjectMoment;
  meta: string;
  onPress: () => void;
}) {
  const t = useTheme();
  const path = projectPath(project);
  const mine = moment.turn === 'you';
  const status = mine ? `Your turn: ${moment.title}` : moment.title;
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel={`${project.title}. ${meta}. ${status}`}>
      <Card style={{ borderRadius: 26, padding: 14, gap: 12 }}>
        <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
          <ProjectIcon look={lookForProject(project.title, project.id)} size={64} />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Txt variant="title3" numberOfLines={2}>{project.title}</Txt>
            {meta ? <Txt variant="footnote" tone="muted" numberOfLines={1}>{meta}</Txt> : null}
            <Txt variant="footnote" numberOfLines={2} style={{ fontWeight: '600', color: mine ? t.color.brand : t.color.contentSoft }}>{status}</Txt>
          </View>
        </View>
        {moment.turn !== 'none' && path.step >= 0 ? (
          <View style={{ flexDirection: 'row', gap: 4 }}>
            {path.steps.map((s, i) => (
              <View key={s} style={{ flex: 1, height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: i < path.step ? t.color.content : t.color.surface }}>
                {i === path.step ? <View style={{ width: '50%', height: 6, backgroundColor: t.color.brand }} /> : null}
              </View>
            ))}
          </View>
        ) : null}
      </Card>
    </PressableScale>
  );
}

/** From start to finish. Each line opens what was sent in it. */
export function PathList({ path, onOpen }: { path: ProjectPath; onOpen: (stages: string[]) => void }) {
  const t = useTheme();
  return (
    <View>
      {path.lines.map((l, i) => {
        const done = l.state === 'done' || l.state === 'skipped';
        const now = l.state === 'now';
        const when = now ? 'Now' : l.state === 'skipped' ? 'Skipped' : l.at ? new Date(l.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '';
        const tone = done || now ? t.color.content : t.color.contentMuted;
        return (
          <Pressable
            key={l.label}
            disabled={!done && !now}
            onPress={() => onOpen(l.stages)}
            accessibilityRole="button"
            accessibilityLabel={[l.label, now ? 'happening now' : done ? when || 'done' : 'not started'].join(', ')}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, opacity: pressed ? 0.6 : 1 })}
          >
            {i < path.lines.length - 1 ? <View style={{ position: 'absolute', left: 13, top: 38, height: 20, width: 2, backgroundColor: t.color.hairlineStrong }} /> : null}
            <View
              style={{
                width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
                backgroundColor: done ? t.color.content : t.color.surfaceCard,
                borderWidth: now ? 8 : 2, borderColor: now ? t.color.brand : done ? t.color.content : t.color.hairlineStrong,
              }}
            >
              {done ? <Check size={15} color={t.color.white} strokeWidth={3} /> : null}
            </View>
            <Txt variant="callout" style={{ flex: 1, fontWeight: now ? '600' : '500', color: tone }}>{l.label}</Txt>
            <Txt variant="footnote" tone="muted">{when}</Txt>
            {done || now ? <ChevronRight size={16} color={t.color.contentMuted} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** A full-width row with a chevron, for the quiet links at the foot of a page. */
export function LinkRow({ title, note, danger, onPress }: { title: string; note?: string; danger?: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, paddingVertical: 8, borderTopWidth: 1, borderTopColor: t.color.hairline, opacity: pressed ? 0.6 : 1 })}
    >
      <View style={{ flex: 1, gap: 1 }}>
        <Txt variant="bodyStrong" tone={danger ? 'danger' : 'default'}>{title}</Txt>
        {note ? <Txt variant="footnote" tone="muted">{note}</Txt> : null}
      </View>
      <ChevronRight size={18} color={t.color.contentMuted} />
    </Pressable>
  );
}
