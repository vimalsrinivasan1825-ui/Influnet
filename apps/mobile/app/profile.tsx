/**
 * Profile.
 *
 * Opened from the side menu, behind the avatar at the top left of every tab. It is a screen over the
 * tabs, not a tab, so it owns its header and shows a back button.
 *
 * It used to be an account menu: name, avatar, a share button and three
 * links. Everything a creator's public page shows a brand — the follower and
 * engagement numbers, the recent posts, the videos, the ratings, the brands
 * they've delivered for — existed only on the web. So the answer to "how does
 * my profile look right now?" was "open a browser".
 *
 * It now reads the same /api/home payload the web dashboard reads, and renders
 * the public profile as the creator's own view of it. Editing, previewing and
 * every account control live in Settings.
 */
import { ActivityIndicator, Alert, Platform, Pressable, Share, View, useWindowDimensions } from 'react-native';
import { useIsFocused, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import {
  BadgeCheck,
  Camera,
  ChevronRight,
  Eye,
  Plus,
  Settings,
  Share2,
  Users,
} from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { appVersion } from '@/lib/build-info';
import { publicProfileUrl } from '@/lib/site';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { useInboxCount } from '@/lib/use-inbox-count';
import { endpoints } from '@/lib/api';
import { invalidateFetchCache, useFetch } from '@/lib/use-fetch';
import { PROFILE_CACHE_KEY } from '@/lib/home-data';
import { formatCount } from '@/lib/format';
import { uploadImage } from '@/lib/upload';
import {
  Avatar,
  Badge,
  Button,
  Card,
  ChipWrap,
  Chip,
  ProgressBar,
  Screen,
  ScreenScroll,
  SectionLabel,
  SettingsGroup,
  SettingsRow,
  SkeletonCard,
  TrendBars,
  Txt,
  VerifiedBadge,
  type TrendPoint,
} from '@/components/ui';
import { AppHeader } from '@/components/app-header';
import { Logo } from '@/components/brand/logo';
import { PostGrid, VideoList } from '@/components/content-grid';
import { usePortfolio } from '@/lib/use-portfolio';
import { ProBar } from '@/components/pro-bar';
import { RatingCard, RatingSummary, type BrandRating } from '@/components/brand-ratings';
import { ProfileHero, WorkGrid, PROFILE_STATS_OVERLAP, profileHeroHeight } from '@/components/profile-hero';
import { ProfileVisibilityToggles } from '@/components/profile-visibility-toggles';
import { PublicEmailCard } from '@/components/public-email';
import { followerRank, isSectionVisible, linkViews, type LinkVisitSummary } from '@influnet/core';
import { RankCard } from '@/components/rank-card';
import { LevelCard } from '@/components/level-up/level-card';
import {
  toConversationRows,
  type RawConversation,
  type RawConversationProject,
} from '@/lib/conversations';
import type { ApiResult } from '@influnet/api';

interface ViewerTotals {
  total: number;
  thisWeek?: number;
  visits?: LinkVisitSummary | null;
}

interface ProfilePayload {
  role: string;
  profile: { name: string; location: string | null; verified: boolean; verification_status: string };
  public_profile: {
    username?: string | null;
    bio?: string | null;
    niche?: string[];
    instagram_handle?: string | null;
    youtube_handle?: string | null;
    instagram_followers?: number | null;
    /** Every linked account together. Absent on an older backend. */
    total_followers?: number | null;
    youtube_subscribers?: number | null;
    avatar_url?: string | null;
    company_name?: string | null;
    logo_url?: string | null;
    industry?: string | null;
    /** 1, 5 or 10: top percent by Instagram followers. */
    follower_rank?: number | null;
  };
  public_path: string | null;
  social: {
    followers: number | null;
    engagement_rate: number | null;
    avg_views: number | null;
    posts_count: number | null;
    fetched_at?: string | null;
    // camelCase `takenAt`: /api/home passes the snapshot view straight through
    // (lib/public-profile/get-instagram-snapshot.ts), so it is NOT `taken_at`.
    posts?: {
      url: string;
      thumbUrl: string | null;
      views: number | null;
      likes: number | null;
      comments?: number | null;
      takenAt?: string | null;
    }[];
  } | null;
  youtube: {
    subscribers: number | null;
    avg_views: number | null;
    videos: { url: string; title: string; thumbUrl: string | null; views: number | null; publishedAt: string | null }[];
  } | null;
  past_collaborations?: string[];
  /** Self-reported demographics, parsed exactly as the public page parses them. */
  audience: {
    locations: { label: string; pct: number }[];
    ages: { label: string; pct: number }[];
    genders: { label: string; pct: number }[];
  } | null;
  reviews: {
    count: number;
    average: number | null;
    items: BrandRating[];
  } | null;
  counts: { ongoing: number; completed: number };
}

/** How many show here; the rest are one tap away. */
const WORK_SHOWN = 3;
const RATINGS_SHOWN = 2;

/** formatCount renders "—" for an unknown figure; the hero shows its own dash. */
function known(v: string): string | null {
  return v && v !== '—' && v !== '0' ? v : null;
}

export default function ProfileScreen() {
  const t = useTheme();
  const router = useRouter();
  const { profile, loadProfile } = useSession();
  const myUserId = useSession((s) => s.session?.user.id);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Tabs stay mounted, so a light status bar left on here would follow the user
  // to Home and every other white screen.
  const focused = useIsFocused();
  const [pastHero, setPastHero] = useState(false);
  const heroEnd = profileHeroHeight(width) - PROFILE_STATS_OVERLAP - insets.top;

  const { data, loading, refreshing, refresh } = useFetch<ProfilePayload>(
    () => endpoints.home<ProfilePayload>(),
    { cacheKey: PROFILE_CACHE_KEY },
  );

  /**
   * Same source the Connections screen reads (cacheKey 'connections' shares
   * its cache), so the count here always matches what tapping through to
   * /connections shows.
   */
  const { data: connectionsData } = useFetch(
    () =>
      endpoints.listConversations<{
        conversations: RawConversation[];
        projects: RawConversationProject[];
      }>(),
    { cacheKey: 'connections' },
  );
  const connectionsCount = toConversationRows(
    connectionsData?.conversations,
    connectionsData?.projects,
    myUserId,
  ).filter((row) => row.name && !row.gone).length;

  const { items: portfolioItems, remove: removePortfolioItem, setVisible: togglePortfolioItemVisible } = usePortfolio();

  /**
   * The section-visibility switches. Also a separate fetch: /api/home only
   * selects the columns it needs and doesn't carry this one, and this is the
   * same GET /api/profile the settings-style toggles PATCH against, so reading
   * and writing agree on one source.
   */
  const { data: fullProfile, setData: setFullProfile } = useFetch<{
    profile: { profile_section_visibility?: Record<string, boolean> };
  }>(() => endpoints.getProfile(), { cacheKey: 'profile-full' });
  const sectionsRef = useRef<Record<string, boolean>>({});
  const sectionSave = useRef<Promise<unknown>>(Promise.resolve());

  /** "Who viewed your profile" — creators only; businesses would get a 403. */
  const inboxCount = useInboxCount();
  const isCreatorRole = (profile?.role ?? null) === 'influencer';
  const { data: viewerSummary } = useFetch<ViewerTotals>(
    useCallback(
      () =>
        isCreatorRole
          ? endpoints.profileViewers<ViewerTotals>()
          : Promise.resolve({ ok: true, status: 204, data: null, error: null } as ApiResult<ViewerTotals>),
      [isCreatorRole],
    ),
    { cacheKey: isCreatorRole ? 'profile-viewers' : undefined },
  );

  // Everyone who opened the link, signed in or not. An older server sends only the signed-in total.
  const visits = viewerSummary?.visits;
  const viewed = visits ? linkViews(visits).total : viewerSummary?.total ?? 0;

  const isCreator = (data?.role ?? profile?.role) === 'influencer';
  const pp = data?.public_profile ?? {};
  const displayName = isCreator
    ? data?.profile.name ?? profile?.name
    : pp.company_name ?? profile?.company_name ?? profile?.name;
  // The captured Instagram picture is what a brand sees on the public page; the
  // locally-stored one is only a fallback for a creator with no snapshot yet.
  const avatar = isCreator ? pp.avatar_url ?? profile?.avatar_url : pp.logo_url ?? profile?.logo_url;
  const username = pp.username ?? profile?.username ?? null;
  const rank = isCreator ? followerRank(pp.follower_rank) : null;
  const verified = profile?.verified_badge || data?.profile.verified || data?.profile.verification_status === 'verified';

  const publicUrl = username ? publicProfileUrl(username) : null;

  const posts = data?.social?.posts ?? [];
  const videos = data?.youtube?.videos ?? [];
  const reviews = data?.reviews ?? null;
  const collabs = data?.past_collaborations ?? [];
  const audience = data?.audience ?? null;
  const hasAudience =
    !!audience && audience.locations.length + audience.ages.length + audience.genders.length > 0;
  const sectionVisibility = fullProfile?.profile?.profile_section_visibility ?? {};
  useEffect(() => {
    sectionsRef.current = fullProfile?.profile?.profile_section_visibility ?? {};
  }, [fullProfile]);
  /**
   * Curated work outranks the scraped feed, matching /c/[username]. This tab
   * exists to show a creator what a brand sees, so the fallback decision has
   * to match the PUBLIC one exactly — the section toggled on AND at least one
   * item actually visible, not just present. A creator who added one item and
   * then hid it must see their scraped posts return here too, or this screen
   * is showing them a profile that doesn't exist.
   */
  const hasPortfolio =
    isSectionVisible(sectionVisibility, 'portfolio') &&
    portfolioItems.some((i) => i.is_visible !== false);

  /**
   * One section switch. Always PATCHes the FULL current 3-key object: the column
   * is JSONB and a write replaces the whole value. Saves go one after another,
   * so two switches tapped quickly cannot overwrite each other's change.
   */
  function saveSection(key: string, next: boolean): Promise<boolean> {
    const put = (on: boolean | undefined) => {
      sectionsRef.current = { ...sectionsRef.current };
      if (on === undefined) delete sectionsRef.current[key];
      else sectionsRef.current[key] = on;
      const now = sectionsRef.current;
      setFullProfile((prev) => (prev ? { ...prev, profile: { ...prev.profile, profile_section_visibility: now } } : prev));
    };
    const before = sectionsRef.current[key];
    put(next);
    const saving = sectionSave.current.then(async () => {
      const res = await endpoints.updateProfile({ profile_section_visibility: sectionsRef.current });
      if (res.ok) return true;
      put(before);
      Alert.alert('Could not save that', res.error ?? undefined);
      return false;
    });
    sectionSave.current = saving.catch(() => false);
    return saving;
  }

  // Reach across the most recent posts. Views is the honest measure where
  // Instagram reports it; likes+comments is the fallback for stills.
  const postTrend: TrendPoint[] = posts
    .slice(0, 6)
    .reverse()
    .map((post, i) => ({
      label: post.takenAt
        ? new Date(post.takenAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
        : `#${i + 1}`,
      value: post.views ?? (post.likes ?? 0) + (post.comments ?? 0),
    }));

  const followers = pp.total_followers ?? data?.social?.followers ?? pp.instagram_followers ?? null;
  // The figures on the public page, in the same order. Followers is every linked
  // account together; the public page lists each proven account by itself.
  const stats = isCreator
    ? [
        { label: 'Followers', value: formatCount(followers) },
        {
          label: 'Engagement',
          value: data?.social?.engagement_rate != null ? `${data.social.engagement_rate}%` : '—',
        },
        // Instagram's scraper rarely returns a usable view count; YouTube's feed
        // always does, so the tile shows real views instead of disappearing.
        { label: 'Avg views', value: formatCount(data?.social?.avg_views ?? data?.youtube?.avg_views ?? null) },
        { label: 'Subscribers', value: formatCount(data?.youtube?.subscribers ?? pp.youtube_subscribers ?? null) },
      ]
        // formatCount renders an em dash for "not known" — a tile reading "—"
        // is worse than no tile, so unknown figures are dropped entirely.
        .filter((s) => s.value && s.value !== '0' && s.value !== '—')
    : [];

  async function share() {
    if (!publicUrl) return;
    // iOS appends `url` after `message`, so sending the link in both put it
    // in the chat twice. One field carries it on each platform.
    await Share.share(
      Platform.OS === 'ios'
        ? { message: `${displayName} on Influnet`, url: publicUrl }
        : { message: `${displayName} on Influnet — ${publicUrl}` },
    );
  }

  /**
   * Change the profile picture (avatar for creators, logo for businesses).
   * Web has had this since launch (Settings → "Change image"); mobile had no
   * way to set one at all — a creator who signed up on the phone stayed on
   * the initials fallback forever unless they opened a browser.
   */
  async function changeAvatar() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        'Photo access needed',
        'Allow photo library access in Settings to change your picture.'
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.85,
    });
    if (result.canceled || !result.assets[0]) return;

    const asset = result.assets[0];
    setAvatarBusy(true);
    try {
      const { url } = await uploadImage(
        { uri: asset.uri, fileName: asset.fileName, mimeType: asset.mimeType },
        'profile'
      );
      const field = isCreator ? 'avatar_url' : 'logo_url';
      const res = await endpoints.updateProfile({ [field]: url });
      if (!res.ok) throw new Error(res.error || 'Could not save your new picture.');

      await loadProfile();
      invalidateFetchCache('profile-public');
      await refresh();
    } catch (err) {
      Alert.alert('Upload failed', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setAvatarBusy(false);
    }
  }

  return (
    <Screen padded={false}>
      {/* Creators get the v2 hero: the photo runs under the status bar, so the
          bar is light until the photo scrolls away; the app's dark one returns
          after that, over the strip at the end of this screen. */}
      {isCreator ? (
        focused && !pastHero ? <StatusBar style="light" /> : null
      ) : (
        <AppHeader title="Profile" showBack showAvatar={false} />
      )}

      <ScreenScroll
        padded={false}
        refreshing={refreshing}
        onRefresh={refresh}
        onScroll={isCreator ? (e) => setPastHero(e.nativeEvent.contentOffset.y > heroEnd) : undefined}
      >
        {isCreator ? (
          <ProfileHero
            name={displayName ?? 'Your profile'}
            username={username}
            city={data?.profile.location ?? profile?.location ?? null}
            photoUrl={avatar ?? null}
            verified={!!verified}
            followers={known(formatCount(followers))}
            engagement={data?.social?.engagement_rate != null ? `${data.social.engagement_rate}%` : null}
            collabs={data?.counts.completed ?? 0}
            niches={pp.niche?.length ? pp.niche : profile?.niche ?? []}
            instagram={{
              handle: pp.instagram_handle ?? null,
              followers: known(formatCount(data?.social?.followers ?? pp.instagram_followers ?? null)),
            }}
            youtube={{
              handle: pp.youtube_handle ?? null,
              subscribers: known(formatCount(data?.youtube?.subscribers ?? pp.youtube_subscribers ?? null)),
            }}
            avatarBusy={avatarBusy}
            onBack={() => (router.canGoBack() ? router.back() : router.replace('/home'))}
            onNotifications={() => router.push('/notifications')}
            unread={inboxCount}
            onShare={publicUrl ? share : null}
            onChangePhoto={changeAvatar}
            onEdit={() => router.push('/edit-profile')}
            onLinkAccounts={() => router.push('/social-accounts')}
          />
        ) : null}

        <View style={{ paddingHorizontal: t.spacing.screen, paddingTop: isCreator ? t.spacing.sm : 0, gap: t.spacing.md }}>
        {!isCreator ? (
        <Card raised style={{ gap: t.spacing.md, alignItems: 'center' }}>
          <Pressable
            onPress={changeAvatar}
            disabled={avatarBusy}
            accessibilityRole="button"
            accessibilityLabel={isCreator ? 'Change profile picture' : 'Change logo'}
            style={{ position: 'relative' }}
          >
            <Avatar uri={avatar} name={displayName} size={76} />
            <View
              style={{
                position: 'absolute',
                bottom: -2,
                right: -2,
                width: 26,
                height: 26,
                borderRadius: 13,
                backgroundColor: t.color.brand,
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: 2,
                borderColor: t.color.surfaceCard,
              }}
            >
              {avatarBusy ? (
                <ActivityIndicator size="small" color={t.color.white} />
              ) : (
                <Camera size={13} color={t.color.white} />
              )}
            </View>
          </Pressable>

          <View style={{ alignItems: 'center', gap: 3 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Txt variant="title2">{displayName ?? 'Your profile'}</Txt>
              {verified ? <VerifiedBadge size={17} /> : null}
            </View>
            {username ? (
              <Txt variant="callout" tone="muted">
                @{username}
              </Txt>
            ) : null}
            {data?.profile.location ?? profile?.location ? (
              <Txt variant="footnote" tone="muted">
                {data?.profile.location ?? profile?.location}
              </Txt>
            ) : null}
          </View>

          {pp.bio || profile?.headline || profile?.tagline ? (
            <Txt variant="callout" tone="soft" center>
              {pp.bio ?? profile?.headline ?? profile?.tagline}
            </Txt>
          ) : null}

          {isCreator && (pp.niche?.length || profile?.niche?.length) ? (
            <ChipWrap>
              {(pp.niche?.length ? pp.niche : profile?.niche ?? []).slice(0, 4).map((n) => (
                <Chip key={n} label={n} />
              ))}
            </ChipWrap>
          ) : null}

          <View style={{ flexDirection: 'row', gap: 10, alignSelf: 'stretch' }}>
            <View style={{ flex: 1 }}>
              <Button label="Edit profile" size="md" onPress={() => router.push('/edit-profile')} />
            </View>
            {publicUrl ? (
              <View style={{ flex: 1 }}>
                <Button label="Share" variant="secondary" size="md" onPress={share} icon={<Share2 size={16} color={t.color.content} />} />
              </View>
            ) : null}
          </View>
        </Card>
        ) : null}

        {isCreator ? <LevelCard /> : null}

        {rank ? <RankCard rank={rank} username={username} /> : null}

        {/* ── Connections, up top per user request — was buried in Manage ── */}
        <Pressable onPress={() => router.push('/connections')} accessibilityRole="button">
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
            <View
              style={{
                width: 36,
                height: 36,
                borderRadius: 18,
                backgroundColor: t.color.brandSoft,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Users size={17} color={t.color.brand} />
            </View>
            <View style={{ flex: 1 }}>
              <Txt variant="bodyStrong">{connectionsCount} {connectionsCount === 1 ? 'Connection' : 'Connections'}</Txt>
              <Txt variant="footnote" tone="muted">Everyone you've worked with</Txt>
            </View>
            <ChevronRight size={18} color={t.color.contentMuted} />
          </Card>
        </Pressable>

        {/* ── Who viewed your profile — LinkedIn's most-opened card ── */}
        {isCreator ? (
          <Pressable onPress={() => router.push('/profile-viewers')} accessibilityRole="button">
            <Card style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 18,
                  backgroundColor: t.color.brandSoft,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Eye size={17} color={t.color.brand} />
              </View>
              <View style={{ flex: 1 }}>
                <Txt variant="bodyStrong">
                  {viewed
                    ? `${formatCount(viewed)} profile ${viewed === 1 ? 'view' : 'views'}`
                    : 'Who viewed your profile'}
                </Txt>
                <Txt variant="footnote" tone="muted">
                  {visits && viewed
                    ? `Last ${visits.window_days} days · see where from`
                    : viewerSummary?.thisWeek
                    ? `${viewerSummary.thisWeek} this week · see who`
                    : 'Brands and creators who opened your profile'}
                </Txt>
              </View>
              <ChevronRight size={18} color={t.color.contentMuted} />
            </Card>
          </Pressable>
        ) : null}

        <ProBar />

        {loading && !data ? <SkeletonCard /> : null}

        {/* Nothing captured yet is a state worth naming — an empty profile with
            no explanation reads as a broken app rather than an unlinked one. */}
        {isCreator && data && !data.social && !data.youtube ? (
          <Card style={{ gap: t.spacing.sm }}>
            <Txt variant="bodyStrong">Connect your accounts</Txt>
            <Txt variant="footnote" tone="muted">
              Your followers, engagement and recent posts appear here — and on your public
              profile — once Instagram or YouTube is linked.
            </Txt>
            <Button label="Add an account" size="md" variant="secondary" onPress={() => router.push('/social-accounts')} />
          </Card>
        ) : null}

        {/* ── What shows publicly ───────────────────────────────────── */}
        {/* Rendered only once the column exists (undefined = 088 not applied
            yet), same guard the web editor uses. */}
        {isCreator && fullProfile?.profile?.profile_section_visibility !== undefined ? (
          <ProfileVisibilityToggles
            visibility={sectionVisibility}
            onSave={saveSection}
          />
        ) : null}

        {isCreator ? <PublicEmailCard /> : null}

        {/* ── Portfolio: past work, with proof where we have it ───── */}
        {/* Sits above the brand-name chips because it supersedes them — a grid
            of actual work is what the chips were always a stand-in for. */}
        {isCreator ? (
          <>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <Txt style={{ fontSize: 19, lineHeight: 24, fontWeight: '800', letterSpacing: -0.5 }}>Work</Txt>
              {portfolioItems.length > 0 ? (
                <Button
                  label="Add"
                  size="md"
                  variant="ghost"
                  inline
                  haptic={false}
                  icon={<Plus size={15} color={t.color.brand} />}
                  onPress={() => router.push('/portfolio/add')}
                />
              ) : null}
            </View>

            {portfolioItems.length > 0 ? (
              <>
                <WorkGrid
                  items={portfolioItems.slice(0, WORK_SHOWN)}
                  onDelete={removePortfolioItem}
                  onToggleVisible={togglePortfolioItemVisible}
                />
                {portfolioItems.length > WORK_SHOWN ? (
                  <Button label={`See all ${portfolioItems.length}`} size="md" variant="secondary" onPress={() => router.push('/portfolio')} />
                ) : null}
              </>
            ) : (
              <Card style={{ gap: t.spacing.sm }}>
                <Txt variant="bodyStrong">Show the work you've already done</Txt>
                <Txt variant="footnote" tone="muted">
                  Paste a link to any Instagram post or YouTube video you've made and it
                  becomes a card here. Collaborations you complete on Influnet are added
                  automatically, with the verified mark.
                </Txt>
                <Button
                  label="Add past work"
                  size="md"
                  variant="secondary"
                  icon={<Plus size={16} color={t.color.content} />}
                  onPress={() => router.push('/portfolio/add')}
                />
              </Card>
            )}
          </>
        ) : null}

        {/* ── Content, and how it performed ───────────────────────── */}
        {/* Both of these used to sit on Home, where they answered a question
            nobody opens Home to ask. They belong with the rest of the public
            profile — this is the screen for "how do I look to a brand?". */}
        {isCreator &&
        !hasPortfolio &&
        isSectionVisible(sectionVisibility, 'instagram_posts') &&
        posts.some((p) => p.thumbUrl) ? (
          <>
            <SectionLabel>Recent posts</SectionLabel>
            <Card style={{ gap: t.spacing.lg }}>
              <PostGrid posts={posts} />
              {postTrend.some((p) => p.value > 0) ? (
                <View style={{ gap: t.spacing.sm }}>
                  <Txt
                    variant="caption"
                    tone="muted"
                    style={{ textTransform: 'uppercase', letterSpacing: 0.8 }}
                  >
                    Reach per recent post
                  </Txt>
                  <TrendBars data={postTrend} formatValue={formatCount} />
                </View>
              ) : null}
            </Card>
          </>
        ) : null}

        {isCreator &&
        !hasPortfolio &&
        isSectionVisible(sectionVisibility, 'youtube_videos') &&
        videos.some((v) => v.thumbUrl) ? (
          <>
            <SectionLabel>Latest videos</SectionLabel>
            <Card>
              <VideoList videos={videos} />
            </Card>
          </>
        ) : null}

        {/* ── Who is watching ─────────────────────────────────────── */}
        {isCreator && hasAudience ? (
          <>
            <SectionLabel>Audience breakdown</SectionLabel>
            <Card style={{ gap: t.spacing.lg }}>
              {(
                [
                  ['Top locations', audience!.locations],
                  ['Age range', audience!.ages],
                  ['Gender', audience!.genders],
                ] as const
              )
                .filter(([, slices]) => slices.length > 0)
                .map(([label, slices]) => (
                  <View key={label} style={{ gap: t.spacing.sm }}>
                    <Txt
                      variant="caption"
                      tone="muted"
                      style={{ textTransform: 'uppercase', letterSpacing: 0.8 }}
                    >
                      {label}
                    </Txt>
                    {slices.map((s) => (
                      <View
                        key={s.label}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}
                      >
                        <Txt variant="footnote" tone="soft" style={{ width: 74 }} numberOfLines={1}>
                          {s.label}
                        </Txt>
                        <View style={{ flex: 1 }}>
                          <ProgressBar progress={Math.min(1, s.pct / 100)} />
                        </View>
                        <Txt
                          variant="footnote"
                          style={{ width: 38, textAlign: 'right', fontVariant: ['tabular-nums'] }}
                        >
                          {s.pct}%
                        </Txt>
                      </View>
                    ))}
                  </View>
                ))}
            </Card>
          </>
        ) : null}

        {/* ── Proof of delivered work ─────────────────────────────── */}
        {isCreator && reviews && reviews.count > 0 ? (
          <>
            <Txt style={{ fontSize: 19, lineHeight: 24, fontWeight: '800', letterSpacing: -0.5 }}>Brand ratings</Txt>
            <RatingSummary average={reviews.average} count={reviews.count} />
            {reviews.items.slice(0, RATINGS_SHOWN).map((r) => (
              <RatingCard key={r.id} rating={r} lines={3} />
            ))}
            {reviews.count > RATINGS_SHOWN ? (
              <Button label={`View all ${reviews.count}`} size="md" variant="secondary" onPress={() => router.push('/reviews')} />
            ) : null}
          </>
        ) : null}

        {isCreator && collabs.length > 0 ? (
          <>
            <SectionLabel>Brands you've worked with</SectionLabel>
            <Card>
              <ChipWrap>
                {collabs.slice(0, 12).map((b) => (
                  <Chip key={b} label={b} />
                ))}
              </ChipWrap>
            </Card>
          </>
        ) : null}

        {isCreator && !verified ? (
          <Card style={{ gap: t.spacing.sm, borderColor: t.color.brand + '40' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
              <BadgeCheck size={18} color={t.color.brand} />
              <Txt variant="bodyStrong" style={{ flex: 1 }}>
                Get verified
              </Txt>
              <Badge label="Recommended" tone="brand" />
            </View>
            <Txt variant="footnote" tone="muted">
              Prove you own your Instagram account. Verified creators get more
              requests and better rates.
            </Txt>
            <Button
              label="Start verification"
              size="md"
              onPress={() => router.push('/verification')}
            />
          </Card>
        ) : null}

        {/* Everything you change lives in Settings: one door, not ten rows. */}
        <SettingsGroup>
          <SettingsRow
            icon={Settings}
            title="Settings"
            hint="Profile, notifications, privacy and account"
            onPress={() => router.push('/settings')}
          />
        </SettingsGroup>

        {/* Signs off the screen the way an About panel would — and gives the
            mark a home on the one tab that is entirely about you. */}
        <View style={{ alignItems: 'center', gap: t.spacing.xs, paddingTop: t.spacing.lg }}>
          <Logo size={26} />
          <Txt variant="caption" tone="muted">
            Influnet {appVersion() ?? ''}
          </Txt>
        </View>
        </View>
      </ScreenScroll>

      {/* Keeps rows from showing through the clock once the photo is gone. */}
      {isCreator && pastHero ? (
        <View
          pointerEvents="none"
          style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top, backgroundColor: t.color.surface }}
        />
      ) : null}
    </Screen>
  );
}
