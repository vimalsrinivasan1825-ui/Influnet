/**
 * Every social account a creator has, and every one they could add. Reached
 * from Profile, Edit profile, Settings and Home's setup card.
 */
import { View } from 'react-native';
import { ScreenScroll, Txt } from '@/components/ui';
import { SocialAccountSheet, SocialAccountsList, useSocialAccounts } from '@/components/social-accounts';

export default function SocialAccountsScreen() {
  const socials = useSocialAccounts();
  return (
    <View style={{ flex: 1 }}>
      <ScreenScroll>
        <Txt variant="callout" tone="soft">
          Tap a network to add it, then verify it with your Influnet link. Brands see it once it is verified.
        </Txt>
        <Txt variant="callout" style={{ fontWeight: '600' }}>Influnet never asks for your social media passwords.</Txt>
        <SocialAccountsList state={socials} />
      </ScreenScroll>
      <SocialAccountSheet state={socials} />
    </View>
  );
}
