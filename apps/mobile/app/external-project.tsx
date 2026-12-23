/**
 * One external project (migration 213): a creator's job for a customer outside
 * Influnet, run start to finish. Stage, money received against the budget,
 * tasks, deliverables with their post links, and notes. `?id=` is required;
 * creating and editing the details stays on /personal-project.
 */
import { useCallback, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { AlarmClock, CheckSquare, Pencil, Square, Trash2 } from 'lucide-react-native';
import { endpoints } from '@/lib/api';
import { formatCurrency } from '@/lib/format';
import { invalidateFetchCache } from '@/lib/use-fetch';
import { useTheme } from '@/lib/theme';
import { Button, Card, Chip, ChipRail, ErrorState, Field, ScreenScroll, SectionCard, SkeletonCard, Txt } from '@/components/ui';
import type { PersonalProject } from './personal-project';

type DStatus = 'todo' | 'in_progress' | 'submitted' | 'approved' | 'posted';

interface Entry {
  id: string;
  kind: 'task' | 'deliverable' | 'payment' | 'note';
  title: string | null;
  body: string | null;
  done: boolean;
  status: DStatus | null;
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
  totals: { received: number; balance: number | null; tasks: number; tasksDone: number; deliverables: number; deliverablesPosted: number };
}

export const STAGES: { value: PersonalProject['status']; label: string }[] = [
  { value: 'planning', label: 'Planning' },
  { value: 'active', label: 'In progress' },
  { value: 'on_hold', label: 'On hold' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];

const DSTATUS: { value: DStatus; label: string }[] = [
  { value: 'todo', label: 'To do' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'submitted', label: 'Sent for review' },
  { value: 'approved', label: 'Approved' },
  { value: 'posted', label: 'Posted' },
];

const METHODS = ['UPI', 'Bank transfer', 'Cash', 'Other'];

const fmtDay = (d: string | null) =>
  d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : null;

export default function ExternalProjectScreen() {
  const t = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    const res = await endpoints.getPersonalProject<Detail>(id);
    if (res.ok && res.data) {
      setData(res.data);
      setError(null);
    } else setError(res.error ?? 'Could not load this project.');
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function setStage(status: PersonalProject['status']) {
    const res = await endpoints.updatePersonalProject(id!, { status });
    if (!res.ok) Alert.alert('Could not save', res.error ?? 'Please try again.');
    invalidateFetchCache('personal-projects');
    void load();
  }

  async function add(body: Partial<Entry>): Promise<boolean> {
    const res = await endpoints.createProjectEntry(id!, body);
    if (!res.ok) {
      Alert.alert('Could not add it', res.error ?? 'Please try again.');
      return false;
    }
    void load();
    return true;
  }

  async function update(entryId: string, body: Partial<Entry>) {
    const res = await endpoints.updateProjectEntry(id!, entryId, body);
    if (!res.ok) Alert.alert('Could not save', res.error ?? 'Please try again.');
    void load();
  }

  function remove(entry: Entry) {
    Alert.alert('Delete this?', entry.title ?? entry.body ?? 'This item', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await endpoints.deleteProjectEntry(id!, entry.id);
          void load();
        },
      },
    ]);
  }

  if (error) return <ScreenScroll><ErrorState message={error} onRetry={load} /></ScreenScroll>;
  if (!data) return <ScreenScroll><SkeletonCard /><SkeletonCard /></ScreenScroll>;

  const { project: p, entries, totals } = data;
  const tasks = entries.filter((e) => e.kind === 'task');
  const deliverables = entries.filter((e) => e.kind === 'deliverable');
  const payments = entries.filter((e) => e.kind === 'payment');
  const notes = entries.filter((e) => e.kind === 'note').slice().reverse();

  return (
    <ScreenScroll contentContainerStyle={{ gap: t.spacing.lg, paddingBottom: t.spacing.xl }}>
      <Card style={{ gap: t.spacing.sm }}>
        <Txt variant="caption" tone="muted">External project</Txt>
        <Txt variant="title3">{p.title}</Txt>
        <Txt tone="soft" variant="footnote">
          {[p.customer_name, p.due_date ? `Due ${fmtDay(p.due_date)}` : null, (p.platforms ?? []).join(', ') || null].filter(Boolean).join(' · ') || 'No customer named'}
        </Txt>
        <ChipRail>
          {STAGES.map((s) => (
            <Chip key={s.value} label={s.label} selected={p.status === s.value} onPress={() => setStage(s.value)} />
          ))}
        </ChipRail>
        <View style={{ flexDirection: 'row', gap: t.spacing.md, marginTop: 4 }}>
          <Money label="Budget" value={p.budget != null ? formatCurrency(p.budget) : '—'} />
          <Money label="Received" value={formatCurrency(totals.received)} />
          <Money label="Still due" value={totals.balance == null ? '—' : formatCurrency(totals.balance)} warn={!!totals.balance} />
        </View>
        <Button
          label="Edit details"
          variant="secondary"
          icon={<Pencil size={16} color={t.color.content} />}
          onPress={() => router.push({ pathname: '/personal-project', params: { id: p.id } })}
        />
      </Card>

      <SectionCard title={`Tasks${tasks.length ? ` · ${totals.tasksDone}/${tasks.length}` : ''}`}>
        {tasks.map((task) => (
          <Pressable
            key={task.id}
            onPress={() => update(task.id, { done: !task.done })}
            onLongPress={() => remove(task)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 }}
          >
            {task.done ? <CheckSquare size={20} color={t.color.ok} /> : <Square size={20} color={t.color.contentMuted} />}
            <Txt style={{ flex: 1, textDecorationLine: task.done ? 'line-through' : 'none' }} tone={task.done ? 'muted' : 'default'}>
              {task.title}
            </Txt>
            {task.due_date ? <Txt variant="caption" tone="muted">{fmtDay(task.due_date)}</Txt> : null}
          </Pressable>
        ))}
        <AddLine placeholder="Add a task" onAdd={(title) => add({ kind: 'task', title })} />
        {tasks.length > 0 ? <Txt variant="caption" tone="muted">Tap to tick, hold to delete.</Txt> : null}
      </SectionCard>

      <SectionCard title={`Deliverables${deliverables.length ? ` · ${totals.deliverablesPosted}/${deliverables.length} posted` : ''}`}>
        {deliverables.map((d) => (
          <DeliverableRow key={d.id} item={d} onUpdate={update} onRemove={() => remove(d)} />
        ))}
        <AddLine placeholder="e.g. 1 Instagram reel" onAdd={(title) => add({ kind: 'deliverable', title })} />
      </SectionCard>

      <SectionCard title="Payments received">
        {payments.map((pm) => (
          <Pressable key={pm.id} onLongPress={() => remove(pm)} style={{ flexDirection: 'row', gap: 8, paddingVertical: 6 }}>
            <Txt style={{ fontWeight: '700' }}>{formatCurrency(pm.amount ?? 0)}</Txt>
            <Txt tone="soft" style={{ flex: 1 }}>{[fmtDay(pm.happened_on), pm.method, pm.body].filter(Boolean).join(' · ')}</Txt>
          </Pressable>
        ))}
        <PaymentAdder onAdd={(amount, method) => add({ kind: 'payment', amount, method })} />
      </SectionCard>

      <SectionCard title="Notes">
        <AddLine placeholder="Call notes, customer feedback…" multiline onAdd={(body) => add({ kind: 'note', body })} />
        {notes.map((n) => (
          <Pressable key={n.id} onLongPress={() => remove(n)} style={{ paddingVertical: 6, gap: 2 }}>
            <Txt>{n.body}</Txt>
            <Txt variant="caption" tone="muted">
              {new Date(n.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
            </Txt>
          </Pressable>
        ))}
      </SectionCard>

      <Button
        label="Add a shooting reminder"
        variant="secondary"
        icon={<AlarmClock size={16} color={t.color.content} />}
        onPress={() => router.push({ pathname: '/reminder', params: { own: p.id } })}
      />
    </ScreenScroll>
  );
}

