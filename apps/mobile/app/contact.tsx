/** Add or edit one contact. `?id=` edits; `?kind=` picks the list for a new one. */
import { useEffect, useState } from 'react';
import { Alert, Linking } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { endpoints } from '@/lib/api';
import { invalidateFetchCache } from '@/lib/use-fetch';
import { Button, Field, ScreenScroll, SegmentedControl, Txt } from '@/components/ui';
import type { Contact } from './contacts';

export default function ContactScreen() {
  const router = useRouter();
  const { id, kind: kindParam } = useLocalSearchParams<{ id?: string; kind?: string }>();
  const [kind, setKind] = useState<'client' | 'other'>(kindParam === 'other' ? 'other' : 'client');
  const [name, setName] = useState('');
  const [company, setCompany] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    endpoints.listContacts<{ contacts: Contact[] }>().then((res) => {
      const c = res.data?.contacts.find((x) => x.id === id);
      if (!c) return;
      setKind(c.kind); setName(c.name); setCompany(c.company ?? '');
      setPhone(c.phone ?? ''); setEmail(c.email ?? ''); setNotes(c.notes ?? '');
    });
  }, [id]);

  async function save() {
    if (!name.trim()) { setError('A name is required.'); return; }
    setBusy(true); setError(null);
    const body = { kind, name, company, phone, email, notes };
    const res = id ? await endpoints.updateContact(id, body) : await endpoints.createContact(body);
    setBusy(false);
    if (!res.ok) { setError(res.error ?? 'Could not save.'); return; }
    invalidateFetchCache('contacts');
    router.back();
  }

  function remove() {
    Alert.alert('Delete this contact?', 'Projects that mention them keep their name.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: async () => {
          const res = await endpoints.deleteContact(id!);
          if (!res.ok) { setError(res.error ?? 'Could not delete.'); return; }
          invalidateFetchCache('contacts');
          router.back();
        },
      },
    ]);
  }

  return (
    <ScreenScroll>
      <SegmentedControl
        segments={[{ value: 'client', label: 'Client' }, { value: 'other', label: 'Other' }]}
        value={kind}
        onChange={setKind}
      />
      <Field label="Name" value={name} onChangeText={setName} autoCapitalize="words" />
      <Field label="Company" value={company} onChangeText={setCompany} autoCapitalize="words" />
      <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
      <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
      <Field label="Notes" value={notes} onChangeText={setNotes} multiline />
      {error ? <Txt variant="footnote" tone="danger">{error}</Txt> : null}
      <Button label={id ? 'Save changes' : 'Save contact'} onPress={save} loading={busy} />
      {id && phone ? <Button label="Call" variant="secondary" onPress={() => Linking.openURL(`tel:${phone}`)} /> : null}
      {id ? <Button label="Delete contact" variant="secondary" onPress={remove} /> : null}
    </ScreenScroll>
  );
}
