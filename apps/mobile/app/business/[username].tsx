/**
 * A business's profile, rendered natively — the business twin of
 * app/creator/[username].tsx.
 *
 * Business profiles are PRIVATE, unlike a creator's public one: only the
 * business itself, a creator with an established relationship (a collab
 * request or a campaign project), and a creator who can see one of its live
 * campaigns (migration 231) can see it. /api/businesses/[username]
 * enforces that in the database via get_business_eligibility — anyone else
 * gets a 404 here, exactly like the web page at /<username> does.
 *
 * This exists so "Preview public profile" on a business account's own Profile
 * tab, and a creator viewing a brand it has a live relationship with, stay
 * inside the app instead of handing off to expo-web-browser — the same fix
 * applied to the creator side (see the header note on profile.tsx's
 * "Preview public profile" row for why leaving the app reads as broken).
 */
import { useRef, useState } from 'react';
import { Alert, Linking, Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Briefcase,
  CalendarDays,
  ChevronRight,
  Globe,
  Handshake,
  Lock,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  Users,
} from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { endpoints } from '@/lib/api';
import { useFetch } from '@/lib/use-fetch';
import { useEntitlements } from '@/lib/use-entitlements';
import { ReportLink, ReportSheet } from '@/components/report-sheet';
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  ScreenScroll,
  SectionLabel,
  SkeletonCard,
  StickyFooter,
  Txt,
} from '@/components/ui';
import type { SheetRef } from '@/components/ui/sheet';

interface BusinessProfileView {
  userId: string;
  name: string;
  companyName: string | null;
  ownerName?: string | null;
  location: string | null;
  industry: string | null;
  businessType: string | null;
  teamSize: string | null;
  website: string | null;
  mission: string | null;
  brandStory: string | null;
  products: string | null;
  services: string | null;
  avatarUrl: string | null;
  isVerified: boolean;
  approvalStatus: string | null;
  memberSince: string | null;
  completedCollaborations: number;
  totalPartners: number;
}

interface BusinessProfileResponse {
  data: BusinessProfileView;
  isOwner: boolean;
  /** An accepted request or pitch, or a project. Without it: no messages. */
  inContact?: boolean;
  /** Why, as a sentence: "You worked together on …". */
  connectedBecause?: string | null;
  contactOpened?: boolean;
  campaigns?: { id: string; title: string; expiresAt: string | null; myStatus: 'applied' | 'shortlisted' | 'accepted' | 'declined' | null }[];
}

const MY_STATUS = { applied: 'Applied', shortlisted: 'Shortlisted', accepted: 'Accepted', declined: 'Not picked' } as const;

function monthYear(iso: string | null): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return new Date(t).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}

