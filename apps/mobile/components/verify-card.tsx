/**
 * "Verify your Instagram", said wherever a creator goes while they are locked: what it
 * opens on this screen, and how long they have. Draws nothing for everybody else.
 */
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowRight } from 'lucide-react-native';
import { verifyDeadline } from '@influnet/core';
import { useAppCards } from '@/lib/app-cards';
import { useTheme } from '@/lib/theme';
import { InstagramIcon } from '@/components/social-icons';
import { PressableScale, Txt } from '@/components/ui';

const WORDS = {
  requests: ['Verify to get requests', 'Brands cannot find you or send you work until your Instagram is verified.'],
  messages: ['Verify to hear from brands', 'New brands can message you once your Instagram is verified.'],
  projects: ['Verify to start projects', 'You can take on work once your Instagram is verified.'],
  campaigns: ['Verify to apply', 'You can look around. Applying opens once your Instagram is verified.'],
} as const;

export function VerifyCard({ on }: { on: keyof typeof WORDS }) {
  const t = useTheme();
  const router = useRouter();
  const setup = useAppCards((s) => s.setup);
  if (!setup?.locked) return null;
  const deadline = verifyDeadline(setup);
  const [title, body] = setup.link ? ['Put your link back', 'Your Influnet link is off your Instagram. Everything here opens again as soon as it is back.'] : WORDS[on];
  const white = { color: t.color.white };
  return (
    <PressableScale onPress={() => router.push('/verification')} accessibilityRole="button" accessibilityLabel={`${title}. ${body} ${deadline ?? ''}`}>
      <View style={[{ gap: 14, padding: 18, borderRadius: 26, backgroundColor: t.color.content }, t.shadows.card]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <InstagramIcon size={54} />
          <View style={{ flex: 1, gap: 2 }}>
            <Txt variant="title2" style={white}>{title}</Txt>
            <Txt variant="footnote" style={[white, { opacity: 0.78 }]}>{body}</Txt>
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <Txt variant="footnote" style={[white, { flex: 1, fontWeight: '700' }]}>{deadline ?? (!setup.link && setup.verify_stars > 0 ? `You get ${setup.verify_stars} stars` : 'It takes about a minute')}</Txt>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 42, paddingHorizontal: 18, borderRadius: 21, backgroundColor: t.color.brand }}>
            <Txt variant="bodyStrong" style={white}>{setup.link ? 'Add my link' : 'Verify now'}</Txt>
            <ArrowRight size={17} strokeWidth={2.4} color={t.color.white} />
          </View>
        </View>
      </View>
    </PressableScale>
  );
}
