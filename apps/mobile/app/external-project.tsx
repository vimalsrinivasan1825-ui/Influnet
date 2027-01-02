/**
 * One external project (migration 213): a creator's notebook for a customer
 * outside Influnet. The money, what is left to do, and what was paid or noted,
 * with one Add button for all three. `?id=` is required; the details are edited
 * on /personal-project.
 */
import { useCallback, useRef, useState } from 'react';
import { Alert, Linking, Pressable, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, ChevronLeft, EllipsisVertical, Plus, X } from 'lucide-react-native';
import { useFeatureSeen } from '@/lib/feature-seen';
import { endpoints } from '@/lib/api';
import { formatCurrency } from '@/lib/format';
import { invalidateFetchCache } from '@/lib/use-fetch';
import { useTheme } from '@/lib/theme';
import { DateField } from '@/components/date-field';
import { RoundButton } from '@/components/detail-screen';
import { LinkRow } from '@/components/project-now';
import { Button, ErrorState, Field, GradientCard, ScreenScroll, Sheet, SkeletonCard, Txt, type SheetRef } from '@/components/ui';
import type { PersonalProject } from './personal-project';

interface Entry {
  id: string;
  kind: 'task' | 'deliverable' | 'payment' | 'note';
  title: string | null;
  body: string | null;
  done: boolean;
  status: 'todo' | 'in_progress' | 'submitted' | 'approved' | 'posted' | null;
  due_date: string | null;
  link: string | null;
  amount: number | null;
  happened_on: string | null;
  method: string | null;
  created_at: string;
}

interface Detail {
  project: PersonalProject;
  entries: Entry[];
  totals: { received: number; balance: number | null };
}

type Adding = 'todo' | 'payment' | 'note';
const ADD: { key: Adding; label: string }[] = [{ key: 'todo', label: 'To-do' }, { key: 'payment', label: 'Payment' }, { key: 'note', label: 'Note' }];
const METHODS = ['UPI', 'Bank transfer', 'Cash', 'Other'];

const day = (d: string | null) => {
  if (!d) return null;
  const at = new Date(d.length === 10 ? `${d}T00:00:00` : d);
  return at.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};
/** Older projects kept "deliverables" with five states; here they are to-dos that are done or not. */
const isDone = (e: Entry) => (e.kind === 'deliverable' ? e.status === 'posted' || e.status === 'approved' : e.done);

