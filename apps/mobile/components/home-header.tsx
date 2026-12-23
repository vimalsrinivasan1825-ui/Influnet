/**
 * Home's header: who you are, and the two places you go from here.
 *
 * Home does not use `AppHeader` because it is the one tab whose content starts
 * with a card rather than a page title. On an account with work in it the
 * next-move card IS the headline, so nothing sits between it and the greeting.
 *
 * Only a brand-new account gets the large two-line headline: it has no next
 * move yet, and naming the destination ("your first collab") beats describing
 * the emptiness. The line break is authored, not measured, so the accent always
 * lands on a whole phrase.
 */
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Bell, Search } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { Txt } from '@/components/ui';
import { Appear } from '@/components/ui/motion';
import { GuideLauncherButton } from '@/components/guides/guide-launcher';
import { ProfileAvatarButton } from '@/components/profile-avatar-button';

export function HomeHeader({
  name,
  greeting,
  firstRun,
  isCreator,
  unread,
}: {
  name: string | null;
  greeting: string;
  /** Nothing has ever happened on this account yet. */
  firstRun: boolean;
  isCreator: boolean;
  unread?: number;
}) {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  // First name only. A greeting is a greeting, not an address label — and the
  // full string is what used to force AppHeader down a type size and onto two
  // lines.
  const firstName = (name ?? '').trim().split(/\s+/)[0] || null;
  // Day one only. Once there is work on the screen, the next-move card is the
  // headline and a sentence above it only pushes it down.
  const [lead, accent] = isCreator
    ? ["Let's land your", 'first collab']
    : ["Let's find your", 'first creator'];

  return (
    <View
      style={{
        paddingTop: insets.top + t.spacing.sm,
        paddingBottom: t.spacing.lg,
        paddingHorizontal: t.spacing.screen,
        gap: t.spacing.md,
      }}
    >
      {/* ── Greeting + controls ──────────────────────────────────────
          One row, because these are all "who am I / where do I go" chrome and
          the headline below is the content. Separating them is what lets the
          headline start at the left margin at full width instead of being
          squeezed into whatever the icons leave over — which is the actual
          reason the old header could not run large type. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <ProfileAvatarButton size={46} />
        <View style={{ flex: 1, gap: 1 }}>
          <Txt variant="footnote" tone="muted" numberOfLines={1}>
            {greeting}
          </Txt>
          <Txt variant="title2" numberOfLines={1}>
            {firstName ?? 'Welcome'}
          </Txt>
        </View>

        <GuideLauncherButton />

        {/* Businesses only: a creator has no roster to look through, so this
            opened a screen that could only tell them so. */}
        {isCreator ? null : (
          <Pressable
            onPress={() => router.push('/search')}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Find a creator"
            style={({ pressed }) => ({
              width: 44,
              height: 44,
              borderRadius: 22,
              backgroundColor: t.color.surfaceCard,
              borderWidth: 1,
              borderColor: t.color.hairline,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <Search size={20} color={t.color.content} />
          </Pressable>
        )}

        <Pressable
          onPress={() => router.push('/notifications')}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={
            unread ? `Notifications, ${unread} unread` : 'Notifications'
          }
          style={({ pressed }) => ({
            width: 44,
            height: 44,
            borderRadius: 22,
            backgroundColor: t.color.surfaceCard,
            borderWidth: 1,
            borderColor: t.color.hairline,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <Bell size={20} color={t.color.content} />
          {/* A number, not a dot. "How many" is what decides whether you tap. */}
          {unread && unread > 0 ? (
            <View
              style={{
                position: 'absolute',
                top: 4,
                right: 2,
                minWidth: 18,
                height: 18,
                paddingHorizontal: 4,
                borderRadius: 9,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: t.color.brand2,
                borderWidth: 2,
                borderColor: t.color.surfaceCard,
              }}
            >
              <Txt
                variant="caption"
                style={{ color: t.color.white, fontSize: 10, lineHeight: 12, fontWeight: '800' }}
              >
                {unread > 99 ? '99+' : unread}
              </Txt>
            </View>
          ) : null}
        </Pressable>
      </View>

      {/* ── The headline ─────────────────────────────────────────────
          `allowFontScaling` stays on (accessibility), but the whole block is
          allowed to grow rather than being clamped to two lines — someone at
          200% text size gets four lines of readable headline instead of two
          lines of clipped one. */}
      {firstRun ? (
      <Appear distance={10}>
        <Txt variant="hero" style={{ marginTop: t.spacing.xs }}>
          {lead}
          {'\n'}
          <Txt variant="hero" style={{ color: t.color.brand }}>
            {accent}
          </Txt>
        </Txt>
      </Appear>
      ) : null}
    </View>
  );
}
