/**
 * Change the deal: one side asks, the other says yes or no. The form starts
 * from the deal as it stands, so only what you edit is sent.
 * `?propose=1` opens the form straight away.
 *
 * The Sheet is a SIBLING of the scroller, see the note in index.tsx.
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { flowOf } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { endpoints } from '@/lib/api';
import { useFetch } from '@/lib/use-fetch';
import { useProjectLive } from '@/lib/realtime';
import { formatCurrency, formatDate, timeAgo } from '@/lib/format';
import { ART } from '@/lib/topic-art';
import { partnerOf, type ProjectRow } from '@/lib/project-view';
import { DateField } from '@/components/date-field';
import { Button, Card, EmptyState, ErrorState, Field, ScreenScroll, Sheet, SkeletonCard, StickyFooter, Txt, type SheetRef } from '@/components/ui';

interface ChangeRequest {
  id: string;
  proposed_by: string;
  status: 'pending' | 'accepted' | 'rejected' | 'withdrawn';
  changes: Record<string, unknown>;
  before: Record<string, unknown> | null;
  review_note: string | null;
  created_at: string;
}

const LABELS: Record<string, string> = {
  title: 'Name', description: 'About it', deliverables: 'What gets made', budget: 'Total', advance_amount: 'Paid first', due_date: 'Due',
};
const ENDED: Record<string, string> = { accepted: 'Agreed', rejected: 'Said no', withdrawn: 'Taken back' };

function show(key: string, val: unknown): string {
  if (val == null || val === '') return 'Not set';
  if (key === 'budget' || key === 'advance_amount') return formatCurrency(Number(val));
  if (key === 'due_date') return formatDate(`${String(val).slice(0, 10)}T00:00:00`);
  return String(val);
}

interface Form { title: string; description: string; deliverables: string; budget: string; advance_amount: string; due_date: string }

const formOf = (p: ProjectRow): Form => ({
  title: p.title ?? '',
  description: p.description ?? '',
  deliverables: p.deliverables ?? '',
  budget: p.budget ? String(Number(p.budget)) : '',
  advance_amount: p.advance_amount ? String(Number(p.advance_amount)) : '',
  due_date: p.due_date?.slice(0, 10) ?? '',
});

/** What differs from the deal now, or why it cannot be sent. */
function changesIn(form: Form, p: ProjectRow, hasAdvance: boolean): { changes: Record<string, unknown> } | { problem: string } {
  const was = formOf(p);
  const changes: Record<string, unknown> = {};
  for (const key of ['title', 'description', 'deliverables'] as const) {
    if (form[key].trim() !== was[key].trim()) changes[key] = form[key].trim();
  }
  if ('title' in changes && !changes.title) return { problem: 'Give the project a name.' };
  for (const key of ['budget', 'advance_amount'] as const) {
    if (form[key].trim() === was[key]) continue;
    const n = Number(form[key].replace(/[₹,\s]/g, ''));
    if (!(n > 0)) return { problem: key === 'budget' ? 'Enter the total amount.' : 'Enter how much is paid first.' };
    if (n !== Number(was[key])) changes[key] = n;
  }
  const total = Number(changes.budget ?? p.budget ?? 0);
  const first = Number(changes.advance_amount ?? p.advance_amount ?? 0);
  // With nothing left to pay at the end, the last step could never be closed.
  if (hasAdvance && ('budget' in changes || 'advance_amount' in changes) && first > 0 && first >= total) {
    return { problem: 'The first payment has to be less than the total.' };
  }
  if (form.due_date && form.due_date !== was.due_date) changes.due_date = form.due_date;
  return Object.keys(changes).length > 0 ? { changes } : { problem: 'Change something first.' };
}