function Money({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Txt variant="caption" tone="muted">{label}</Txt>
      <Txt style={{ fontWeight: '700' }} tone={warn ? 'warn' : 'default'}>{value}</Txt>
    </View>
  );
}

function AddLine({ placeholder, onAdd, multiline }: { placeholder: string; onAdd: (text: string) => Promise<boolean>; multiline?: boolean }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <View style={{ gap: 8, marginTop: 6 }}>
      <Field placeholder={placeholder} value={text} onChangeText={setText} multiline={multiline} maxLength={multiline ? 4000 : 200} />
      <Button
        label="Add"
        variant="secondary"
        loading={busy}
        onPress={async () => {
          if (!text.trim()) return;
          setBusy(true);
          const ok = await onAdd(text.trim());
          setBusy(false);
          if (ok) setText('');
        }}
      />
    </View>
  );
}

function PaymentAdder({ onAdd }: { onAdd: (amount: number, method: string) => Promise<boolean> }) {
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('UPI');
  const [busy, setBusy] = useState(false);
  return (
    <View style={{ gap: 8, marginTop: 6 }}>
      <Field placeholder="Amount received (₹)" value={amount} onChangeText={setAmount} keyboardType="numeric" />
      <ChipRail>
        {METHODS.map((m) => <Chip key={m} label={m} selected={method === m} onPress={() => setMethod(m)} />)}
      </ChipRail>
      <Button
        label="Add payment"
        variant="secondary"
        loading={busy}
        onPress={async () => {
          const n = Number(amount.replace(/,/g, ''));
          if (!(n > 0)) {
            Alert.alert('Enter the amount received');
            return;
          }
          setBusy(true);
          const ok = await onAdd(n, method);
          setBusy(false);
          if (ok) setAmount('');
        }}
      />
    </View>
  );
}

function DeliverableRow({ item, onUpdate, onRemove }: { item: Entry; onUpdate: (id: string, b: Partial<Entry>) => Promise<void>; onRemove: () => void }) {
  const t = useTheme();
  const [link, setLink] = useState(item.link ?? '');
  return (
    <View style={{ gap: 6, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: t.color.hairline }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Txt style={{ flex: 1, fontWeight: '600' }}>{item.title}</Txt>
        <Pressable onPress={onRemove} hitSlop={10} accessibilityLabel={`Delete ${item.title}`}>
          <Trash2 size={16} color={t.color.contentMuted} />
        </Pressable>
      </View>
      <ChipRail>
        {DSTATUS.map((s) => (
          <Chip key={s.value} label={s.label} selected={(item.status ?? 'todo') === s.value} onPress={() => onUpdate(item.id, { status: s.value })} />
        ))}
      </ChipRail>
      <Field
        placeholder="Post link (https://…)"
        value={link}
        onChangeText={setLink}
        autoCapitalize="none"
        keyboardType="url"
        onEndEditing={() => {
          if ((item.link ?? '') !== link.trim()) void onUpdate(item.id, { link: link.trim() || null });
        }}
      />
    </View>
  );
}
