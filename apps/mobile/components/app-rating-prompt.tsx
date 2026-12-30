/**
 * "Rate Influnet", shown on Home (lib/app-rating.ts decides when). No stars or anything
 * else is offered for it: Google Play and Apple both remove apps that reward a rating.
 */
import { useEffect } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { usePathname } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { SCENE_TINT } from '@/lib/home-art';
import { STAR_ART } from '@/lib/level-up-art';
import { rateApp, useAppRated } from '@/lib/app-rating';
import { PopupOpen } from '@/lib/popup-busy';
import { MedalPopup } from '@/components/level-up/medal-popup';
import { TintGround } from '@/components/level-up/tint-ground';
import { Appear, Button, Txt } from '@/components/ui';

export function RateCard({ onClose }: { onClose: () => void }) {
  const size = useWindowDimensions().height < 640 ? 140 : 172;
  useEffect(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, []);
  return (
    <MedalPopup
      onClose={onClose}
      medal={<Image source={STAR_ART} contentFit="contain" accessible={false} style={{ width: size, height: size }} />}
      ground={<TintGround tint={SCENE_TINT.today} curve={22} />}
      head={
        <Appear index={4} distance={10} style={{ alignItems: 'center', gap: 6 }}>
          <Txt variant="title1" center accessibilityRole="header">Rate Influnet</Txt>
          <Txt variant="body" tone="soft" center>Your rating helps more creators and brands find us. It takes a few seconds.</Txt>
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 8, marginBottom: 6 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {[0, 1, 2, 3, 4].map((i) => (
              <Appear key={i} index={6 + i * 2} distance={12}>
                <Image source={STAR_ART} contentFit="contain" style={{ width: 40, height: 40 }} />
              </Appear>
            ))}
          </View>
        </Appear>
      }
    >
      <View style={{ gap: 4 }}>
        <Button
          variant="brand"
          label="Rate on Google Play"
          onPress={() => {
            onClose();
            void rateApp();
          }}
        />
        <Button variant="ghost" label="Not now" onPress={onClose} />
      </View>
    </MedalPopup>
  );
}

/** At the root of the app, over the tab bar. */
export function AppRatingHost() {
  const asking = useAppRated((s) => s.asking);
  const path = usePathname();
  const close = () => useAppRated.setState({ asking: false });
  // They went somewhere else: not on top of that screen, and not waiting for them on Home.
  useEffect(() => {
    if (asking && path !== '/home') close();
  }, [asking, path]);
  return asking && path === '/home' ? <><PopupOpen /><RateCard onClose={close} /></> : null;
}
