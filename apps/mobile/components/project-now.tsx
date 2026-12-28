/**
 * The pieces every project screen is drawn from: the job card, the step rail,
 * a project in a list, and the line from start to finish. What they say comes
 * from projectMoment() and projectPath() in packages/core.
 */
import type { ReactNode } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { ArrowRight, CalendarDays, Camera, Check, ChevronRight, Clapperboard, Eye, FolderOpen, IndianRupee, PencilLine, Send, ThumbsUp, Undo2, type LucideIcon } from 'lucide-react-native';
import { afterAct, dueIn, projectPath, slideLabel, type MomentProject, type ProjectAct, type ProjectMoment, type ProjectPath } from '@influnet/core';
import { tileShadow, useTheme } from '@/lib/theme';
import { formatCurrency } from '@/lib/format';
import { MOMENT_ART } from '@/lib/project-view';
import { lookForProject } from '@/lib/project-icon';
import { ProjectIcon } from '@/components/project-cover';
import { PayMarks } from '@/components/payment-marks';
import { Button, Card, GradientCard, PressableScale, SlideToConfirm, Txt } from '@/components/ui';

/**
 * The card is the logo's pink, a touch brighter towards one corner. No lighter
 * than this: the white words on it have to stay readable.
 */
const BRIGHT = '#ec0b85';

/** What each button is about, at a glance. */
const ACT_ICON: Partial<Record<string, LucideIcon>> = {
  agree: ThumbsUp, write_plan: PencilLine, shoot_done: Camera, send_draft: Send, send_work: Send,
  approve_plan: Check, approve_draft: Check, approve_final: Check, approve_work: Check, confirm_payment: Check,
  pay: IndianRupee, sent_by_hand: IndianRupee,
};

/**
 * The one coloured card on the page: what to do now. Coloured when it is your
 * turn or the work is finished, quiet while the other side has it.
 */
export function NowCard<A extends string = ProjectAct>({ moment, label, title, line, next, busy, error, onAct, action, look, children }: {
  moment: ProjectMoment<A>;
  label: string;
  /** The list shows the job as `line` under the project's own name. */
  title?: string;
  line?: string;
  /** What follows the button, from afterAct(). */
  next?: string | null;
  busy?: A | null;
  error?: string | null;
  onAct?: (act: A) => void;
  /** One button of the list's own, in place of the job's. */
  action?: { label: string; onPress: () => void };
  /**
   * Opens the step with what was sent in it. `main` when the job is to approve that:
   * the yes and the change are then given there, under the work, not here unseen.
   */
  look?: { label: string; onPress: () => void; main?: boolean };
  children?: ReactNode;
}) {
  const t = useTheme();
  const narrow = useWindowDimensions().width < 360;
  const loud = moment.turn === 'you' || (moment.turn === 'none' && moment.art === 'trophy');
  const ink = loud ? t.color.white : t.color.content;
  const soft = loud ? t.color.white : t.color.contentSoft;
  const art = narrow ? 88 : 112;
  const frame = (art * 136) / 112;

  const button = (b: { label: string; act: A }, second: boolean) => {
    const slide = second ? null : slideLabel(b.act as ProjectAct);
    if (slide) return <SlideToConfirm key={b.act} label={slide} tone={loud ? 'light' : 'brand'} busy={busy === b.act} disabled={!!busy && busy !== b.act} onConfirm={() => onAct?.(b.act)} />;
    const Icon = second ? undefined : ACT_ICON[b.act];
    return (
    <Button
      key={b.act}
      label={b.label}
      icon={Icon ? <Icon size={19} strokeWidth={2.3} color={t.color.content} /> : undefined}
      size={second ? 'md' : 'lg'}
      variant={loud ? 'brand' : 'secondary'}
      loading={busy === b.act}
      disabled={!!busy}
      onPress={() => onAct?.(b.act)}
      style={loud
        ? { backgroundColor: second ? 'transparent' : t.color.white, borderWidth: second ? 1.5 : 0, borderColor: 'rgba(255,255,255,0.75)', minHeight: second ? 48 : 54 }
        : { borderWidth: 0, minHeight: 48 }}
      labelColor={loud && !second ? t.color.content : undefined}
    />
    );
  };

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
        <View style={{ borderRadius: 18, padding: 14, gap: 2, backgroundColor: loud ? 'rgba(0,0,0,0.14)' : t.color.surfaceCard }}>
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
      ) : (onAct && (moment.primary || moment.secondary || moment.undo)) || look ? (
        <View style={{ gap: 8 }}>
          {onAct && moment.primary?.act === 'pay' ? <PayMarks /> : null}
          {look?.main ? (
            <Button label={look.label} icon={<Eye size={20} strokeWidth={2.2} color={t.color.content} />} variant="brand" onPress={look.onPress} labelColor={t.color.content} style={{ backgroundColor: t.color.white, minHeight: 54 }} />
          ) : onAct ? (
            <>
              {moment.primary ? button(moment.primary, false) : null}
              {moment.secondary ? button(moment.secondary, true) : null}
            </>
          ) : null}
          {next ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, paddingTop: 6 }}>
              <ArrowRight size={16} strokeWidth={2.4} color={ink} />
              <Txt variant="footnote" style={{ flex: 1, color: ink }}><Txt variant="footnote" style={{ fontWeight: '600', color: ink }}>Next: </Txt>{next}</Txt>
            </View>
          ) : null}
          {look && !look.main ? (
            <Pressable
              onPress={look.onPress}
              accessibilityRole="button"
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, minHeight: 44, borderRadius: 22, backgroundColor: loud ? 'rgba(255,255,255,0.16)' : t.color.surfaceCard, opacity: pressed ? 0.6 : 1 })}
            >
              <Eye size={18} strokeWidth={2.2} color={ink} />
              <Txt variant="callout" style={{ flexShrink: 1, fontWeight: '600', color: ink }}>{look.label}</Txt>
            </Pressable>
          ) : null}
          {onAct && moment.undo ? (
            <Pressable
              onPress={() => onAct(moment.undo!.act)}
              disabled={!!busy}
              accessibilityRole="button"
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, minHeight: 44, opacity: pressed || busy ? 0.6 : 1 })}
            >
              <Undo2 size={17} strokeWidth={2.3} color={ink} />
              <Txt variant="callout" style={{ flexShrink: 1, fontWeight: '600', color: ink, textDecorationLine: 'underline' }}>{moment.undo.label}</Txt>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </>
  );

  return loud
    ? <GradientCard radius={30} colors={[t.color.brand, BRIGHT]}>{inside}</GradientCard>
    : <View style={{ borderRadius: 30, padding: t.spacing.xl, gap: t.spacing.lg, overflow: 'hidden', backgroundColor: t.color.surface }}>{inside}</View>;
}