export default function ChangeDealScreen() {
  const t = useTheme();
  const { id, propose } = useLocalSearchParams<{ id: string; propose?: string }>();
  const me = useSession((s) => s.profile?.id);
  const sheet = useRef<SheetRef>(null);
  const opened = useRef(false);
  const [form, setForm] = useState<Form | null>(null);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [acting, setActing] = useState<string | null>(null);
  const [actProblem, setActProblem] = useState<string | null>(null);

  const deal = useFetch(() => endpoints.getProject<{ project: ProjectRow }>(id), { cacheKey: `project:${id}` });
  const list = useFetch(() => endpoints.listChangeRequests<{ change_requests: ChangeRequest[] }>(id), { cacheKey: `change-requests:${id}` });
  const reload = () => { deal.revalidate(); list.revalidate(); };
  useProjectLive(id, reload);

  const project = deal.data?.project;
  const all = list.data?.change_requests ?? [];
  const waiting = all.filter((c) => c.status === 'pending');
  const past = all.filter((c) => c.status !== 'pending');
  const partner = project ? partnerOf(project, me) : null;
  const hasAdvance = project ? flowOf(project).stages.includes('advance_payment') : false;
  const canAsk = !!project && project.status === 'active' && !partner?.deleted;

  function openForm() {
    if (!project) return;
    setForm(formOf(project));
    setProblem(null);
    sheet.current?.expand();
  }

  const ready = !!project && !!list.data;
  useEffect(() => {
    if (!ready || opened.current || propose !== '1') return;
    opened.current = true;
    if (canAsk && waiting.length === 0) openForm();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  async function send() {
    if (!project || !form) return;
    const result = changesIn(form, project, hasAdvance);
    if ('problem' in result) return setProblem(result.problem);
    setSending(true);
    setProblem(null);
    const res = await endpoints.createChangeRequest(id, { changes: result.changes });
    setSending(false);
    if (!res.ok) return setProblem(res.error ?? 'Could not send this.');
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    sheet.current?.close();
    reload();
  }

  async function answer(request_id: string, action: 'accept' | 'reject' | 'withdraw') {
    setActing(`${request_id}:${action}`);
    setActProblem(null);
    const res = await endpoints.respondToChangeRequest(id, { request_id, action });
    setActing(null);
    if (res.ok) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    else setActProblem(res.error ?? 'Could not save your answer.');
    reload();
  }

  const set = (key: keyof Form) => (v: string) => { setForm((f) => f && { ...f, [key]: v }); setProblem(null); };
  const error = deal.error && !project ? deal.error : list.error && !list.data ? list.error : null;

  return (
    <View style={{ flex: 1, backgroundColor: t.color.surfaceCard }}>
      <ScreenScroll refreshing={list.refreshing} onRefresh={() => { deal.refresh(); list.refresh(); }} contentContainerStyle={{ gap: t.spacing.lg, paddingTop: t.spacing.sm }}>
        {error ? <ErrorState message={error} onRetry={() => { deal.refresh(); list.refresh(); }} /> : !project || !partner || !list.data ? <SkeletonCard /> : (
          <>
            {all.length === 0 ? (
              <EmptyState art={ART.chat} title="The deal has not changed" body={canAsk ? `Ask for a new price, date or anything else. ${partner.short} has to agree.` : 'No one asked for a change.'} />
            ) : null}

            {waiting.map((c) => {
              const mine = c.proposed_by === me;
              return (
                <Card key={c.id} style={{ borderRadius: 26, gap: 14 }}>
                  <View style={{ gap: 2 }}>
                    <Txt variant="title3">{mine ? `Waiting for ${partner.short}` : `${partner.short} wants to change the deal`}</Txt>
                    <Txt variant="footnote" tone="muted">Sent {timeAgo(c.created_at)}</Txt>
                  </View>
                  {Object.entries(c.changes).map(([key, val]) => (
                    <View key={key} style={{ gap: 1 }}>
                      <Txt variant="footnote" tone="muted">{LABELS[key] ?? key}</Txt>
                      <Txt variant="bodyStrong">{show(key, val)}</Txt>
                      {c.before && key in c.before && c.before[key] !== val ? <Txt variant="footnote" tone="muted">Now: {show(key, c.before[key])}</Txt> : null}
                    </View>
                  ))}
                  {actProblem ? <Txt variant="footnote" tone="danger" accessibilityLiveRegion="polite">{actProblem}</Txt> : null}
                  {mine ? (
                    <Button label="Take it back" variant="secondary" loading={acting === `${c.id}:withdraw`} disabled={!!acting} onPress={() => answer(c.id, 'withdraw')} />
                  ) : (
                    <View style={{ gap: 8 }}>
                      <Button label="Agree" variant="brand" loading={acting === `${c.id}:accept`} disabled={!!acting} onPress={() => answer(c.id, 'accept')} />
                      <Button label="Keep the deal as it is" variant="secondary" loading={acting === `${c.id}:reject`} disabled={!!acting} onPress={() => answer(c.id, 'reject')} />
                    </View>
                  )}
                </Card>
              );
            })}

            {past.length > 0 ? (
              <View>
                <Txt variant="callout" tone="soft" style={{ fontWeight: '700', paddingBottom: 4 }}>Earlier</Txt>
                {past.map((c) => (
                  <View key={c.id} style={{ paddingVertical: 12, gap: 2, borderBottomWidth: 1, borderBottomColor: t.color.hairline }}>
                    <Txt variant="callout" style={{ fontWeight: '600' }}>
                      {Object.entries(c.changes).map(([k, v]) => `${LABELS[k] ?? k}: ${show(k, v)}`).join('\n')}
                    </Txt>
                    <Txt variant="footnote" tone="muted">{ENDED[c.status]}, asked by {c.proposed_by === me ? 'you' : partner.short} {timeAgo(c.created_at)}</Txt>
                    {c.review_note ? <Txt variant="footnote" tone="soft">{c.review_note}</Txt> : null}
                  </View>
                ))}
              </View>
            ) : null}
          </>
        )}
      </ScreenScroll>

      {ready && canAsk ? <StickyFooter><Button label="Ask for a change" onPress={openForm} /></StickyFooter> : null}

      <Sheet ref={sheet} title="Change the deal" snapPoints={['85%']}>
        {form && partner ? (
          <>
            <Txt variant="callout" tone="soft">Edit what should change. {partner.short} has to agree.</Txt>
            {project?.is_barter ? null : (
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <Field containerStyle={{ flex: 1 }} label="Total (₹)" value={form.budget} onChangeText={set('budget')} keyboardType="number-pad" />
                {hasAdvance ? <Field containerStyle={{ flex: 1 }} label="Paid first (₹)" value={form.advance_amount} onChangeText={set('advance_amount')} keyboardType="number-pad" /> : null}
              </View>
            )}
            <DateField label="Due" value={form.due_date} onChange={set('due_date')} />
            <Field label="What gets made" value={form.deliverables} onChangeText={set('deliverables')} multiline maxLength={4000} />
            <Field label="Project name" value={form.title} onChangeText={set('title')} maxLength={200} />
            <Field label="About it" value={form.description} onChangeText={set('description')} multiline maxLength={4000} />
            {problem ? <Txt variant="footnote" tone="danger" accessibilityLiveRegion="polite">{problem}</Txt> : null}
            <Button label={`Send to ${partner.short}`} variant="brand" loading={sending} onPress={send} />
          </>
        ) : null}
      </Sheet>
    </View>
  );
}
