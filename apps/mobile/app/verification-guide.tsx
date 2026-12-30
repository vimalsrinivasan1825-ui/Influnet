/** "How to verify", filling the screen, with the way back to the real thing under it. */
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { useInstagramFound } from '@/lib/instagram-found';
import { publicProfileUrl } from '@/lib/site';
import { VerifyGuide } from '@/components/verification/verify-guide';
import { Button } from '@/components/ui';

export default function VerificationGuideScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const profile = useSession((s) => s.profile);
  const found = useInstagramFound(profile?.instagram_handle);
  return (
    <View style={{ flex: 1, backgroundColor: t.color.surface, paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.sm, paddingBottom: Math.max(insets.bottom, 12), gap: t.spacing.sm }}>
      <View style={{ flex: 1 }}>
        <VerifyGuide
          link={publicProfileUrl(profile?.username || 'yourname')}
          handle={profile?.instagram_handle}
          name={profile?.name}
          avatarUrl={found?.avatarUrl}
          followers={found?.followers}
        />
      </View>
      <Button label="I'm ready" onPress={() => (router.canGoBack() ? router.back() : router.replace('/verification'))} />
    </View>
  );
}
