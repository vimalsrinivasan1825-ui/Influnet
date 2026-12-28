/**
 * A creator, at a glance: what a brand wants to know before it writes or says
 * yes. "See public profile" opens the full page from the website
 * (public/[username].tsx).
 *
 * Everything here comes from /api/creators/[username], which also decides the
 * buttons, so the gate can't be bypassed from the client.
 */
import { useRef, useState } from 'react';
import { Alert, Linking, Pressable, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ExternalLink, Flag, Handshake, Play } from 'lucide-react-native';
import type { AudienceBreakdown, CreatorSocial, PublicLevelUp } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { formatCount } from '@/lib/format';
import { maybeAskForPush } from '@/lib/push-prompt';
import { useSession } from '@/lib/session';
import { endpoints } from '@/lib/api';
import { nameFor } from '@/lib/conversations';
import { useFetch } from '@/lib/use-fetch';
import { campaignArt } from '@/lib/topic-art';
import { RatingCard, type BrandRating } from '@/components/brand-ratings';
import { DetailScreen, FactList, FactTiles, RoundButton } from '@/components/detail-screen';
import { CreatorProof } from '@/components/level-up/creator-proof';
import { PlatformMark } from '@/components/platform-mark';
import { ProfilePicture, ProfileSection, ProfileTitle } from '@/components/profile-parts';
import { ReportSheet } from '@/components/report-sheet';
import { Button, ErrorState, SkeletonCard, StickyFooter, Txt } from '@/components/ui';
import type { SheetRef } from '@/components/ui/sheet';

type CtaAction = 'edit' | 'work_with_me' | 'request_sent' | 'view_project' | 'view_only';

/** Only what this page draws. A part the creator hid comes back empty or absent. */
interface CreatorProfileResponse {
  data: {
    name: string;
    username: string;
    avatarUrl?: string | null;
    tagline?: string;
    location?: string | null;
    languages?: string[];
    niches?: string[];
    isVerified?: boolean;
    collabTypes?: string[];
    priceLabel?: string | null;
    negotiable?: boolean | null;
    creatingSince?: number | null;
    socials?: CreatorSocial[];
    totalAudience?: AudienceBreakdown;
    showcase?: { key: string; url: string | null; thumbUrl: string | null; title: string; viewsLabel: string | null; isVideo: boolean }[];
    reviews?: { items: BrandRating[] } | null;
  };
  isOwner: boolean;
  ctaLabel: string;
  ctaAction: CtaAction;
  ctaProjectId: string | null;
  /** They already said yes to this brand. Absent on an older server. */
  canMessage?: boolean;
  userId: string;
  levelUp?: PublicLevelUp | null;
  collaborationStats?: { projectsCompleted?: number } | null;
}

const list = (items?: string[]) => (items ?? []).filter(Boolean).join(', ');