/** The deal in three facts: the money and the date side by side, the work below them. */
export function DealFacts({ project, brand }: { project: MomentProject; brand: boolean }) {
  const t = useTheme();
  const narrow = useWindowDimensions().width < 360;
  const icon = narrow ? 30 : 38;
  const due = project.due_date ? new Date(`${project.due_date.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : null;
  const left = project.status === 'active' ? dueIn(project.due_date) : null;
  const work = project.deliverables?.trim();
  const fact = (Icon: LucideIcon, label: string, value: string, note?: string | null, long?: boolean) => (
    <View key={label} accessible accessibilityLabel={[label, value, note].filter(Boolean).join(', ')} style={[{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: narrow ? 8 : 11, borderRadius: 22, padding: narrow ? 11 : 13, backgroundColor: t.color.surfaceCard }, tileShadow()]}>
      <View style={{ width: icon, height: icon, borderRadius: icon / 3, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.brandSoft }}>
        <Icon size={icon / 2} strokeWidth={2.2} color={t.color.brand} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt variant="footnote" tone="muted" style={{ fontWeight: '600' }}>{label}</Txt>
        {/* An amount or a date never breaks in the middle; it gets smaller. */}
        <Txt variant="bodyStrong" numberOfLines={long ? 4 : 1} adjustsFontSizeToFit={!long} minimumFontScale={0.7} style={{ fontWeight: '600' }}>{value}</Txt>
        {note ? <Txt variant="footnote" tone="muted" numberOfLines={1}>{note}</Txt> : null}
      </View>
    </View>
  );
  const top = [
    project.is_barter ? null : fact(IndianRupee, brand ? 'You pay' : 'You get', project.budget ? formatCurrency(Number(project.budget)) : 'Not set', project.budget ? 'in total' : null),
    due ? fact(CalendarDays, 'Due', due, left) : null,
  ].filter((f) => f !== null);
  if (top.length === 0 && !work) return null;
  return (
    <View style={{ gap: 10 }}>
      {top.length > 0 ? <View style={{ flexDirection: 'row', gap: 10 }}>{top}</View> : null}
      {work ? <View style={{ flexDirection: 'row' }}>{fact(Clapperboard, brand ? 'You get' : 'You make', work, null, true)}</View> : null}
    </View>
  );
}

/** What follows this card's button, for whoever is looking. */
export const nextOf = (project: MomentProject, moment: ProjectMoment, partner: string) =>
  (moment.turn === 'you' ? afterAct(project, moment.primary?.act, partner) : null);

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

/** Everything a project has kept: one clear card, right under the deal. */
export function FilesButton({ onPress }: { onPress: () => void }) {
  const t = useTheme();
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel="Files and receipts. Agreement, work and bills, step by step">
      <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 22, padding: 13, backgroundColor: t.color.surfaceCard }, tileShadow()]}>
        <View style={{ width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.brand }}>
          <FolderOpen size={21} strokeWidth={2.2} color={t.color.white} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt variant="bodyStrong" style={{ fontWeight: '600' }}>Files and receipts</Txt>
          <Txt variant="footnote" tone="muted">Agreement, work and bills</Txt>
        </View>
        <ChevronRight size={18} color={t.color.contentMuted} />
      </View>
    </PressableScale>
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
