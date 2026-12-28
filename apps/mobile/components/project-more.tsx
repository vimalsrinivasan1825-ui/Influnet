/** The three dots on a project: the rare things, and the sheets behind them. */
import { useRef, useState, type RefObject } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { CircleCheck } from 'lucide-react-native';
import {
  CANCELLATION_REASONS, cancellationReasonRequiresText, flowOf, isMutualSignoffStage, isSkippableStage,
  projectSide, stageSignoffAt, stageSkipProposal,
} from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { endpoints } from '@/lib/api';
import { formatCurrency } from '@/lib/format';
import { invalidateFetchCache } from '@/lib/use-fetch';
import type { Partner, ProjectRow } from '@/lib/project-view';
import { LinkRow } from '@/components/project-now';
import { ReportSheet } from '@/components/report-sheet';
import { Button, Field, Sheet, Txt, type SheetRef } from '@/components/ui';

export function ProjectMore({ menu, project, me, partner, paid, onProfile, onChanged }: {
  menu: RefObject<SheetRef | null>;
  project: ProjectRow;
  me: string | null | undefined;
  partner: Partner;
  /** Money already paid, for the note on cancelling. */
  paid: number;
  /** Opens the other side's page; absent when they have none. */
  onProfile?: () => void;
  onChanged: () => void;
}) {
  const t = useTheme();
  const router = useRouter();
  const cancel = useRef<SheetRef>(null);
  const report = useRef<SheetRef>(null);
  const [reason, setReason] = useState<string>(CANCELLATION_REASONS[0].value);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const id = project.id;
  const flow = flowOf(project);
  const stage = project.current_stage;
  const live = project.status === 'active' && !partner.deleted;
  const side = projectSide(project, me);
  const mine = stageSignoffAt(project.stage_progress, stage, side);
  const theirs = stageSignoffAt(project.stage_progress, stage, side === 'business' ? 'creator' : 'business');
  const canUndo = live && isMutualSignoffStage(stage, flow) && !!mine && !theirs;
  const canSkip = live && isSkippableStage(stage, flow) && !stageSkipProposal(project.stage_progress, stage) && !project.cancel_requested_by;
  const needsNote = cancellationReasonRequiresText(reason);

  const go = (then: () => void) => () => { menu.current?.close(); then(); };

  async function send(body: Record<string, unknown>, failed: string) {
    const res = await endpoints.updateProject(id, body);
    if (!res.ok) Alert.alert(failed, res.error ?? 'Please try again.');
    onChanged();
  }

  const askDelete = () => Alert.alert(
    'Delete this project?',
    `It moves to Deleted projects for you and ${partner.short}. Nothing is lost, and either of you can bring it back.`,
    [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: async () => {
          const res = await endpoints.updateProject(id, { action: 'delete_project' });
          if (!res.ok) return Alert.alert('Could not delete this project', res.error ?? undefined);
          invalidateFetchCache('projects');
          invalidateFetchCache(`project:${id}`);
          if (router.canGoBack()) router.back();
          else router.replace('/projects');
        },
      },
    ],
  );

  async function requestCancel() {
    if (needsNote && !note.trim()) return setError(`Tell ${partner.short} what happened.`);
    setBusy(true);
    setError(null);
    const res = await endpoints.updateProject(id, { action: 'request_cancellation', reason_category: reason, note: note.trim() || undefined });
    setBusy(false);
    if (!res.ok) return setError(res.error ?? 'Could not send this.');
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    cancel.current?.close();
    setNote('');
    onChanged();
  }

  return (
    <>
      <Sheet ref={menu} title={project.title}>
        <View>
          {onProfile ? <LinkRow title={`See ${partner.short}'s profile`} onPress={go(onProfile)} /> : null}
          {live ? <LinkRow title="Change the deal" note={`${partner.short} has to agree`} onPress={go(() => router.push({ pathname: '/projects/[id]/change-requests', params: { id } }))} /> : null}
          <LinkRow title="Everything that happened" onPress={go(() => router.push({ pathname: '/projects/[id]/activity', params: { id } }))} />
          {canUndo ? <LinkRow title="Undo my last confirmation" note={`Until ${partner.short} confirms too`} onPress={go(() => void send({ action: 'revoke_signoff' }, 'Could not undo it'))} /> : null}
          {canSkip ? <LinkRow title="Ask to skip this step" note={`${partner.short} has to agree`} onPress={go(() => void send({ action: 'propose_skip' }, 'Could not ask'))} /> : null}
          {live && !project.cancel_requested_by ? <LinkRow title="Ask to cancel" note={`${partner.short} has to agree`} onPress={go(() => cancel.current?.expand())} /> : null}
          {partner.id && !partner.deleted ? <LinkRow title={`Report or block ${partner.short}`} danger onPress={go(() => report.current?.expand())} /> : null}
          <LinkRow title="Delete this project" danger onPress={go(askDelete)} />
        </View>
      </Sheet>

      <Sheet ref={cancel} title="Ask to cancel" maxHeight={0.9} footer={<Button label={`Send to ${partner.short}`} variant="danger" loading={busy} onPress={requestCancel} />}>
        <Txt variant="callout" tone="soft">{partner.short} sees your reason and has to agree. Nothing is deleted.</Txt>
        {paid > 0 ? (
          <View style={{ borderRadius: 18, padding: 14, backgroundColor: t.color.surface }}>
            <Txt variant="footnote" tone="soft">{formatCurrency(paid)} is already paid. Cancelling does not send it back, so settle that with {partner.short} first.</Txt>
          </View>
        ) : null}
        <View accessibilityRole="radiogroup" style={{ gap: 6 }}>
          {CANCELLATION_REASONS.map((r) => {
            const on = reason === r.value;
            return (
              <Pressable
                key={r.value}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                onPress={() => { setReason(r.value); setError(null); }}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 46, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1.5, borderColor: on ? t.color.brand : t.color.hairline }}
              >
                <Txt variant="callout" style={{ flex: 1, fontWeight: on ? '600' : '500' }}>{r.label}</Txt>
                {on ? <CircleCheck size={18} color={t.color.brand} /> : null}
              </Pressable>
            );
          })}
        </View>
        <Field label={needsNote ? 'What happened?' : 'Anything to add (optional)'} value={note} onChangeText={setNote} multiline error={error} />
      </Sheet>

      {partner.id ? <ReportSheet sheetRef={report} reportedId={partner.id} reportedName={partner.name} context={{ kind: 'project', projectId: id }} /> : null}
    </>
  );
}
