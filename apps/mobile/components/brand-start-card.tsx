/**
 * "You can start today", on a business's Home until its first request. Businesses thought
 * they had to be verified before they could do anything (owner, 2027-01-02).
 */
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { START_TEXT } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { ART } from '@/lib/topic-art';
import { Button, Txt } from '@/components/ui';

export function BrandStartCard({ waiting }: { waiting: boolean }) {
  const t = useTheme();
  const router = useRouter();
  return (
    <View style={[{ gap: 16, padding: 18, borderRadius: 26, backgroundColor: t.color.surfaceCard }, t.shadows.card]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View style={{ flex: 1, gap: 3 }}>
          <Txt variant="title2">{START_TEXT.title}</Txt>
          <Txt variant="footnote" tone="soft">{waiting ? START_TEXT.waiting : START_TEXT.ready}</Txt>
        </View>
        <Image source={ART.search} contentFit="contain" accessible={false} style={{ width: 68, height: 68 }} />
      </View>
      <View style={{ gap: 10 }}>
        {START_TEXT.steps.map((step, i) => (
          <View key={step} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.brandSoft }}>
              <Txt variant="caption" style={{ color: t.color.brand, fontWeight: '700' }}>{i + 1}</Txt>
            </View>
            <Txt variant="callout" style={{ flex: 1 }}>{step}</Txt>
          </View>
        ))}
      </View>
      <Button label={START_TEXT.button} size="md" onPress={() => router.push('/search')} />
    </View>
  );
}
