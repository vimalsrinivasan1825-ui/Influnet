/**
 * "A product of Tecstellar" — the owner credit at the bottom centre of the
 * launch screen. Shared by the animated splash and the static boot screen so
 * the credit does not change place or size when one hands over to the other.
 *
 * The caption is text, so callers render this only once the bundled font has
 * registered (same rule as the status line — see splash.tsx). The logo is the
 * original-colour Tecstellar lockup on transparent, trimmed to its artwork
 * (assets/tecstellar-logo.png, 900×138).
 */
import { View } from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Txt } from '@/components/ui';

const LOGO = require('../../assets/tecstellar-logo.png');
const LOGO_W = 118;
const LOGO_H = Math.round((LOGO_W * 138) / 900);

export function TecstellarCredit() {
  const insets = useSafeAreaInsets();
  return (
    <View
      pointerEvents="none"
      accessible
      accessibilityLabel="A product of Tecstellar"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: Math.max(insets.bottom, 16) + 20,
        alignItems: 'center',
        gap: 8,
      }}
    >
      <Txt style={{ fontSize: 11, lineHeight: 14, fontWeight: '500', color: '#8A8A95', letterSpacing: 0.3 }}>
        A product of
      </Txt>
      <Image
        source={LOGO}
        style={{ width: LOGO_W, height: LOGO_H }}
        contentFit="contain"
        cachePolicy="memory-disk"
        transition={0}
      />
    </View>
  );
}
