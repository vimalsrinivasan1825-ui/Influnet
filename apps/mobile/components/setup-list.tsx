/**
 * What is left from the short signup, first thing on Home until it is done:
 * verify Instagram, then a few things to fill in, each with the stars it pays.
 */
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { SETUP, verifyDeadline, type CreatorSetup } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { InstagramIcon } from '@/components/social-icons';
import { StarPrice } from '@/components/page-designs/star-price';
import { Button, Txt } from '@/components/ui';

export function SetupList({ setup }: { setup: CreatorSetup }) {
  const t = useTheme();
  const router = useRouter();
  const left = setup.items.filter((i) => !i.done);
  const total = setup.items.length + 1;
  const done = total - left.length - (setup.locked ? 1 : 0);
  return (
    <View style={[{ padding: 16, gap: 14, borderRadius: t.radii.xl, backgroundColor: t.color.surfaceCard }, t.shadows.card]}>
      {setup.locked ? (
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <InstagramIcon size={52} />
            <View style={{ flex: 1, gap: 2 }}>
              <Txt variant="title2" style={{ fontSize: 18, lineHeight: 23 }}>{setup.lost_handle && !setup.handle ? 'Add your own Instagram' : setup.link ? 'Put your link back' : 'Verify your Instagram'}</Txt>
              <Txt variant="footnote" tone="soft">{setup.lost_handle && !setup.handle ? `@${setup.lost_handle} was verified by its owner. ` : setup.link ? 'Your Influnet link is off your Instagram. ' : ''}Brands cannot see you, and you cannot apply, until you do.</Txt>
              {verifyDeadline(setup) ? <Txt variant="footnote" tone="brand" style={{ fontWeight: '700' }}>{verifyDeadline(setup)}</Txt> : null}
            </View>
          </View>
          <Button variant="brand" label={setup.link ? 'Add my link' : setup.verify_stars > 0 ? `Verify and get ${setup.verify_stars} stars` : 'Verify now'} onPress={() => router.push('/verification')} />
        </View>
      ) : null}
      {setup.short && left.length > 0 ? (
        <View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8, paddingBottom: 6 }}>
            <Txt variant="bodyStrong">Finish your profile</Txt>
            <Txt variant="footnote" tone="muted">{done} of {total} done</Txt>
          </View>
          {left.slice(0, 3).map((item) => (
            <Pressable
              key={item.key}
              onPress={() => router.push({ pathname: '/setup/[item]', params: { item: item.key } })}
              accessibilityRole="button"
              accessibilityLabel={`${SETUP[item.key].title}${item.stars ? ` ${item.stars} stars` : ''}`}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, borderTopWidth: 1, borderTopColor: t.color.hairline, opacity: pressed ? 0.5 : 1 })}
            >
              <Txt variant="body" numberOfLines={1} style={{ flex: 1 }}>{SETUP[item.key].title}</Txt>
              {item.stars > 0 ? <StarPrice stars={item.stars} size={18} /> : null}
              <ChevronRight size={18} color={t.color.contentMuted} />
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}
