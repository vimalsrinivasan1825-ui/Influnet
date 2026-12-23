/**
 * Phones and browsers signed in to this account (migration 210), run by the
 * account's owner: name them, or sign one out. Same data as web Settings.
 */
import { useRef, useState } from 'react';
import { Alert, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Monitor, Smartphone } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { useIsCreator } from '@/lib/session';
import { endpoints } from '@/lib/api';
import { useFetch } from '@/lib/use-fetch';
import { timeAgo } from '@/lib/format';
import { Button, EmptyState, ErrorState, Field, ListGroup, ListRow, ScreenScroll, Sheet, SkeletonCard, Txt, type SheetRef } from '@/components/ui';

interface DeviceSession {
  session_id: string;
  surface: 'mobile' | 'web';
  device: string | null;
  label: string | null;
  last_seen_at: string;
  is_current: boolean;
}
interface Access {
  limits: { mobile: number; web: number; source: 'standard' | 'pro' | 'granted'; enforced: boolean };
  sessions: DeviceSession[];
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
const nameOf = (s: DeviceSession) => s.label || s.device || (s.surface === 'mobile' ? 'Phone' : 'Browser');

export default function DevicesScreen() {
  const t = useTheme();
  const router = useRouter();
  const isCreator = useIsCreator();
  const sheet = useRef<SheetRef>(null);
  const [picked, setPicked] = useState<DeviceSession | null>(null);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState<'save' | 'out' | null>(null);
  const { data, error, loading, refreshing, refresh } = useFetch(() => endpoints.getAccess<Access>(), { cacheKey: 'devices' });

  const act = async (kind: 'save' | 'out') => {
    if (!picked) return;
    setBusy(kind);
    const res = kind === 'save' ? await endpoints.renameDevice(picked.session_id, label) : await endpoints.signOutDevice(picked.session_id);
    setBusy(null);
    if (!res.ok) return Alert.alert(kind === 'save' ? 'Could not rename' : 'Could not sign out', res.error ?? 'Please try again.');
    sheet.current?.close();
    refresh();
  };

  const l = data?.limits;
  return (
    <>
      <ScreenScroll refreshing={refreshing} onRefresh={refresh} contentContainerStyle={{ paddingTop: t.spacing.lg }}>
        {loading ? (
          <SkeletonCard />
        ) : error || !data || !l ? (
          <ErrorState message={error ?? 'Could not load your devices.'} onRetry={refresh} />
        ) : (
          <>
            <Txt variant="footnote" tone="soft" style={{ paddingHorizontal: 4 }}>
              {l.enforced
                ? `Your account can be open on ${plural(l.mobile, 'phone')} and ${plural(l.web, 'browser')} at the same time. Signing in on one more signs out the oldest.`
                : "Everywhere your account is signed in. Sign out anything you don't recognise."}
              {l.source === 'granted' ? ' Influnet set this for you.' : ''}
            </Txt>
            {data.sessions.length === 0 ? (
              <EmptyState icon={<Smartphone size={24} color={t.color.brand} />} title="Nothing to show yet" body="Devices appear here the next time they open Influnet." />
            ) : (
              <ListGroup>
                {data.sessions.map((s, i) => {
                  const Icon = s.surface === 'mobile' ? Smartphone : Monitor;
                  return (
                    <ListRow
                      key={s.session_id}
                      index={i}
                      title={nameOf(s)}
                      subtitle={[s.label ? s.device : null, s.is_current ? 'This phone, active now' : `Active ${timeAgo(s.last_seen_at)}`].filter(Boolean).join(' · ')}
                      left={<Icon size={20} color={s.is_current ? t.color.brand : t.color.contentSoft} />}
                      onPress={() => {
                        setPicked(s);
                        setLabel(s.label ?? '');
                        sheet.current?.expand();
                      }}
                    />
                  );
                })}
              </ListGroup>
            )}
            {l.enforced && l.source === 'standard' && isCreator ? (
              <Button label="Get more with Pro" variant="secondary" onPress={() => router.push('/billing')} />
            ) : null}
          </>
        )}
      </ScreenScroll>
      <Sheet ref={sheet} title={picked ? nameOf(picked) : 'Device'}>
        <View style={{ gap: t.spacing.md }}>
          <Field label="Name" value={label} onChangeText={setLabel} placeholder="e.g. Priya's phone" maxLength={40} />
          <Button label="Save name" onPress={() => void act('save')} loading={busy === 'save'} disabled={!!busy} />
          {picked && !picked.is_current ? (
            <Button
              label="Sign out this device"
              variant="danger"
              loading={busy === 'out'}
              disabled={!!busy}
              onPress={() =>
                Alert.alert(`Sign out ${nameOf(picked)}?`, 'Whoever is using it will need the password to get back in.', [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Sign out', style: 'destructive', onPress: () => void act('out') },
                ])
              }
            />
          ) : null}
        </View>
      </Sheet>
    </>
  );
}
