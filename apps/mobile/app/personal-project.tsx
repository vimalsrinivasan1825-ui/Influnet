/**
 * A creator's own project — work for a customer who is not on Influnet
 * ("Other customer"). Add or edit; `?id=` edits. It has no partner and no
 * sign-off, so it is a plain tracker: title, customer, budget, dates, status.
 */
import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { AlarmClock } from 'lucide-react-native';
import { endpoints } from '@/lib/api';
import { invalidateFetchCache } from '@/lib/use-fetch';
import { DateField } from '@/components/date-field';
import { Button, Chip, ChipRail, Field, ScreenScroll, SectionLabel, Txt } from '@/components/ui';
import type { Contact } from './contacts';

export interface PersonalProject {
  id: string;
  title: string;
  description: string | null;
  contact_id: string | null;
  customer_name: string | null;
  budget: number | null;
  status: 'active' | 'completed' | 'cancelled';
  start_date: string | null;
  due_date: string | null;
  updated_at: string;
}

export default function PersonalProjectScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [customer, setCustomer] = useState('');
  const [contactId, setContactId] = useState<string | null>(null);
  const [budget, setBudget] = useState('');
  const [start, setStart] = useState('');
  const [due, setDue] = useState('');
  const [status, setStatus] = useState<PersonalProject['status']>('active');
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    endpoints.listContacts<{ contacts: Contact[] }>().then((r) => setContacts(r.data?.contacts ?? []));
    if (!id) return;
    endpoints.listPersonalProjects<{ projects: PersonalProject[] }>().then((res) => {
      const p = res.data?.projects.find((x) => x.id === id);
      if (!p) return;
      setTitle(p.title); setDescription(p.description ?? ''); setCustomer(p.customer_name ?? '');
      setContactId(p.contact_id); setBudget(p.budget != null ? String(p.budget) : '');
      setStart(p.start_date ?? ''); setDue(p.due_date ?? ''); setStatus(p.status);
    });
  }, [id]);

  async function save() {
    if (!title.trim()) { setError('Give the project a title.'); return; }
    const amount = budget.trim() === '' ? null : Number(budget.replace(/,/g, ''));
    if (amount !== null && !(amount >= 0)) { setError('Budget should be a number.'); return; }
    setBusy(true); setError(null);
    const body = {
      title, description, customer_name: customer, contact_id: contactId, budget: amount,
      start_date: start || null, due_date: due || null, status,
    };
    const res = id ? await endpoints.updatePersonalProject(id, body) : await endpoints.createPersonalProject(body);
    setBusy(false);
    if (!res.ok) { setError(res.error ?? 'Could not save.'); return; }
    invalidateFetchCache('personal-projects');
    router.back();
  }

  function remove() {
    Alert.alert('Delete this project?', 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: async () => {
          const res = await endpoints.deletePersonalProject(id!);
          if (!res.ok) { setError(res.error ?? 'Could not delete.'); return; }
          invalidateFetchCache('personal-projects');
          router.back();
        },
      },
    ]);
  }

  return (
    <ScreenScroll>
      <Txt variant="footnote" tone="muted">Customer source: Other customer</Txt>
      <Field label="Project title" value={title} onChangeText={setTitle} autoCapitalize="sentences" />
      <Field label="Customer name" value={customer} onChangeText={setCustomer} autoCapitalize="words" />
      {contacts.length > 0 ? (
        <View style={{ gap: 8 }}>
          <SectionLabel>Pick from your contacts</SectionLabel>
          <ChipRail>
            {contacts.map((c) => (
              <Chip
                key={c.id}
                label={c.name}
                selected={contactId === c.id}
                onPress={() => {
                  const on = contactId === c.id;
                  setContactId(on ? null : c.id);
                  if (!on && !customer.trim()) setCustomer(c.company || c.name);
                }}
              />
            ))}
          </ChipRail>
        </View>
      ) : null}
      <Field label="Budget (₹)" value={budget} onChangeText={setBudget} keyboardType="numeric" />
      <DateField label="Starts" value={start} onChange={setStart} minToday={false} />
      <DateField label="Due" value={due} onChange={setDue} minToday={false} />
      <Field label="Details" value={description} onChangeText={setDescription} multiline />
      <ChipRail>
        {(['active', 'completed', 'cancelled'] as const).map((s) => (
          <Chip key={s} label={s[0].toUpperCase() + s.slice(1)} selected={status === s} onPress={() => setStatus(s)} />
        ))}
      </ChipRail>
      {error ? <Txt variant="footnote" tone="danger">{error}</Txt> : null}
      <Button label={id ? 'Save changes' : 'Create project'} onPress={save} loading={busy} />
      {id ? (
        <Button
          label="Add a shooting reminder"
          variant="secondary"
          icon={<AlarmClock size={16} />}
          onPress={() => router.push({ pathname: '/reminder', params: { own: id } })}
        />
      ) : null}
      {id ? <Button label="Delete project" variant="secondary" onPress={remove} /> : null}
    </ScreenScroll>
  );
}
