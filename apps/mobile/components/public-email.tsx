/**
 * The email on a creator's public page (migration 307): the switch on Profile, and the
 * question on Home. Nothing is shown until they say yes, and they can change their mind.
 */
import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PUBLIC_EMAIL_TEXT, cleanPublicEmail, isPublicEmail, suggestPublicEmail } from '@influnet/core';
import { endpoints } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import { Button, Card, Field, Toggle, Txt } from '@/components/ui';

interface Mine { email: string | null; suggested: string }

/** Null until it is known, or when this server has no such setting yet. */
function useMine() {
  const [mine, setMine] = useState<Mine | null>(null);
  useEffect(() => {
    let live = true;
    void endpoints.getProfile<{ profile: { public_email?: string | null; bio?: string | null; email?: string | null } }>().then((r) => {
      const p = r.data?.profile;
      if (live && p && p.public_email !== undefined) setMine({ email: p.public_email, suggested: suggestPublicEmail(p.bio, p.email) });
    });
    return () => { live = false; };
  }, []);
  return [mine, setMine] as const;
}

async function save(email: string | null): Promise<boolean> {
  if (email !== null && !isPublicEmail(email)) {
    Alert.alert(PUBLIC_EMAIL_TEXT.bad);
    return false;
  }
  const res = await endpoints.updateProfile({ public_email: email });
  if (!res.ok) Alert.alert('Could not save that', res.error ?? undefined);
  return res.ok;
}

const field = { autoCapitalize: 'none', autoCorrect: false, keyboardType: 'email-address', placeholder: 'you@example.com' } as const;

export function PublicEmailCard() {
  const t = useTheme();
  const [mine, setMine] = useMine();
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!mine) return null;
  const text = typed ?? mine.email ?? mine.suggested;
  const email = cleanPublicEmail(text);
  const put = async (next: string | null) => {
    const ok = await save(next);
    if (ok) setMine({ ...mine, email: next });
    return ok;
  };
  return (
    <Card style={{ gap: t.spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt variant="bodyStrong">{PUBLIC_EMAIL_TEXT.title}</Txt>
          <Txt variant="footnote" tone="muted">{PUBLIC_EMAIL_TEXT.hint}</Txt>
        </View>
        <Toggle value={!!mine.email} onSave={(on) => put(on ? email : null)} label={PUBLIC_EMAIL_TEXT.title} />
      </View>
      <Field {...field} label="Email to show" value={text} onChangeText={setTyped} />
      {mine.email && email !== mine.email ? (
        <Button label="Save" size="md" loading={busy} onPress={async () => { setBusy(true); await put(email); setBusy(false); }} />
      ) : null}
    </Card>
  );
}

const askedKey = (userId: string) => `influnet.public-email.asked.v1.${userId}`;

/** Asked once on Home. Either answer ends it; Profile keeps the switch. */
export function PublicEmailAsk({ userId }: { userId: string }) {
  const t = useTheme();
  const [mine] = useMine();
  const [due, setDue] = useState(false);
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void AsyncStorage.getItem(askedKey(userId)).catch(() => '1').then((v) => live && setDue(!v));
    return () => { live = false; };
  }, [userId]);
  if (!due || !mine || mine.email) return null;
  const text = typed ?? mine.suggested;
  const done = () => {
    void AsyncStorage.setItem(askedKey(userId), '1').catch(() => {});
    setDue(false);
  };
  return (
    <View style={[{ backgroundColor: t.color.surfaceCard, borderRadius: 26, padding: 18, gap: 14 }, t.shadows.card]}>
      <View style={{ gap: 3 }}>
        <Txt variant="title2">{PUBLIC_EMAIL_TEXT.ask}</Txt>
        <Txt variant="footnote" tone="soft">{PUBLIC_EMAIL_TEXT.hint}</Txt>
      </View>
      <Field {...field} accessibilityLabel="Email to show" value={text} onChangeText={setTyped} />
      <View style={{ gap: 8 }}>
        <Button
          variant="brand"
          label={PUBLIC_EMAIL_TEXT.yes}
          size="md"
          loading={busy}
          onPress={async () => {
            setBusy(true);
            const ok = await save(cleanPublicEmail(text));
            setBusy(false);
            if (ok) done();
          }}
        />
        <Button variant="ghost" label={PUBLIC_EMAIL_TEXT.no} size="md" onPress={done} />
      </View>
    </View>
  );
}
