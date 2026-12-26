/**
 * Home's header: the logo, who you are, today's star, and the two places you go from here.
 *
 * Home does not use `AppHeader` because it is the one tab whose content starts
 * with cards rather than a page title: nothing sits between them and the greeting.
 */
import { Pressable, useWindowDimensions, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Bell, Search } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { Txt } from '@/components/ui';
import { Logo } from '@/components/brand/logo';
import { StarButton } from '@/components/level-up/star-button';
import { GuideLauncherButton } from '@/components/guides/guide-launcher';
import { ProfileAvatarButton } from '@/components/profile-avatar-button';

export function HomeHeader({
  name,
  greeting,
  isCreator,
  star,
  unread,
}: {
  name: string | null;
  greeting: string;
  isCreator: boolean;
  /** Show the star: a creator, with Level Up on. */
  star: boolean;
  unread?: number;
}) {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  // A small phone keeps every button and gives the name what is left.
  const small = width < 350;

  // First name only. A greeting is a greeting, not an address label — and the
  // full string is what used to force AppHeader down a type size and onto two
  // lines.
  const firstName = (name ?? '').trim().split(/\s+/)[0] || null;
  return (
    <View
      style={{
        paddingTop: insets.top + t.spacing.sm,
        paddingBottom: t.spacing.lg,
        paddingHorizontal: small ? 14 : t.spacing.screen,
        gap: t.spacing.md,
      }}
    >
      {/* ── Greeting + controls ──────────────────────────────────────
          One row, because these are all "who am I / where do I go" chrome and
          the cards below are the content. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: small ? 6 : 8 }}>
        <Logo size={small ? 28 : 36} />
        <View style={{ flex: 1, gap: 1 }}>
          <Txt variant="footnote" tone="muted" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            {greeting}
          </Txt>
          <Txt variant="title2" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
            {firstName ?? 'Welcome'}
          </Txt>
        </View>

        {/* A creator's star takes this place; the guides are in Settings and at
            the top of every other tab. A brand has the search button as well, so
            below 400 wide the guides give way to its name. */}
        {star ? <StarButton /> : isCreator || width >= 400 ? <GuideLauncherButton /> : null}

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

        <ProfileAvatarButton size={44} />
      </View>
    </View>
  );
}
