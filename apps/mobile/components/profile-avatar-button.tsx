/**
 * The signed-in person's avatar, at the top left of every tab, in a gold ring on Pro.
 *
 * A tap opens the side menu, a long-press opens the account switcher. Both are
 * mounted once in app/(tabs)/_layout.tsx, so this works from any tab.
 */
import { Pressable } from 'react-native';
import { useIsFocused } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useSession } from '@/lib/session';
import { useAccountSheet } from '@/lib/use-account-sheet';
import { openSideMenu } from '@/lib/use-side-menu';
import { Avatar } from '@/components/ui';
import { ProRing } from '@/components/pro/pro-ring';

export function ProfileAvatarButton({ size = 38, idle }: { size?: number; /** A plain ring in this colour while not on Pro. */ idle?: string }) {
  const profile = useSession((s) => s.profile);
  const seen = useIsFocused();
  const uri = profile?.role === 'influencer' ? profile?.avatar_url : profile?.logo_url;

  return (
    <Pressable
      onPress={openSideMenu}
      onLongPress={() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        useAccountSheet.getState().open();
      }}
      delayLongPress={300}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel="Your menu. Long-press to switch account."
    >
      <ProRing size={size} idle={idle} paused={!seen}>
        {(inner) => <Avatar uri={uri} name={profile?.name ?? null} size={inner} />}
      </ProRing>
    </Pressable>
  );
}