export default function BusinessDetail() {
  const t = useTheme();
  const router = useRouter();
  const { username, campaign: fromCampaign } = useLocalSearchParams<{ username: string; campaign?: string }>();
  const myUserId = useSession((s) => s.session?.user.id);
  const [messaging, setMessaging] = useState(false);
  const reportSheet = useRef<SheetRef>(null);
  const [revealing, setRevealing] = useState(false);
  const [contact, setContact] = useState<{
    name: string | null;
    phone: string | null;
    email: string | null;
    website: string | null;
  } | null>(null);
  const [usedNow, setUsedNow] = useState<number | null>(null);
  const { entitlements, isPro, refresh: refreshEnt } = useEntitlements();

  async function revealContact() {
    setRevealing(true);
    const res = await endpoints.revealBusinessContact<{
      contact: { name: string | null; phone: string | null; email: string | null; website: string | null };
      used?: number | null;
    }>(username);
    setRevealing(false);
    if (!res.ok || !res.data) {
      Alert.alert(
        res.status === 402 ? 'Reveal limit reached' : 'Could not load contact details',
        res.error ?? 'Please try again.',
      );
      return;
    }
    setContact(res.data.contact);
    setUsedNow(res.data.used ?? null);
    refreshEnt();
  }

  const { data: res, error, loading, refreshing, refresh } = useFetch(
    () => endpoints.getBusinessProfile<BusinessProfileResponse>(username),
    { cacheKey: `business:${username}` },
  );

  const biz = res?.data;
  const isOwner = res?.isOwner ?? biz?.userId === myUserId;
  // Unknown counts as not connected: never offer a stranger the message button.
  const inContact = isOwner || res?.inContact === true;
  const campaigns = res?.campaigns ?? [];
  const cameFrom = campaigns.find((c) => c.id === fromCampaign);
  // The campaign the main button is about: the one they came from, and no other.
  // Once connected, the chat leads unless that campaign still needs an answer.
  const forCampaign = inContact
    ? cameFrom && cameFrom.myStatus !== 'accepted' && cameFrom.myStatus !== 'declined' ? cameFrom : undefined
    : cameFrom ?? campaigns.find((c) => !c.myStatus) ?? campaigns[0];
  const cap = entitlements?.subscriptionsEnabled && !isPro ? entitlements.limits.contactReveals : null;
  const countLine =
    typeof cap === 'number' ? `${usedNow ?? entitlements?.usage.contactReveals ?? 0} of ${cap} free contacts used.` : null;

  /**
   * "Message this brand" opens a conversation directly rather than routing
   * through /requests/new. Shown only when `inContact` says one side has
   * accepted the other (the server refuses it otherwise), so this is
   * "continue the conversation," the same action web's sidebar button takes
   * it to (`/dashboard/messages?new=...`), not "ask to work together."
   */
  async function messageBrand() {
    if (!biz) return;
    setMessaging(true);
    const res = await endpoints.createConversation<{ conversation: { id: string } }>({
      other_user_id: biz.userId,
    });
    setMessaging(false);
    if (res.ok && res.data?.conversation?.id) {
      router.push({
        pathname: '/conversations/[id]',
        params: { id: res.data.conversation.id, name: biz.name },
      });
    } else {
      Alert.alert('Could not open the chat', res.error ?? 'Please try again.');
    }
  }

  const stats = biz
    ? ([
        { icon: Handshake, label: 'Completed collabs', value: String(biz.completedCollaborations) },
        { icon: Users, label: 'Creators partnered', value: String(biz.totalPartners) },
        monthYear(biz.memberSince)
          ? { icon: CalendarDays, label: 'On Influnet since', value: monthYear(biz.memberSince)! }
          : null,
        {
          icon: ShieldCheck,
          label: 'Verification',
          value: biz.isVerified
            ? 'Verified'
            : biz.approvalStatus === 'approved'
              ? 'Approved'
              : 'Unverified',
        },
      ].filter(Boolean) as { icon: typeof Handshake; label: string; value: string }[])
    : [];

  return (
    <View style={{ flex: 1, backgroundColor: t.color.surface }}>
      <ScreenScroll refreshing={refreshing} onRefresh={refresh}>
        {loading ? (
          <SkeletonCard />
        ) : error ? (
          error === 'Profile not found' ? (
            <EmptyState title="This page isn't open to you" body="The brand may have closed its campaign." actionLabel="See other campaigns" onAction={() => router.push('/campaigns')} />
          ) : (
            <ErrorState message={error} onRetry={refresh} />
          )
        ) : !biz || !res ? (
          <ErrorState message="You don't have access to this profile." />
        ) : (
          <>
            {/* Same private-view notice the web page shows a non-owner — this
                is visible ONLY because of a live relationship, and that is
                worth saying so it doesn't read as a public page. */}
            {!isOwner ? (
              <Card
                style={{
                  flexDirection: 'row',
                  alignItems: 'flex-start',
                  gap: t.spacing.sm,
                  backgroundColor: t.color.brandSoft,
                  borderColor: t.color.brand + '33',
                }}
              >
                <Lock size={16} color={t.color.brand} style={{ marginTop: 2 }} />
                <Txt variant="footnote" tone="soft" style={{ flex: 1 }}>
                  {inContact
                    ? `${res.connectedBecause ?? 'You and this brand are connected.'} You can message each other.`
                    : 'You can message this brand once it accepts your pitch, or you accept its request.'}
                </Txt>
              </Card>
            ) : null}

            <Card raised style={{ gap: t.spacing.md, alignItems: 'center' }}>
              <Avatar uri={biz.avatarUrl} name={biz.name} size={76} />
              <View style={{ alignItems: 'center', gap: 3 }}>
                <Txt variant="title1" center>
                  {biz.name}
                </Txt>
                {biz.ownerName && biz.ownerName !== biz.name ? <Txt variant="callout">Run by {biz.ownerName}</Txt> : null}
                {biz.industry || biz.location ? (
                  <Txt variant="callout" tone="muted">
                    {[biz.industry, biz.location].filter(Boolean).join(' · ')}
                  </Txt>
                ) : null}
              </View>

              {biz.isVerified ? <Badge label="Verified brand" tone="ok" /> : null}

              <Txt variant="body" tone="soft" center>
                {biz.mission || 'This brand partners with creators on Influnet.'}
              </Txt>

              {isOwner ? (
                <Badge label="This is what creators you work with see" tone="brand" />
              ) : null}
            </Card>

            {stats.length > 0 ? (
              <Card style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.md }}>
                {stats.map((s) => (
                  <View key={s.label} style={{ minWidth: '42%', flex: 1, gap: 4 }}>
                    <s.icon size={16} color={t.color.brand} />
                    <Txt variant="title3" style={{ fontVariant: ['tabular-nums'] }}>
                      {s.value}
                    </Txt>
                    <Txt variant="caption" tone="muted">
                      {s.label}
                    </Txt>
                  </View>
                ))}
              </Card>
            ) : null}

            {!isOwner && campaigns.length > 0 ? (
              <>
                <SectionLabel>Open campaigns</SectionLabel>
                <Card style={{ paddingVertical: t.spacing.xs }}>
                  {campaigns.map((c, i) => (
                    <Pressable
                      key={c.id}
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${c.title}`}
                      onPress={() => router.push({ pathname: '/campaigns/[id]', params: { id: c.id } })}
                      style={({ pressed }) => ({
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: t.spacing.sm,
                        minHeight: 56,
                        borderTopWidth: i ? 1 : 0,
                        borderColor: t.color.hairline,
                        opacity: pressed ? 0.7 : 1,
                      })}
                    >
                      <Txt variant="bodyStrong" numberOfLines={2} style={{ flex: 1 }}>{c.title}</Txt>
                      <Txt variant="footnote" tone="muted">{c.myStatus ? MY_STATUS[c.myStatus] : 'Open'}</Txt>
                      <ChevronRight size={18} color={t.color.contentMuted} />
                    </Pressable>
                  ))}
                </Card>
              </>
            ) : null}

            {biz.brandStory ? (
              <>
                <SectionLabel>About the brand</SectionLabel>
                <Card>
                  <Txt variant="body" tone="soft">
                    {biz.brandStory}
                  </Txt>
                  {inContact && biz.website ? (
                    <Txt variant="footnote" style={{ color: t.color.brand, marginTop: t.spacing.md, fontWeight: '600' }}>
                      <Globe size={13} color={t.color.brand} /> {biz.website.replace(/^https?:\/\//, '')}
                    </Txt>
                  ) : null}
                </Card>
              </>
            ) : null}

            {!isOwner ? (
              <>
                <SectionLabel>Contact</SectionLabel>
                <Card style={{ gap: t.spacing.sm }}>
                  {contact ? (
                    <>
                      {contact.name ? (
                        <Txt variant="body" style={{ fontWeight: '600' }}>{contact.name}</Txt>
                      ) : null}
                      {contact.phone ? (
                        <Txt
                          variant="footnote"
                          style={{ color: t.color.brand }}
                          onPress={() => Linking.openURL(`tel:${contact.phone}`)}
                        >
                          <Phone size={13} color={t.color.brand} /> {contact.phone}
                        </Txt>
                      ) : null}
                      {contact.email ? (
                        <Txt
                          variant="footnote"
                          style={{ color: t.color.brand }}
                          onPress={() => Linking.openURL(`mailto:${contact.email}`)}
                        >
                          <Mail size={13} color={t.color.brand} /> {contact.email}
                        </Txt>
                      ) : null}
                      {contact.website ? (
                        <Txt
                          variant="footnote"
                          style={{ color: t.color.brand }}
                          onPress={() => Linking.openURL(contact.website!)}
                        >
                          <Globe size={13} color={t.color.brand} /> {contact.website.replace(/^https?:\/\//, '')}
                        </Txt>
                      ) : null}
                      {!contact.name && !contact.phone && !contact.email && !contact.website ? (
                        <Txt variant="footnote" tone="muted">
                          This brand hasn&apos;t added contact details yet.
                        </Txt>
                      ) : null}
                      {countLine ? <Txt variant="caption" tone="muted">{countLine}</Txt> : null}
                    </>
                  ) : (
                    <>
                      <Txt variant="footnote" tone="muted">
                        See this brand&apos;s direct phone and email.
                        {res.contactOpened ? ' You already opened this one, so it is free to see again.' : countLine ? ` ${countLine}` : ''}
                      </Txt>
                      <Button
                        label="Show contact details"
                        size="md"
                        loading={revealing}
                        icon={<Lock size={15} color={t.color.white} />}
                        onPress={revealContact}
                      />
                    </>
                  )}
                </Card>
              </>
            ) : null}

            {biz.products || biz.services ? (
              <>
                <SectionLabel>What they offer</SectionLabel>
                <Card style={{ gap: t.spacing.md }}>
                  {biz.products ? (
                    <View style={{ gap: 2 }}>
                      <Txt variant="footnote" style={{ fontWeight: '600' }}>
                        Products
                      </Txt>
                      <Txt variant="body" tone="soft">
                        {biz.products}
                      </Txt>
                    </View>
                  ) : null}
                  {biz.services ? (
                    <View style={{ gap: 2 }}>
                      <Txt variant="footnote" style={{ fontWeight: '600' }}>
                        Services
                      </Txt>
                      <Txt variant="body" tone="soft">
                        {biz.services}
                      </Txt>
                    </View>
                  ) : null}
                </Card>
              </>
            ) : null}

            {biz.teamSize || biz.businessType ? (
              <Card style={{ flexDirection: 'row', gap: t.spacing.lg }}>
                {biz.businessType ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.xs }}>
                    <Briefcase size={15} color={t.color.contentSoft} />
                    <Txt variant="footnote" tone="soft">
                      {biz.businessType}
                    </Txt>
                  </View>
                ) : null}
                {biz.teamSize ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.xs }}>
                    <Users size={15} color={t.color.contentSoft} />
                    <Txt variant="footnote" tone="soft">
                      {biz.teamSize} team
                    </Txt>
                  </View>
                ) : null}
                {biz.location ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.xs }}>
                    <MapPin size={15} color={t.color.contentSoft} />
                    <Txt variant="footnote" tone="soft">
                      {biz.location}
                    </Txt>
                  </View>
                ) : null}
              </Card>
            ) : null}

            {/* Report or block this brand (App Store 1.2); not on your own profile. */}
            {biz && !isOwner ? (
              <ReportLink name={biz.name || 'this brand'} onPress={() => reportSheet.current?.expand()} />
            ) : null}
          </>
        )}
      </ScreenScroll>

      {biz && !isOwner ? (
        <ReportSheet
          sheetRef={reportSheet}
          reportedId={biz.userId}
          reportedName={biz.name || 'this brand'}
          context={{ kind: 'profile' }}
        />
      ) : null}

      {biz && res && (inContact || forCampaign) ? (
        <StickyFooter>
          {isOwner ? (
            <Button label="Edit profile" onPress={() => router.push('/edit-profile')} />
          ) : !inContact ? (
            // Not in contact yet: applying is how a creator gets to talk to them.
            <Button label="See campaigns" onPress={() => router.navigate('/campaigns')} />
          ) : (
            <>
              {forCampaign && !forCampaign.myStatus ? (
                <Button
                  label="Apply with your pitch"
                  variant="brand"
                  onPress={() => router.push({ pathname: '/campaigns/[id]', params: { id: forCampaign.id, apply: '1' } })}
                />
              ) : forCampaign ? (
                <Button
                  label="See your application"
                  variant={inContact ? 'primary' : 'secondary'}
                  onPress={() => router.push({ pathname: '/campaigns/[id]', params: { id: forCampaign.id } })}
                />
              ) : null}
              {inContact ? (
                <Button
                  label="Message this brand"
                  variant={forCampaign ? 'secondary' : 'primary'}
                  size={forCampaign ? 'md' : undefined}
                  loading={messaging}
                  onPress={() => void messageBrand()}
                />
              ) : null}
            </>
          )}
        </StickyFooter>
      ) : null}
    </View>
  );
}
