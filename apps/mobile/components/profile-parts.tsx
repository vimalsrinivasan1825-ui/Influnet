/** The pieces a creator's and a brand's basic page share. */
import { useState, type ReactNode } from 'react';
import { View, type ImageSourcePropType } from 'react-native';
import { Image } from 'expo-image';
import { useTheme } from '@/lib/theme';
import { Txt } from '@/components/ui';
import { VerifiedMark } from '@/components/ui/verified-mark';

const SIZE = 148;

/** Their photo or logo in a white frame. With none, or one that will not load,
 *  the object for their topic, so the page never opens on two grey letters. */
export function ProfilePicture({ uri, logo, art, name }: { uri?: string | null; logo?: boolean; art: ImageSourcePropType; name: string }) {
  const t = useTheme();
  const [broken, setBroken] = useState<string | null>(null);
  const shown = uri && broken !== uri ? uri : null;
  const radius = logo ? 40 : SIZE / 2;
  return (
    <View style={[{ width: SIZE, height: SIZE, borderRadius: radius, padding: 5, backgroundColor: t.color.surfaceCard }, t.shadows.card]}>
      <View style={{ flex: 1, borderRadius: radius - 5, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.surfaceCard }}>
        {shown ? (
          <Image
            source={{ uri: shown }}
            onError={() => setBroken(shown)}
            contentFit={logo ? 'contain' : 'cover'}
            transition={150}
            accessibilityLabel={logo ? `${name} logo` : `${name}'s photo`}
            style={{ width: '100%', height: '100%' }}
          />
        ) : (
          <Image source={art} contentFit="contain" accessible={false} style={{ width: 96, height: 96 }} />
        )}
      </View>
    </View>
  );
}

export function ProfileTitle({ name, verified, line, about, children }: { name: string; verified?: boolean; line?: string | null; about?: string | null; children?: ReactNode }) {
  return (
    <View style={{ alignItems: 'center', gap: 6 }}>
      <View accessible accessibilityRole="header" accessibilityLabel={verified ? `${name}, verified` : name} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, maxWidth: '100%' }}>
        <Txt variant="title1" center style={{ flexShrink: 1 }}>{name}</Txt>
        {verified ? <VerifiedMark size={22} /> : null}
      </View>
      {line ? <Txt variant="callout" tone="muted" center>{line}</Txt> : null}
      {about ? <Txt variant="body" tone="soft" center style={{ marginTop: 6 }}>{about}</Txt> : null}
      {children}
    </View>
  );
}

export function ProfileSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 12 }}>
      <Txt variant="title3" accessibilityRole="header">{title}</Txt>
      {children}
    </View>
  );
}