export default function ExternalProjectScreen() {
  useFeatureSeen('outside');
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const menu = useRef<SheetRef>(null);
  const addSheet = useRef<SheetRef>(null);

  const load = useCallback(async () => {
    if (!id) return;
    const res = await endpoints.getPersonalProject<Detail>(id);
    if (res.ok && res.data) { setData(res.data); setError(null); }
    else setError(res.error ?? 'Could not load this project.');
  }, [id]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const back = () => (router.canGoBack() ? router.back() : router.replace('/projects'));

  async function setStatus(status: PersonalProject['status']) {
    setData((d) => d && { ...d, project: { ...d.project, status } });
    const res = await endpoints.updatePersonalProject(id!, { status });
    if (!res.ok) Alert.alert('Could not save', res.error ?? 'Please try again.');
    invalidateFetchCache('personal-projects');
    void load();
  }

  async function tick(e: Entry) {
    const done = !isDone(e);
    const patch = e.kind === 'deliverable' ? { status: done ? 'posted' : 'todo' } as const : { done };
    // Straight away: a tick that waits for the network feels broken.
    setData((d) => d && { ...d, entries: d.entries.map((x) => (x.id === e.id ? { ...x, ...patch } : x)) });
    const res = await endpoints.updateProjectEntry(id!, e.id, patch);
    if (!res.ok) Alert.alert('Could not save', res.error ?? 'Please try again.');
    void load();
  }

  const remove = (e: Entry) => Alert.alert('Delete this?', e.title ?? e.body ?? (e.amount != null ? formatCurrency(e.amount) : undefined), [
    { text: 'Keep it', style: 'cancel' },
    {
      text: 'Delete', style: 'destructive',
      onPress: async () => {
        setData((d) => d && { ...d, entries: d.entries.filter((x) => x.id !== e.id) });
        const res = await endpoints.deleteProjectEntry(id!, e.id);
        if (!res.ok) Alert.alert('Could not delete it', res.error ?? 'Please try again.');
        void load();
      },
    },
  ]);

  const removeProject = () => Alert.alert('Delete this project?', 'Its to-dos, payments and notes go too. You cannot undo this.', [
    { text: 'Keep it', style: 'cancel' },
    {
      text: 'Delete', style: 'destructive',
      onPress: async () => {
        const res = await endpoints.deletePersonalProject(id!);
        if (!res.ok) return Alert.alert('Could not delete it', res.error ?? 'Please try again.');
        invalidateFetchCache('personal-projects');
        back();
      },
    },
  ]);

  const p = data?.project;
  const entries = data?.entries ?? [];
  const todos = entries.filter((e) => e.kind === 'task' || e.kind === 'deliverable');
  const log = entries.filter((e) => e.kind === 'payment' || e.kind === 'note').reverse();
  const received = data?.totals.received ?? 0;
  const budget = p?.budget ?? null;
  const left = budget != null ? Math.max(0, budget - received) : null;
  const closed = p?.status === 'completed' || p?.status === 'cancelled';
  const go = (then: () => void) => () => { menu.current?.close(); then(); };

  return (
    <View style={{ flex: 1, backgroundColor: t.color.surfaceCard }}>
      <View style={{ paddingTop: insets.top + 6, paddingBottom: 10, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <RoundButton label="Back" onPress={back}><ChevronLeft size={22} color={t.color.content} /></RoundButton>
        <View style={{ flex: 1, minWidth: 0, alignItems: 'center' }}>
          <Txt variant="bodyStrong" numberOfLines={1} style={{ fontWeight: '600' }}>{p?.title ?? ''}</Txt>
          {p ? <Txt variant="footnote" tone="muted" numberOfLines={1}>{[p.customer_name || 'No customer named', p.due_date ? `due ${day(p.due_date)}` : null].filter(Boolean).join(', ')}</Txt> : null}
        </View>
        {p ? <RoundButton label="More options" onPress={() => menu.current?.expand()}><EllipsisVertical size={20} color={t.color.content} /></RoundButton> : <View style={{ width: 44 }} />}
      </View>

      <ScreenScroll contentContainerStyle={{ gap: t.spacing.xl, paddingBottom: t.spacing.xl }}>
        {!p ? (error ? <ErrorState message={error} onRetry={load} /> : <><SkeletonCard /><SkeletonCard /></>) : (
          <>
            <GradientCard radius={30} colors={['#0d5c37', '#12915a']}>
              <Image source={require('@/assets/home3d/money.webp')} contentFit="contain" accessible={false} style={{ position: 'absolute', right: 10, top: 12, width: 96, height: 96 }} />
              <View style={{ paddingRight: 92, minHeight: 78, gap: 2 }}>
                <Txt variant="footnote" style={{ color: t.color.white, fontWeight: '600', fontSize: 14 }}>Received</Txt>
                <Txt numberOfLines={1} adjustsFontSizeToFit style={{ color: t.color.white, fontSize: 34, lineHeight: 40, fontWeight: '600', letterSpacing: -1 }}>{formatCurrency(received)}</Txt>
                <Txt variant="callout" style={{ color: t.color.white, fontWeight: '600' }}>
                  {left == null ? 'No amount agreed yet' : left === 0 ? 'Fully paid' : `${formatCurrency(left)} still to come`}
                </Txt>
              </View>
              {budget ? (
                <View style={{ height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.28)', overflow: 'hidden' }}>
                  <View style={{ height: 8, borderRadius: 4, backgroundColor: t.color.white, width: `${Math.min(100, Math.round((received / budget) * 100))}%` }} />
                </View>
              ) : null}
            </GradientCard>
            {p.description?.trim() ? <Txt variant="callout" tone="soft">{p.description.trim()}</Txt> : null}

            <View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingBottom: 4 }}>
                <Txt variant="callout" tone="soft" style={{ fontWeight: '600' }}>To do</Txt>
                {todos.length > 0 ? <Txt variant="callout" tone="soft" style={{ fontWeight: '600' }}>{todos.filter(isDone).length} of {todos.length} done</Txt> : null}
              </View>
              {todos.length === 0 ? <Txt variant="callout" tone="muted" style={{ paddingVertical: 8 }}>Nothing yet. Tap Add to write one.</Txt> : null}
              {todos.map((e) => {
                const done = isDone(e);
                return (
                  <View key={e.id} style={{ flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: t.color.hairline }}>
                    <Pressable
                      onPress={() => void tick(e)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: done }}
                      accessibilityLabel={e.title ?? 'To-do'}
                      style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, paddingVertical: 8 }}
                    >
                      <View style={{ width: 26, height: 26, borderRadius: 9, borderWidth: done ? 0 : 2, borderColor: t.color.contentMuted, backgroundColor: done ? '#0b7a43' : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                        {done ? <Check size={17} color={t.color.white} strokeWidth={3} /> : null}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Txt variant="callout" tone={done ? 'muted' : 'default'} style={{ fontWeight: '600', textDecorationLine: done ? 'line-through' : 'none' }}>{e.title}</Txt>
                        {e.link ? <Txt variant="footnote" tone="brand" numberOfLines={1} onPress={() => void Linking.openURL(e.link!).catch(() => undefined)}>{e.link.replace(/^https?:\/\/(www\.)?/, '')}</Txt> : null}
                      </View>
                      {e.due_date ? <Txt variant="footnote" tone="muted">{day(e.due_date)}</Txt> : null}
                    </Pressable>
                    <Remove label={e.title ?? 'to-do'} onPress={() => remove(e)} />
                  </View>
                );
              })}
            </View>

            <View>
              <Txt variant="callout" tone="soft" style={{ fontWeight: '600', paddingBottom: 4 }}>Payments and notes</Txt>
              {log.length === 0 ? <Txt variant="callout" tone="muted" style={{ paddingVertical: 8 }}>Nothing yet.</Txt> : null}
              {log.map((e) => (
                <View key={e.id} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 54, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: t.color.hairline }}>
                  <View style={{ flex: 1, gap: 1 }}>
                    <Txt variant="callout" style={{ fontWeight: '600' }}>{e.kind === 'payment' ? `${formatCurrency(e.amount ?? 0)} received` : e.body}</Txt>
                    <Txt variant="footnote" tone="muted">
                      {(e.kind === 'payment' ? [day(e.happened_on ?? e.created_at), e.method, e.body] : ['Note', day(e.created_at)]).filter(Boolean).join(', ')}
                    </Txt>
                  </View>
                  <Remove label={e.kind === 'payment' ? 'payment' : 'note'} onPress={() => remove(e)} />
                </View>
              ))}
            </View>
          </>
        )}
      </ScreenScroll>

      {p ? (
        <View style={{ paddingHorizontal: t.spacing.screen, paddingTop: 10, paddingBottom: insets.bottom + 10 }}>
          <Button label="Add" icon={<Plus size={20} color={t.color.surfaceCard} />} onPress={() => addSheet.current?.expand()} />
        </View>
      ) : null}

      <Sheet ref={addSheet} title="Add">
        <AddForm onAdd={async (body) => {
          const res = await endpoints.createProjectEntry(id!, body);
          if (!res.ok) return res.error ?? 'Could not add it.';
          addSheet.current?.close();
          void load();
          return null;
        }} />
      </Sheet>

      <Sheet ref={menu} title={p?.title}>
        <View>
          <LinkRow title="Edit details" onPress={go(() => router.push({ pathname: '/personal-project', params: { id } }))} />
          <LinkRow title="Set a shooting reminder" onPress={go(() => router.push({ pathname: '/reminder', params: { own: id } }))} />
          {closed
            ? <LinkRow title="Open it again" onPress={go(() => void setStatus('active'))} />
            : <LinkRow title="Mark as finished" onPress={go(() => void setStatus('completed'))} />}
          <LinkRow title="Delete this project" danger onPress={go(removeProject)} />
        </View>
      </Sheet>
    </View>
  );
}

