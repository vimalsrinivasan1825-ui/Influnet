/** "Rate Influnet", shown on Home now and then (lib/app-rating.ts decides when). */
import { Modal, View } from 'react-native';
import { Star } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { Button, Card, Txt } from '@/components/ui';
import { rateApp, useAppRatingPrompt } from '@/lib/app-rating';

export function AppRatingPrompt({ blocked }: { blocked: boolean }) {
  const t = useTheme();
  const { visible, close } = useAppRatingPrompt(blocked);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 }}>
        <Card style={{ gap: t.spacing.md }}>
          <View style={{ flexDirection: 'row', gap: 6 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {[0, 1, 2, 3, 4].map((i) => <Star key={i} size={26} color={t.color.brand} fill={t.color.brand} />)}
          </View>
          <Txt variant="title2">Rate Influnet</Txt>
          <Txt variant="body" tone="soft">Your rating on Google Play helps more creators and brands find us. It takes a few seconds.</Txt>
          <View style={{ gap: 8, marginTop: t.spacing.xs }}>
            <Button
              label="Rate on Google Play"
              onPress={() => {
                close();
                void rateApp();
              }}
            />
            <Button label="Not now" variant="ghost" onPress={close} />
          </View>
        </Card>
      </View>
    </Modal>
  );
}
