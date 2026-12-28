/**
 * What happened in one step of a project: who agreed and when, what was sent, what
 * was paid, how. The step page and Files and receipts both draw from it.
 */
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Check, ChevronRight, FileText, Handshake, IndianRupee, MessageSquareText, PencilLine } from 'lucide-react-native';
import {
  isAgreementPost, isPaymentStageKey, outsidePaymentWay, paymentDue, readAgreements, stageSignoffAt,
  type OutsidePaymentClaim, type ProjectPath,
} from '@influnet/core';
import { tileShadow, useTheme } from '@/lib/theme';
import { formatCurrency } from '@/lib/format';
import type { ProjectEntry, ProjectRow } from '@/lib/project-view';
import { EntryThumb } from '@/components/work-media';
import { Txt } from '@/components/ui';

type Line = ProjectPath['lines'][number];
const day = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '');

/** "sent the draft", "asked for a change": after the person's name. */
export function didWhat(e: ProjectEntry): string {
  if (e.kind === 'change') return 'asked for a change';
  if (e.kind !== 'submission') return 'added a note';
  if (e.stage_key.startsWith('content_')) return 'sent the plan';
  return e.stage_key.startsWith('quick_') ? 'sent the work' : 'sent a draft';
}

function Row({ lead, title, note, at, onPress }: { lead: ReactNode; title: string; note?: string | null; at?: string; onPress?: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={[title, note, at].filter(Boolean).join(', ')}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, opacity: pressed ? 0.6 : 1 })}
    >
      {lead}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt variant="callout" style={{ fontWeight: '600' }}>{title}</Txt>
        {note ? <Txt variant="footnote" tone="muted" numberOfLines={2}>{note}</Txt> : null}
      </View>
      {at ? <Txt variant="footnote" tone="muted">{at}</Txt> : null}
      {onPress ? <ChevronRight size={16} color={t.color.contentMuted} /> : null}
    </Pressable>
  );
}

