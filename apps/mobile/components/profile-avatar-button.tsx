/**
 * The signed-in person's avatar, at the top left of every tab.
 *
 * A tap opens the side menu, a long-press opens the account switcher. Both are
 * mounted once in app/(tabs)/_layout.tsx, so this works from any tab.
 */
import { Pressable } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useSession } from '@/lib/session';
import { useAccountSheet } from '@/lib/use-account-sheet';
import { useSideMenu } from '@/lib/use-side-menu';
import { Avatar } from '@/components/ui';

export function ProfileAvatarButton({ size = 38 }: { size?: number }) {
  const profile = useSession((s) => s.profile);
  const uri = profile?.role === 'influencer' ? profile?.avatar_url : profile?.logo_url;

  return (
    <Pressable
      onPress={() => useSideMenu.getState().open()}
      onLongPress={() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        useAccountSheet.getState().open();
      }}
      delayLongPress={300}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel="Your menu. Long-press to switch account."
    >
      <Avatar uri={uri} name={profile?.name ?? null} size={size} />
    </Pressable>
  );
}
