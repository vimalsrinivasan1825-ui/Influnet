/** Your public page: the look it has now, and every look it could have. All of them can be tried. */
import { View, useWindowDimensions } from 'react-native';
import { Redirect, Stack, useRouter } from 'expo-router';
import { useAppCards } from '@/lib/app-cards';
import { useFeatureSeen } from '@/lib/feature-seen';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { DESIGNS, designById, type PageDesign } from '@/lib/page-designs/catalog';
import { useMyPage } from '@/lib/page-designs/use-my-page';
import { DesignGrid } from '@/components/page-designs/design-grid';
import { StarPrice } from '@/components/page-designs/star-price';
import { Button, Card, ErrorState, PressableScale, Screen, ScreenScroll, Txt } from '@/components/ui';

/** More than this many and they are shown as ready-made pictures: a phone cannot draw them all. */
const MANY = 4;

export default function PageDesignsScreen() {
  useFeatureSeen('designs');
  const t = useTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const username = useSession((s) => s.profile?.username);
  const across = Math.min(width, 640) - t.spacing.screen * 2;
  const { page, person, on, offered, waiting, topics, price, left, put, error, refresh } = useMyPage();
  const now = designById(on ?? undefined);
  const setup = useAppCards((st) => st.setup);
  const open = (d: PageDesign) => router.push({ pathname: '/page-designs/[id]', params: { id: d.id } });
  const says = (d: PageDesign) => {
    const mine = offered(d.id);
    if (!page) return { text: '' };
    if (waiting(d.id)) return { text: 'Almost yours' };
    return mine ? { text: mine.owned && (mine.niche || mine.stars !== 0) ? 'Yours' : 'Free', strong: true } : { text: 'Coming soon' };
  };
  const nextItem = setup?.items.find((i) => !i.done)?.key;

  // Switched off since this screen was opened: the section editor is what they have.
  if (page && !page.enabled) return <Redirect href="/profile-design" />;
  if (!page && error) return <Screen><Stack.Screen options={{ title: 'Your public page' }} /><ErrorState message={error} onRetry={refresh} /></Screen>;
  const needs = !page ? null
    : !page.instagram_verified ? { say: 'Verify your Instagram to put a design on your page.', label: 'Verify Instagram', go: () => router.push('/verification') }
    : !page.photo ? { say: 'Add a profile photo to put a design on your page.', label: 'Add a photo', go: () => router.push('/edit-profile') }
    : !page.profile_done && topics.length ? { say: 'Fill in the rest of your profile and the design made for your topic is yours. It is free.', label: 'Finish my profile', go: () => (nextItem ? router.push({ pathname: '/setup/[item]', params: { item: nextItem } }) : router.push('/edit-profile')) }
    : null;

  return (
    <ScreenScroll>
      <Stack.Screen options={{ title: 'Your public page' }} />

      <Card style={{ gap: t.spacing.md }}>
        <View style={{ flexDirection: 'row', gap: t.spacing.md, alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <Txt variant="footnote" tone="muted">On your page now</Txt>
            <Txt variant="title3">{now?.name ?? 'Classic'}</Txt>
            {username ? <Txt variant="footnote" tone="soft" numberOfLines={1}>influnet.io/{username}</Txt> : null}
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: t.spacing.sm }}>
          <Button
            label="See it"
            size="md"
            variant="secondary"
            style={{ flex: 1 }}
            disabled={!username}
            onPress={() => router.push({ pathname: '/creator/public/[username]', params: { username: username! } })}
          />
          {now ? null : <Button label="Edit sections" size="md" variant="secondary" style={{ flex: 1 }} onPress={() => router.push('/profile-design')} />}
        </View>
      </Card>

      {needs ? (
        <Card style={{ gap: t.spacing.md, marginTop: t.spacing.md }}>
          <Txt variant="body">{needs.say}</Txt>
          <Button label={needs.label} size="md" onPress={needs.go} />
        </Card>
      ) : null}

      {topics.length ? (
        <View style={{ marginTop: t.spacing.xl }}>
          <Txt variant="title2" accessibilityRole="header">{topics.length > MANY ? 'One for every topic' : topics.length === 1 ? 'Made for your topic' : 'Made for your topics'}</Txt>
          <Txt variant="body" tone="soft" style={{ marginTop: 4 }}>{topics.length > MANY ? 'Open any of them to see it with your own photo and work.' : 'A look of its own for what you do.'}</Txt>
          <DesignGrid designs={topics} width={across} person={person} plain={topics.length > MANY || (!!page && !person)} on={on} says={says} cost={() => null} onOpen={open} />
        </View>
      ) : null}

      <View style={{ marginTop: t.spacing.xl, gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <Txt variant="title2" accessibilityRole="header" style={{ flexShrink: 1 }}>Try a new look</Txt>
          {page?.stars ? (
            <PressableScale onPress={() => router.push('/level/stars')} accessibilityRole="button" accessibilityLabel={`You have ${left} stars`}>
              <View style={{ paddingHorizontal: 12, minHeight: 36, justifyContent: 'center', borderRadius: 18, backgroundColor: t.color.surfaceCard }}><StarPrice stars={left} /></View>
            </PressableScale>
          ) : null}
        </View>
        <Txt variant="body" tone="soft">See any of them with your own photo and work, then put one on your page.</Txt>
      </View>

      <DesignGrid designs={DESIGNS} width={across} person={person} plain={!!page && !person} on={on} says={says} cost={(d) => price(d.id)} onOpen={open} />
      {page?.active ? <Button label="Go back to Classic" variant="ghost" onPress={() => void put(null)} style={{ marginTop: t.spacing.lg }} /> : null}
    </ScreenScroll>
  );
}
