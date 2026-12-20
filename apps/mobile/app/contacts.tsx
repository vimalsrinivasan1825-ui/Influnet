/**
 * Contacts — people a creator works with, kept in two lists: the clients they
 * make work for, and everyone else (agencies, editors, locations, vendors).
 * Private to the account; nothing here is visible to anyone else.
 */
import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Plus, Users } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { endpoints } from '@/lib/api';
import { useFetch } from '@/lib/use-fetch';
import {
  Avatar, Button, EmptyState, ErrorState, ListGroup, ListRow, ScreenScroll,
  SegmentedControl, SkeletonCard,
} from '@/components/ui';

export interface Contact {
  id: string;
  kind: 'client' | 'other';
  name: string;
  company: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
}

export default function ContactsScreen() {
  const t = useTheme();
  const router = useRouter();
  const [kind, setKind] = useState<'client' | 'other'>('client');
  const { data, error, loading, refreshing, refresh } = useFetch(
    () => endpoints.listContacts<{ contacts: Contact[] }>(),
    { cacheKey: 'contacts' },
  );
  const rows = (data?.contacts ?? []).filter((c) => c.kind === kind);

  return (
    <ScreenScroll refreshing={refreshing} onRefresh={refresh} centerShort={rows.length === 0}>
      <SegmentedControl
        segments={[
          { value: 'client', label: 'Client contacts', count: (data?.contacts ?? []).filter((c) => c.kind === 'client').length },
          { value: 'other', label: 'Other contacts', count: (data?.contacts ?? []).filter((c) => c.kind === 'other').length },
        ]}
        value={kind}
        onChange={setKind}
      />
      <Button
        label={kind === 'client' ? 'Add client contact' : 'Add other contact'}
        icon={<Plus size={18} color={t.color.white} />}
        onPress={() => router.push({ pathname: '/contact', params: { kind } })}
      />
      {loading ? (
        <SkeletonCard />
      ) : error ? (
        <ErrorState message={error} onRetry={refresh} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<Users size={24} color={t.color.brand} />}
          title={kind === 'client' ? 'No client contacts yet' : 'No other contacts yet'}
          body={kind === 'client' ? 'Keep the people you shoot for in one place.' : 'Agencies, editors, studios, vendors — anyone else you work with.'}
        />
      ) : (
        <ListGroup>
          {rows.map((c, i) => (
            <ListRow
              key={c.id}
              index={i}
              title={c.name}
              subtitle={[c.company, c.phone ?? c.email].filter(Boolean).join(' · ') || undefined}
              left={<Avatar name={c.name} />}
              onPress={() => router.push({ pathname: '/contact', params: { id: c.id } })}
              style={i > 0 ? { borderTopWidth: 1, borderTopColor: t.color.hairline } : undefined}
            />
          ))}
        </ListGroup>
      )}
    </ScreenScroll>
  );
}