function Remove({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`Delete ${label}`} style={{ width: 44, height: 44, alignItems: 'flex-end', justifyContent: 'center' }}>
      <X size={17} color={t.color.contentMuted} />
    </Pressable>
  );
}

function Pick<T extends string>({ options, value, onChange }: { options: { key: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  const t = useTheme();
  return (
    <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => onChange(o.key)}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 17, borderRadius: 22, backgroundColor: on ? t.color.content : t.color.surface }}
          >
            <Txt variant="callout" style={{ fontWeight: '600', color: on ? t.color.white : t.color.content }}>{o.label}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

function AddForm({ onAdd }: { onAdd: (body: Partial<Entry>) => Promise<string | null> }) {
  const [kind, setKind] = useState<Adding>('todo');
  const [text, setText] = useState('');
  const [amount, setAmount] = useState('');
  const [due, setDue] = useState('');
  const [method, setMethod] = useState('UPI');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const words = text.trim();
    const n = Number(amount.replace(/[₹,\s]/g, ''));
    if (kind === 'payment' ? !(n > 0) : !words) return setError(kind === 'payment' ? 'Enter the amount you received.' : 'Write something first.');
    setBusy(true);
    setError(await onAdd(
      kind === 'todo' ? { kind: 'task', title: words, due_date: due || null }
        : kind === 'payment' ? { kind: 'payment', amount: n, method, body: words || null }
          : { kind: 'note', body: words },
    ));
    setBusy(false);
  }

  return (
    <>
      <Pick options={ADD} value={kind} onChange={(k) => { setKind(k); setError(null); }} />
      {kind === 'payment' ? (
        <>
          <Field label="Amount received (₹)" value={amount} onChangeText={setAmount} keyboardType="number-pad" />
          <Pick options={METHODS.map((m) => ({ key: m, label: m }))} value={method} onChange={setMethod} />
        </>
      ) : null}
      <Field
        label={kind === 'todo' ? 'What do you need to do?' : kind === 'payment' ? 'Note (optional)' : 'Note'}
        value={text}
        onChangeText={setText}
        multiline={kind === 'note'}
        maxLength={kind === 'todo' ? 200 : 4000}
      />
      {kind === 'todo' ? <DateField label="By (optional)" value={due} onChange={setDue} /> : null}
      {error ? <Txt variant="footnote" tone="danger">{error}</Txt> : null}
      <Button label="Save" variant="brand" loading={busy} onPress={save} />
    </>
  );
}
