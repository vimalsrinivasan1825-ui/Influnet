/**
 * What Influnet is for (owner, 2026-12-31). People arrived asking for projects.
 * Influnet does not hand them out: the creator brings the brand with one link, and
 * the whole deal runs here. Opened from Home, the empty tabs and the help search.
 */
import { View, type ImageSourcePropType } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useAppCards } from '@/lib/app-cards';
import { useSession } from '@/lib/session';
import { sendLinkToBrand } from '@/lib/share-link';
import { publicProfileUrlDisplay } from '@/lib/site';
import { useTheme } from '@/lib/theme';
import { ART } from '@/lib/topic-art';
import { DetailScreen } from '@/components/detail-screen';
import { Appear, Button, StickyFooter, Txt } from '@/components/ui';

interface Step { art: ImageSourcePropType; title: string; body: string }

const CREATOR: Step[] = [
  { art: ART.chat, title: 'A brand messages you', body: 'On Instagram, WhatsApp or email. Reply with your Influnet link.' },
  { art: ART.briefcase, title: 'They send you a request', body: 'They open your link, make an account and tell you what they need.' },
  { art: ART.calendar, title: 'You do the project here', body: 'Agree the terms, chat, send your draft and get it approved.' },
  { art: ART.coin, title: 'You get paid', body: 'The advance and the final payment are both tracked in the project.' },
  { art: ART.badge, title: 'Your page gets better', body: 'Finished work and ratings show on it, so the next brand trusts you faster.' },
];
const BRAND: Step[] = [
  { art: ART.search, title: 'Pick a creator', body: 'Open their Influnet page to see real numbers and past work.' },
  { art: ART.briefcase, title: 'Send a request', body: 'Say what you need, when and for how much.' },
  { art: ART.calendar, title: 'Run the project here', body: 'Agree the terms, chat, check the draft and approve it.' },
  { art: ART.coin, title: 'Pay step by step', body: 'An advance to start, the rest when you approve.' },
];

export default function HowItWorks() {
  const t = useTheme();
  const router = useRouter();
  const profile = useSession((s) => s.profile);
  const creator = profile?.role === 'influencer';
  const username = profile?.username;
  // Until Instagram is verified the page is not open to brands, so a link would lead nowhere.
  const locked = useAppCards((s) => s.setup)?.locked;
  const steps = creator ? CREATOR : BRAND;
  const title = creator ? 'Bring your brand deals here' : 'Your creator projects, in one place';

  return (
    <DetailScreen
      art={creator ? ART.rocket : ART.megaphone}
      title={title}
      footer={
        <StickyFooter>
          {creator && locked
            ? <Button variant="brand" label="Verify my Instagram first" onPress={() => router.push('/verification')} />
            : creator ? <Button variant="brand" label="Send my link to a brand" onPress={() => sendLinkToBrand(username)} />
            : <Button variant="brand" label="Find a creator" onPress={() => router.push('/search')} />}
        </StickyFooter>
      }
    >
      <Appear index={0} style={{ gap: t.spacing['2xl'] }}>
        <View style={{ gap: 6 }}>
          <Txt variant="title1" center accessibilityRole="header">{title}</Txt>
          <Txt variant="body" tone="soft" center>
            {creator ? 'Influnet runs your deals from the first message to the payment.' : 'From the first request to the final payment.'}
          </Txt>
          {creator && username ? <Txt variant="callout" tone="brand" center numberOfLines={1} style={{ marginTop: 4 }}>{publicProfileUrlDisplay(username)}</Txt> : null}
        </View>
        <View>
          {steps.map((s, i) => (
            <View key={s.title} style={{ flexDirection: 'row', gap: 16 }}>
              {/* The line down the left joins one step to the next. */}
              <View style={{ alignItems: 'center' }}>
                <View style={{ width: 56, height: 56, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.surfaceMuted }}>
                  <Image source={s.art} contentFit="contain" accessible={false} style={{ width: 40, height: 40 }} />
                </View>
                {i < steps.length - 1 ? <View style={{ flex: 1, minHeight: 18, width: 2, backgroundColor: t.color.hairline }} /> : null}
              </View>
              <View accessible style={{ flex: 1, gap: 3, paddingTop: 4, paddingBottom: 22 }}>
                <Txt variant="title3">{s.title}</Txt>
                <Txt variant="body" tone="soft">{s.body}</Txt>
              </View>
            </View>
          ))}
        </View>
        {creator ? (
          <View style={{ borderRadius: 24, padding: 18, gap: 6, backgroundColor: t.color.surfaceMuted }}>
            <Txt variant="title3">Does Influnet give me projects?</Txt>
            <Txt variant="body" tone="soft">No. You bring the brand, and Influnet manages the deal. Some brands also post campaigns here, and you can apply to those.</Txt>
            <Button variant="ghost" size="md" label="See campaigns" onPress={() => router.push('/campaigns')} />
          </View>
        ) : null}
      </Appear>
    </DetailScreen>
  );
}
