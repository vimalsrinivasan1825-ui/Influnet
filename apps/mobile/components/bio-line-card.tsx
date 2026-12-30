/**
 * "Add this to your Instagram bio": for a creator whose bio we have read and found
 * without the line. It shows the line and opens app/bio-line.tsx, where they pick
 * or type one. Copied or closed, it stays away for a week; the next follower update
 * that finds the line ends it for good.
 */
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { X } from 'lucide-react-native';
import { BIO_LINE } from '@influnet/core';
import { snoozeBioLine, useOwnBioLine } from '@/lib/bio-line';
import { useTheme } from '@/lib/theme';
import { InstagramIcon } from '@/components/social-icons';
import { Button, Txt } from '@/components/ui';

export function BioLineCard({ userId, link }: { userId: string; link: string }) {
  const t = useTheme();
  const router = useRouter();
  const { own } = useOwnBioLine(userId);
  const [closed, setClosed] = useState(false);
  if (closed) return null;
  return (
    <View style={[{ backgroundColor: t.color.surfaceCard, borderRadius: 26, padding: 18, gap: 14 }, t.shadows.card]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <InstagramIcon size={40} />
        <Txt style={{ flex: 1, fontSize: 17, lineHeight: 22, fontWeight: '600', letterSpacing: -0.3 }}>Add this to your Instagram bio</Txt>
        <Pressable
          onPress={() => {
            snoozeBioLine(userId);
            setClosed(true);
          }}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Close for a week"
          style={{ alignSelf: 'flex-start' }}
        >
          <X size={18} color={t.color.contentMuted} />
        </Pressable>
      </View>
      <View style={{ borderRadius: 16, paddingHorizontal: 14, paddingVertical: 11, backgroundColor: t.color.surfaceMuted, gap: 1 }}>
        <Txt variant="callout" numberOfLines={2} style={{ fontWeight: '500' }}>{own ?? BIO_LINE}</Txt>
        <Txt variant="footnote" tone="brand" numberOfLines={1}>{link.replace(/^https?:\/\//, '')}</Txt>
      </View>
      <Button label="Add to my bio" size="md" onPress={() => router.push('/bio-line')} />
    </View>
  );
}
