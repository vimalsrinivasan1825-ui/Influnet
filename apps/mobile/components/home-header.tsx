/**
 * Home's top row: your photo and name, today's star, the two places you go from
 * here, and the logo at the right (owner, 2026-12-27). It sits on the coloured top (home-hero.tsx), so everything is white.
 *
 * Home does not use `AppHeader` because it is the one tab with no page title.
 */
import { Pressable, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { useRouter } from 'expo-router';
import { Bell, Search } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { homeLogoSpot } from '@/lib/home-hero';
import { useIntro } from '@/lib/intro';
import { Txt } from '@/components/ui';
import { Logo } from '@/components/brand/logo';
import { StarButton } from '@/components/level-up/star-button';
import { GuideLauncherButton } from '@/components/guides/guide-launcher';
import { ProfileAvatarButton } from '@/components/profile-avatar-button';

/** A round button on the coloured top. */
export const ON_HERO = 'rgba(0,0,0,0.22)';
const round: ViewStyle = { width: 42, height: 42, borderRadius: 21, backgroundColor: ON_HERO, alignItems: 'center', justifyContent: 'center' };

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
  const { width } = useWindowDimensions();
  // A small phone keeps every button and gives the name what is left.
  const small = width < 350;
  const spot = homeLogoSpot(width, 0, t.spacing.screen);
  const landing = useIntro((s) => s.playing);

  // First name only. A greeting is a greeting, not an address label — and the
  // full string is what used to force AppHeader down a type size and onto two
  // lines.
  const firstName = (name ?? '').trim().split(/\s+/)[0] || null;
  return (
    <View
      pointerEvents="box-none"
      style={{ position: 'absolute', left: 0, right: 0, bottom: 4, height: 42, paddingHorizontal: spot.pad }}
    >
      {/* ── Greeting + controls ──────────────────────────────────────
          One row, because these are all "who am I / where do I go" chrome and
          the slides below are the content. */}
      <View pointerEvents="box-none" style={{ flexDirection: 'row', alignItems: 'center', gap: small ? 6 : 8 }}>
        <View style={{ borderRadius: 21, borderWidth: 2, borderColor: t.color.white }}>
          <ProfileAvatarButton size={38} />
        </View>
        <View pointerEvents="none" style={{ flex: 1 }}>
          <Txt variant="footnote" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ color: t.color.white, fontWeight: '600', lineHeight: 17 }}>
            {greeting}
          </Txt>
          <Txt variant="title2" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ color: t.color.white, fontSize: 19, lineHeight: 23, fontWeight: '800' }}>
            {firstName ?? 'Welcome'}
          </Txt>
        </View>

        {/* A creator's star takes this place; the guides are in Settings and at
            the top of every other tab. A brand has the search button as well, so
            below 400 wide the guides give way to its name. */}
        {star ? <StarButton /> : isCreator || width >= 400 ? <GuideLauncherButton onHero /> : null}

        {/* Businesses only: a creator has no roster to look through, so this
            opened a screen that could only tell them so. */}
        {isCreator ? null : (
          <Pressable
            onPress={() => router.push('/search')}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Find a creator"
            style={({ pressed }) => [round, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Search size={20} color={t.color.white} />
          </Pressable>
        )}

        <Pressable
          onPress={() => router.push('/notifications')}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={
            unread ? `Notifications, ${unread} unread` : 'Notifications'
          }
          style={({ pressed }) => [round, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Bell size={20} color={t.color.white} />
          {/* A number, not a dot. "How many" is what decides whether you tap. */}
          {unread && unread > 0 ? (
            <View
              style={{
                position: 'absolute',
                top: -3,
                right: -3,
                minWidth: 18,
                height: 18,
                paddingHorizontal: 4,
                borderRadius: 9,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: t.color.brand2,
                borderWidth: 1.5,
                borderColor: t.color.white,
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

        {/* The mark is pink, so it needs white under it on a coloured ground. The
            opening animation's logo lands exactly here. */}
        <View style={{ opacity: landing ? 0 : 1, width: spot.disc, height: spot.disc, borderRadius: 21, backgroundColor: t.color.white, alignItems: 'center', justifyContent: 'center' }}>
          <Logo size={spot.mark} />
        </View>
      </View>
    </View>
  );
}