function Dot({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <View style={{ width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.brandSoft }}>{children}</View>;
}

export interface RecordProps {
  project: ProjectRow;
  line: Line;
  entries: ProjectEntry[];
  claims: OutsidePaymentClaim[];
  me: string | null | undefined;
  partner: string;
}

/** The rows of one step, oldest first. `empty` stands in when nothing happened in it yet. */
export function StageRows({ project, line, entries, claims, me, partner, withEntries = true, empty = null }: RecordProps & { withEntries?: boolean; empty?: ReactNode }) {
  const t = useTheme();
  const router = useRouter();
  const id = String(project.id);
  const brand = project.owner_user_id === me;
  const who = (mine: boolean) => (mine ? 'You' : partner);
  const icon = { size: 21, strokeWidth: 2.1, color: t.color.brand } as const;
  const open = (e: ProjectEntry) => router.push({ pathname: '/projects/[id]/stage/[stage]', params: { id, stage: e.stage_key } });
  const rows: { at: string; row: ReactNode }[] = [];

  const mine = entries.filter((e) => line.stages.includes(e.stage_key));
  const agreements = readAgreements(entries);
  for (const e of mine) {
    if (isAgreementPost(e.body)) {
      const a = agreements.find((x) => x.entry.id === e.id);
      const name = who(e.author?.id === me);
      rows.push({ at: e.created_at, row: (
        <Row key={e.id} lead={<Dot><FileText {...icon} /></Dot>} title={a ? `${name} sent the agreement` : `${name} agreed to the agreement`} note={a?.name} at={day(e.created_at)} onPress={() => router.push({ pathname: '/projects/[id]/agreement', params: { id } })} />
      ) });
    } else if (withEntries) {
      const Icon = e.kind === 'change' ? PencilLine : MessageSquareText;
      rows.push({ at: e.created_at, row: (
        <Row key={e.id} lead={<EntryThumb entry={e}><Icon {...icon} color={t.color.contentSoft} /></EntryThumb>} title={`${who(e.author?.id === me)} ${didWhat(e)}`} note={e.body ?? e.file_name ?? e.link_url} at={day(e.created_at)} onPress={() => open(e)} />
      ) });
    }
  }

  // Two of the stages behind one line can each hold a yes from the same person; the last one counts.
  for (const side of ['business', 'creator'] as const) {
    const at = line.stages.map((s) => stageSignoffAt(project.stage_progress, s, side)).filter(Boolean).sort().at(-1);
    if (at) rows.push({ at, row: <Row key={side} lead={<Dot>{line.label === 'Deal agreed' ? <Handshake {...icon} /> : <Check {...icon} />}</Dot>} title={`${who((side === 'business') === brand)} ${line.label === 'Deal agreed' ? 'agreed to the deal' : 'confirmed this step'}`} at={day(at)} /> });
  }

  for (const stage of line.stages) {
    if (!isPaymentStageKey(stage) || project.is_barter) continue;
    const claim = claims.find((c) => c.stage_key === stage && c.status !== 'withdrawn' && c.status !== 'superseded');
    const due = paymentDue(stage, project);
    const done = line.state === 'done';
    if (claim) {
      const word = claim.status === 'confirmed' ? 'paid' : claim.status === 'rejected' ? 'not received' : 'sent, waiting to be confirmed';
      rows.push({ at: claim.answered_at ?? claim.created_at, row: <Row key={claim.id} lead={<Dot><IndianRupee {...icon} /></Dot>} title={`${formatCurrency(claim.amount)} ${word}`} note={[`Paid ${outsidePaymentWay(claim.method)}, outside Influnet`, claim.reference ? `ID ${claim.reference}` : null].filter(Boolean).join('. ')} at={day(claim.answered_at ?? claim.created_at)} /> });
    } else if (due && (done || project.now?.paid && stage === project.current_stage)) {
      rows.push({ at: line.at ?? '', row: <Row key={stage} lead={<Dot><IndianRupee {...icon} /></Dot>} title={`${formatCurrency(due)} paid`} at={day(line.at)} /> });
    }
  }

  if (rows.length === 0) return empty;
  return <View style={{ gap: 10 }}>{rows.sort((a, b) => a.at.localeCompare(b.at)).map((r) => r.row)}</View>;
}

/** One step as a card in Files and receipts. */
export function StageCard(props: RecordProps & { onOpen: () => void }) {
  const t = useTheme();
  const { line, onOpen } = props;
  const now = line.state === 'now';
  const state = now ? 'Now' : line.state === 'skipped' ? 'Skipped' : line.state === 'done' ? (day(line.at) ? `Done ${day(line.at)}` : 'Done') : 'Not started';
  const quiet = line.state === 'next';
  return (
    <View style={[{ borderRadius: 26, padding: 16, gap: 12, backgroundColor: quiet ? t.color.surface : t.color.surfaceCard }, quiet ? null : tileShadow()]}>
      <Pressable onPress={onOpen} disabled={quiet} accessibilityRole="button" accessibilityLabel={`${line.label}, ${state}. Open this step`} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 32, opacity: pressed ? 0.6 : 1 })}>
        <Txt variant="title3" style={{ flex: 1, fontWeight: '600', color: quiet ? t.color.contentMuted : t.color.content }}>{line.label}</Txt>
        <View style={{ borderRadius: 14, paddingHorizontal: 11, paddingVertical: 5, backgroundColor: now ? t.color.brand : quiet ? 'transparent' : t.color.surface }}>
          <Txt variant="footnote" style={{ fontWeight: '600', color: now ? t.color.white : quiet ? t.color.contentMuted : t.color.contentSoft }}>{state}</Txt>
        </View>
      </Pressable>
      {quiet ? null : <StageRows {...props} empty={<Txt variant="footnote" tone="muted">Nothing was saved in this step{now ? ' yet' : ''}.</Txt>} />}
    </View>
  );
}
