/**
 * Where "Work with me" on a creator's page lands in the app (influnet://work-with/<name>).
 * Signed in: that creator. Signed out: the name is kept, so it is still known once the
 * account is made.
 */
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { rememberCreator } from '@/lib/brought-by';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { ART } from '@/lib/topic-art';
import { DetailScreen } from '@/components/detail-screen';
import { Button, Screen, StickyFooter, Txt } from '@/components/ui';

export default function WorkWith() {
  const t = useTheme();
  const router = useRouter();
  const { username: raw } = useLocalSearchParams<{ username: string }>();
  const username = (raw ?? '').toLowerCase();
  const { session, ready, profile } = useSession();
  const [kept, setKept] = useState(false);
  const moved = useRef(false);

  useEffect(() => {
    if (!/^[a-z0-9_]{3,30}$/.test(username)) return router.replace('/');
    void rememberCreator(username, 'link').then(() => setKept(true));
  }, [username, router]);

  useEffect(() => {
    if (!kept || !ready || !session || !profile || moved.current) return;
    moved.current = true;
    // Home underneath, so Back has somewhere to go.
    router.replace('/home');
    router.push({ pathname: '/creator/[username]', params: { username } });
  }, [kept, ready, session, profile, username, router]);

  if (!ready || session) {
    return (
      <Screen>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={t.color.brand} /></View>
      </Screen>
    );
  }

  return (
    <DetailScreen
      art={ART.briefcase}
      title={`Work with @${username}`}
      footer={
        <StickyFooter>
          <View style={{ gap: 10 }}>
            <Button variant="brand" label="Create a business account" onPress={() => router.push('/signup/business')} />
            <Button variant="secondary" label="I have an account" onPress={() => router.push('/login')} />
          </View>
        </StickyFooter>
      }
    >
      <View style={{ gap: 6 }}>
        <Txt variant="title1" center accessibilityRole="header">{`Work with @${username}`}</Txt>
        <Txt variant="body" tone="soft" center>Make a free business account and send your request. It takes about 2 minutes, and we remember who you came for.</Txt>
      </View>
    </DetailScreen>
  );
}
