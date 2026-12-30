/**
 * A creator's own project — work for a customer who is not on Influnet
 * (External). A new one needs only a name, and asks for the customer and the
 * amount; `?id=` edits everything. Deleting is on the project's own screen.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useFeatureSeen } from '@/lib/feature-seen';
import { endpoints } from '@/lib/api';
import { invalidateFetchCache } from '@/lib/use-fetch';
import { DateField } from '@/components/date-field';
import { Button, Chip, ChipRail, Field, ScreenScroll, SectionLabel, Txt } from '@/components/ui';
import type { Contact } from './contacts';

const PLATFORMS = ['Instagram', 'YouTube', 'Facebook', 'X', 'LinkedIn', 'Blog', 'Other'];
const STAGE_OPTIONS: { value: PersonalProject['status']; label: string }[] = [
  { value: 'planning', label: 'Planning' },
  { value: 'active', label: 'In progress' },
  { value: 'on_hold', label: 'On hold' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];

export interface PersonalProject {
  id: string;
  title: string;
  description: string | null;
  contact_id: string | null;
  customer_name: string | null;
  budget: number | null;
  status: 'planning' | 'active' | 'on_hold' | 'completed' | 'cancelled';
  platforms?: string[] | null;
  start_date: string | null;
  due_date: string | null;
  updated_at: string;
}

export default function PersonalProjectScreen() {
  useFeatureSeen('outside');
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
  const [platforms, setPlatforms] = useState<string[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loaded, setLoaded] = useState(!id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    endpoints.listContacts<{ contacts: Contact[] }>().then((r) => setContacts(r.data?.contacts ?? []));
    if (!id) return;
    endpoints.getPersonalProject<{ project: PersonalProject }>(id).then((res) => {
      const p = res.data?.project;
      // Saving over fields that never loaded would wipe them.
      if (!p) { setError(res.error ?? 'Could not load this project. Go back and try again.'); return; }
      setLoaded(true);
      setTitle(p.title); setDescription(p.description ?? ''); setCustomer(p.customer_name ?? '');
      setContactId(p.contact_id); setBudget(p.budget != null ? String(p.budget) : '');
      setStart(p.start_date ?? ''); setDue(p.due_date ?? ''); setStatus(p.status);
      setPlatforms(p.platforms ?? []);
    });
  }, [id]);

  async function save() {
    if (!title.trim()) { setError('Give the project a name.'); return; }
    const amount = budget.trim() === '' ? null : Number(budget.replace(/[₹,\s]/g, ''));
    if (amount !== null && !(amount >= 0)) { setError('The amount should be a number.'); return; }
    setBusy(true); setError(null);
    const body = {
      title, description, customer_name: customer, contact_id: contactId, budget: amount,
      start_date: start || null, due_date: due || null, status, platforms,
    };
    const res = id
      ? await endpoints.updatePersonalProject(id, body)
      : await endpoints.createPersonalProject<{ project: PersonalProject }>(body);
    setBusy(false);
    if (!res.ok) { setError(res.error ?? 'Could not save.'); return; }
    invalidateFetchCache('personal-projects');
    // A new project opens straight into its workspace.
    const created = !id ? (res.data as { project?: PersonalProject } | null)?.project : null;
    if (created) router.replace({ pathname: '/external-project', params: { id: created.id } });
    else router.back();
  }

  return (
    <ScreenScroll>
      {id ? null : <Txt variant="callout" tone="soft">Work for a customer who is not on Influnet. Only you see it.</Txt>}
      <Field label="Project name" value={title} onChangeText={setTitle} autoCapitalize="sentences" />
      <Field label="Customer (optional)" value={customer} onChangeText={setCustomer} autoCapitalize="words" />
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
      <Field label="Amount (₹, optional)" value={budget} onChangeText={setBudget} keyboardType="numeric" />
      {id ? <>
      <DateField label="Starts" value={start} onChange={setStart} minToday={false} />
      <DateField label="Due" value={due} onChange={setDue} minToday={false} />
      <Field label="Details" value={description} onChangeText={setDescription} multiline />
      <SectionLabel>Platforms</SectionLabel>
      <ChipRail>
        {PLATFORMS.map((pl) => (
          <Chip
            key={pl}
            label={pl}
            selected={platforms.includes(pl)}
            onPress={() => setPlatforms((cur) => (cur.includes(pl) ? cur.filter((x) => x !== pl) : [...cur, pl]))}
          />
        ))}
      </ChipRail>
      <SectionLabel>How it is going</SectionLabel>
      <ChipRail>
        {STAGE_OPTIONS.map((s) => (
          <Chip key={s.value} label={s.label} selected={status === s.value} onPress={() => setStatus(s.value)} />
        ))}
      </ChipRail>
      </> : null}
      {error ? <Txt variant="footnote" tone="danger">{error}</Txt> : null}
      <Button label={id ? 'Save changes' : 'Add the project'} onPress={save} loading={busy} disabled={!loaded} />
    </ScreenScroll>
  );
}