export default function CreatorDetail() {
  const t = useTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { username, name: knownName } = useLocalSearchParams<{ username: string; name?: string }>();
  const myRole = useSession((s) => s.profile?.role);
  const [sendingPeer, setSendingPeer] = useState(false);
  const [opening, setOpening] = useState(false);
  const reportSheet = useRef<SheetRef>(null);

  const { data: res, error, loading, refreshing, refresh } = useFetch(
    () => endpoints.getCreatorProfile<CreatorProfileResponse>(username),
    { cacheKey: `creator:${username}` },
  );
  const c = res?.data;
  const name = c?.name || knownName || `@${username}`;
  const shownName = nameFor(name, !!res?.isOwner)!;
  const art = campaignArt(c?.niches, username);
  const canReport = !!res && !res.isOwner && !!res.userId;
  const openPublic = () => router.push({ pathname: '/creator/public/[username]', params: { username, name } });

  async function message() {
    if (!res) return;
    setOpening(true);
    const r = await endpoints.createConversation<{ conversation: { id: string } }>({ other_user_id: res.userId });
    setOpening(false);
    if (r.ok && r.data?.conversation?.id) router.push({ pathname: '/conversations/[id]', params: { id: r.data.conversation.id, name, role: 'influencer', username } });
    else Alert.alert('Could not open the chat', r.error ?? 'Please try again.');
  }

  function askPeer() {
    Alert.alert(`Collaborate with ${name}?`, 'They get a request they can accept to open a conversation with you.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Send request',
        onPress: async () => {
          if (!res) return;
          setSendingPeer(true);
          const r = await endpoints.createPeerCollab({ to_user_id: res.userId });
          setSendingPeer(false);
          Alert.alert(
            r.ok ? 'Request sent' : r.status === 402 ? 'Monthly limit reached' : 'Could not send',
            r.ok ? `${name} will see your request.` : r.error ?? 'Please try again.',
            // Ask only after the alert is dismissed, never on top of it.
            [{ text: 'OK', onPress: () => { if (r.ok) void maybeAskForPush('request_sent'); } }],
          );
        },
      },
    ]);
  }

  const publicButton = (
    <Button
      label="See public profile"
      variant="secondary"
      icon={<ExternalLink size={16} color={t.color.brand} />}
      onPress={openPublic}
      style={{ alignSelf: 'stretch', marginTop: 12 }}
    />
  );

  const total = c?.totalAudience?.total ?? 0;
  const done = res?.collaborationStats?.projectsCompleted ?? 0;
  const tiles = [
    total > 0 ? { label: 'Followers', value: formatCount(total) } : null,
    c?.priceLabel ? { label: 'Starts at', value: c.priceLabel } : null,
    done > 0 ? { label: done === 1 ? 'Deal done' : 'Deals done', value: String(done) } : null,
  ].filter((f) => f !== null);
  const facts = [
    { label: 'Topics', value: list(c?.niches) },
    { label: 'Makes', value: list(c?.collabTypes) },
    { label: 'Speaks', value: list(c?.languages) },
    { label: 'Price', value: c?.negotiable == null ? '' : c.negotiable ? 'Open to negotiation' : 'Fixed' },
    { label: 'Creating since', value: c?.creatingSince ? String(c.creatingSince) : '' },
  ].filter((f) => f.value);
  const work = (c?.showcase ?? []).filter((w) => w.thumbUrl).slice(0, 6);
  const socials = c?.socials ?? [];
  const ratings = c?.reviews?.items.slice(0, 2) ?? [];
  // Measured: three percentages and two gaps do not fit a 320pt phone.
  const tile = Math.floor((width - t.spacing.screen * 2 - 16) / 3);

  const canAct = !!res && !res.isOwner;
  const forBrand = canAct && res.ctaAction !== 'view_only' && res.ctaAction !== 'edit';
  const footer = forBrand ? (
    <StickyFooter>
      {res.canMessage ? <Button label="Message" loading={opening} onPress={() => void message()} /> : null}
      {res.canMessage && res.ctaAction !== 'view_project' ? null : (
        <Button
          variant={res.canMessage ? 'secondary' : undefined}
          label={res.ctaLabel}
          disabled={res.ctaAction === 'request_sent'}
          onPress={() => {
            if (res.ctaAction === 'work_with_me') router.push({ pathname: '/requests/new', params: { to: res.userId, name } });
            else if (res.ctaAction === 'view_project' && res.ctaProjectId) router.push({ pathname: '/projects/[id]', params: { id: res.ctaProjectId } });
          }}
        />
      )}
    </StickyFooter>
  ) : canAct && myRole === 'influencer' ? (
    <StickyFooter>
      <Button label={sendingPeer ? 'Sending…' : 'Request to collaborate'} loading={sendingPeer} icon={<Handshake size={16} color={t.color.white} />} onPress={askPeer} />
    </StickyFooter>
  ) : null;

  return (
    <View style={{ flex: 1 }}>
      <DetailScreen
        title={shownName}
        hero={<ProfilePicture uri={c?.avatarUrl} art={art} name={name} />}
        refreshing={refreshing}
        onRefresh={refresh}
        footer={footer}
        actions={canReport ? (
          <RoundButton label={`Report or block ${name}`} onPress={() => reportSheet.current?.expand()}>
            <Flag size={19} color={t.color.contentSoft} />
          </RoundButton>
        ) : undefined}
      >
        {c ? (
          <>
            <ProfileTitle
              name={shownName}
              verified={c.isVerified}
              line={[list(c.niches?.slice(0, 2)), c.location].filter(Boolean).join(' · ')}
              about={c.tagline}
            >
              {publicButton}
            </ProfileTitle>

            {tiles.length ? <FactTiles tiles={tiles} /> : null}
            <CreatorProof levelUp={res.levelUp} />

            {work.length ? (
              <ProfileSection title="Recent work">
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {work.map((w) => (
                    <Pressable
                      key={w.key}
                      disabled={!w.url}
                      onPress={() => w.url && void Linking.openURL(w.url).catch(() => {})}
                      accessibilityRole={w.url ? 'link' : 'image'}
                      accessibilityLabel={w.title || 'A post'}
                      style={({ pressed }) => ({ width: tile, height: Math.round(tile * 1.3), borderRadius: 20, overflow: 'hidden', backgroundColor: t.color.surfaceMuted, opacity: pressed ? 0.8 : 1 })}
                    >
                      <Image source={{ uri: w.thumbUrl! }} contentFit="cover" transition={150} style={{ width: '100%', height: '100%' }} />
                      {w.isVideo || w.viewsLabel ? (
                        <View style={{ position: 'absolute', left: 7, bottom: 7, height: 24, borderRadius: 12, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(255,255,255,0.94)' }}>
                          {w.isVideo ? <Play size={10} color={t.color.content} fill={t.color.content} /> : null}
                          {w.viewsLabel ? <Txt variant="caption" style={{ fontWeight: '700' }}>{w.viewsLabel}</Txt> : null}
                        </View>
                      ) : null}
                    </Pressable>
                  ))}
                </View>
              </ProfileSection>
            ) : null}

            {socials.length ? (
              <ProfileSection title="Where they post">
                <View style={[{ borderRadius: 24, backgroundColor: t.color.surfaceCard }, t.shadows.card]}>
                  {socials.map((s, i) => (
                    <View key={s.platform} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 62, paddingHorizontal: t.spacing.lg, borderTopWidth: i ? 1 : 0, borderTopColor: t.color.hairline }}>
                      <PlatformMark platform={s.platform} size={28} />
                      <Txt variant="callout" numberOfLines={1} style={{ flex: 1, fontWeight: '600' }}>@{s.handle.replace(/^@/, '')}</Txt>
                      {s.followers ? <Txt variant="callout" tone="soft" style={{ fontVariant: ['tabular-nums'] }}>{formatCount(s.followers)}</Txt> : null}
                    </View>
                  ))}
                </View>
              </ProfileSection>
            ) : null}

            {facts.length ? <ProfileSection title="Good to know"><FactList rows={facts} /></ProfileSection> : null}

            {ratings.length ? (
              <ProfileSection title="What brands say">
                {ratings.map((r) => <RatingCard key={r.id} rating={r} lines={4} />)}
              </ProfileSection>
            ) : null}
          </>
        ) : loading ? (
          <SkeletonCard />
        ) : error === 'Creator not found' ? (
          // The server keeps the details back for some accounts. Their public page still opens.
          <ProfileTitle name={name} line={`@${username}`} about="Their full details are on the public profile.">{publicButton}</ProfileTitle>
        ) : (
          <>
            <ErrorState message={error ?? 'Please try again.'} onRetry={refresh} />
            {publicButton}
          </>
        )}
      </DetailScreen>

      {canReport && res ? (
        <ReportSheet sheetRef={reportSheet} reportedId={res.userId} reportedName={name} context={{ kind: 'profile' }} />
      ) : null}
    </View>
  );
}
