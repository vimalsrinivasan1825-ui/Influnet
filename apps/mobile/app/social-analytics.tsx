/**
 * Every social account on one screen: how many follow, whether it is growing,
 * and how the latest posts did. Saves opening five apps to find out.
 *
 * Only what the networks publish. A figure we do not have is left out, never
 * shown as 0. "Update" is a billed lookup for every network but YouTube, so the
 * server allows a few in a while; opening the screen asks for none.
 */
import { useState } from 'react';
import { Linking, Pressable, ScrollView, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { ExternalLink, Eye, Heart, MessageCircle } from 'lucide-react-native';
import { SOCIAL_NETWORKS, shortCount, socialNetwork, waiting, type SocialAnalyticsAccount } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { endpoints } from '@/lib/api';
import { SOCIAL_ART, SUBJECT } from '@/lib/home-art';
import { formatDate, timeAgo } from '@/lib/format';
import { invalidateFetchCache, useFetch } from '@/lib/use-fetch';
import { NetworkCard } from '@/components/social-accounts';
import { NetworkIcon } from '@/components/social-icons';
import { SocialStack } from '@/components/social-stack';
import { Button, Card, ErrorState, ScreenScroll, SkeletonCard, Sparkline, Txt } from '@/components/ui';

interface Payload {
  accounts: SocialAnalyticsAccount[];
  total_followers: number | null;
}

const ALL = 'all';
const open = (url: string) => void Linking.openURL(url).catch(() => {});

export default function SocialAnalyticsScreen() {
  const t = useTheme();
  const router = useRouter();
  const [picked, setPicked] = useState<string>(ALL);
  const { data, loading, error, refreshing, refresh } = useFetch<Payload>(() => endpoints.socialAnalytics<Payload>(), { cacheKey: 'social-analytics' });
  const accounts = data?.accounts ?? [];
  // The account they were looking at may have been removed meanwhile.
  const shown = accounts.some((a) => a.platform === picked) ? accounts.filter((a) => a.platform === picked) : accounts;

  if (!data) {
    return (
      <ScreenScroll refreshing={refreshing} onRefresh={refresh}>
        {loading || !error ? <><SkeletonCard /><SkeletonCard /></> : <ErrorState message={error} onRetry={refresh} />}
      </ScreenScroll>
    );
  }

  if (accounts.length === 0) {
    return (
      <ScreenScroll refreshing={refreshing} onRefresh={refresh}>
        <Card style={{ alignItems: 'center', gap: t.spacing.md, paddingVertical: 32 }}>
          <SocialStack networks={[]} size={150} />
          <Txt variant="title2" center>All your socials in one place</Txt>
          <Txt variant="body" tone="soft" center>Connect Instagram, YouTube and more to see followers and recent posts here.</Txt>
          <Button label="Connect an account" onPress={() => router.push('/social-accounts')} />
        </Card>
      </ScreenScroll>
    );
  }

  return (
    <ScreenScroll refreshing={refreshing} onRefresh={refresh} contentContainerStyle={{ gap: t.spacing.md }}>
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Txt variant="callout" tone="soft" style={{ fontWeight: '700' }}>Total followers</Txt>
          <Txt numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 42, lineHeight: 50, fontWeight: '800', letterSpacing: -1.4 }}>
            {data.total_followers != null ? shortCount(data.total_followers) : '--'}
          </Txt>
          <Txt variant="footnote" tone="muted">
            Across {accounts.length} {accounts.length === 1 ? 'account' : 'accounts'}
          </Txt>
        </View>
        <SocialStack networks={accounts.map((a) => a.platform)} />
      </Card>

      {accounts.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -t.spacing.screen }} contentContainerStyle={{ gap: 8, paddingHorizontal: t.spacing.screen }}>
          <Pick label="All" on={shown.length > 1} onPress={() => setPicked(ALL)} />
          {accounts.map((a) => (
            <Pick key={a.platform} network={a.platform} label={a.label} on={shown.length === 1 && shown[0].platform === a.platform} onPress={() => setPicked(a.platform)} />
          ))}
        </ScrollView>
      ) : null}

      {shown.map((a) => <Account key={a.platform} account={a} onUpdated={refresh} />)}

      {picked === ALL || shown.length > 1 ? (
        <>
          <Txt variant="title2" accessibilityRole="header" style={{ marginTop: t.spacing.md }}>Your other socials</Txt>
          {SOCIAL_NETWORKS.filter((n) => !accounts.some((a) => a.platform === n.key)).map((n) => (
            <NetworkCard key={n.key} network={n.key} account={null} onPress={() => router.push('/social-accounts')} />
          ))}
        </>
      ) : null}
      <Button label="Change your accounts" variant="secondary" onPress={() => router.push('/social-accounts')} />
    </ScreenScroll>
  );
}

function Pick({ label, network, on, onPress }: { label: string; network?: string; on: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 48, paddingHorizontal: 18, borderRadius: 24, borderWidth: 1, borderColor: on ? t.color.content : t.color.hairline, backgroundColor: on ? t.color.content : t.color.surfaceCard }}
    >
      {network ? <NetworkIcon network={network} size={24} /> : null}
      <Txt variant="callout" style={{ fontWeight: '700', color: on ? t.color.white : t.color.content }}>{label}</Txt>
    </Pressable>
  );
}

function Account({ account: a, onUpdated }: { account: SocialAnalyticsAccount; onUpdated: () => void }) {
  const t = useTheme();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function update() {
    setBusy(true);
    setProblem(null);
    const res = await endpoints.countSocial<{ counted?: boolean }>(a.platform);
    setBusy(false);
    if (!res.ok) return setProblem(res.error);
    if (!res.data?.counted) return setProblem(`We couldn't read ${a.label} just now. Please try again later.`);
    invalidateFetchCache('socials');
    onUpdated();
  }

  const wait = waiting(a.next_update_at);
  const made = a.platform === 'youtube' ? 'Videos' : 'Posts';
  const stats = [
    { label: made, value: a.posts_count != null ? shortCount(a.posts_count) : null },
    { label: 'Avg views', value: a.avg_views != null ? shortCount(a.avg_views) : null },
    { label: 'Avg likes', value: a.avg_likes != null ? shortCount(a.avg_likes) : null },
    { label: 'Engagement', value: a.engagement_rate != null ? `${a.engagement_rate}%` : null },
  ].filter((s) => s.value !== null);
  const change = a.growth?.change ?? 0;
  // The line shows the rise and fall, not the size: from zero, 2,000 new
  // followers on 200,000 would look flat. No line when nothing moved.
  const counts = a.history.map((h) => h.followers);
  const low = Math.min(...counts);
  const spread = Math.max(...counts) - low;
  const line = counts.length > 2 && spread > 0 ? counts.map((n) => n - low + spread * 0.25) : null;

  return (
    <Card style={{ gap: 16 }}>
      <Pressable
        disabled={!a.url}
        onPress={() => a.url && open(a.url)}
        accessibilityRole="link"
        accessibilityLabel={`Open ${a.label}`}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
      >
        {SOCIAL_ART[a.platform] ? <Image source={SOCIAL_ART[a.platform].on} contentFit="contain" accessible={false} style={{ width: 64, height: 64 }} /> : <NetworkIcon network={a.platform} size={52} />}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt numberOfLines={1} style={{ fontSize: 21, lineHeight: 27, fontWeight: '700', letterSpacing: -0.3 }}>{a.label}</Txt>
          <Txt numberOfLines={1} tone="soft" style={{ fontSize: 16, lineHeight: 21 }}>{a.handle}</Txt>
        </View>
        {a.url ? <ExternalLink size={18} color={t.color.contentMuted} /> : null}
      </Pressable>

      <View>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
          <Txt style={{ fontSize: 34, lineHeight: 40, fontWeight: '800', letterSpacing: -1 }}>{a.followers != null ? shortCount(a.followers) : '--'}</Txt>
          <Txt variant="callout" tone="soft">{a.unit}</Txt>
        </View>
        <Txt variant="footnote" tone="muted">
          {a.source === 'self'
            ? 'Added by you'
            : a.growth
              ? change === 0
                ? `No change since ${formatDate(a.growth.since)}`
                : `${change > 0 ? 'Up' : 'Down'} ${shortCount(Math.abs(change))} since ${formatDate(a.growth.since)}`
              : a.followers != null
                ? 'Growth shows after a second day of numbers'
                : 'No numbers yet'}
        </Txt>
      </View>

      {line ? <Sparkline data={line} color={SUBJECT.profile} height={72} /> : null}

      {stats.length > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 12, borderTopWidth: 1, borderTopColor: t.color.hairline, paddingTop: 14 }}>
          {stats.map((s) => (
            <View key={s.label} style={{ width: stats.length === 4 ? '50%' : `${100 / stats.length}%` }}>
              <Txt variant="title2" style={{ fontVariant: ['tabular-nums'] }}>{s.value}</Txt>
              <Txt variant="footnote" tone="soft" numberOfLines={1}>{s.label}</Txt>
            </View>
          ))}
        </View>
      ) : null}

      {a.posts.length > 0 ? <Posts account={a} /> : null}

      {!a.verified && socialNetwork(a.platform)?.soon ? null : !a.verified ? (
        <Button label={`Verify ${a.label} to update`} size="md" onPress={() => router.push('/social-accounts')} />
      ) : (
        <View style={{ gap: 6 }}>
          <Button label={busy ? `Reading ${a.label}…` : wait ? `Update again ${wait}` : 'Update numbers'} size="md" variant="secondary" loading={busy} disabled={busy || !!wait} onPress={() => void update()} />
          {problem ? <Txt variant="caption" tone="danger" center>{problem}</Txt> : a.fetched_at ? <Txt variant="caption" tone="muted" center>Updated {timeAgo(a.fetched_at)}</Txt> : null}
        </View>
      )}
    </Card>
  );
}

function Posts({ account }: { account: SocialAnalyticsAccount }) {
  const t = useTheme();
  const video = account.platform === 'youtube';
  const width = video ? 208 : 132;
  return (
    <View style={{ gap: 10 }}>
      <Txt variant="bodyStrong">{video ? 'Recent videos' : 'Recent posts'}</Txt>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }} contentContainerStyle={{ gap: 10, paddingHorizontal: 16 }}>
        {account.posts.map((p) => (
          <Pressable key={p.url} onPress={() => open(p.url)} accessibilityRole="link" accessibilityLabel={p.title ?? 'Open post'} style={({ pressed }) => ({ width, gap: 6, opacity: pressed ? 0.7 : 1 })}>
            <View style={{ width, height: video ? 117 : 160, borderRadius: t.radii.md, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.surfaceMuted }}>
              {p.thumb ? <Image source={{ uri: p.thumb }} contentFit="cover" transition={150} style={{ width: '100%', height: '100%' }} /> : <NetworkIcon network={account.platform} size={30} />}
            </View>
            {p.title ? <Txt variant="footnote" numberOfLines={2} style={{ fontWeight: '600' }}>{p.title}</Txt> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 9 }}>
              <Figure icon={<Eye size={13} color={t.color.contentSoft} />} value={p.views} name="views" />
              <Figure icon={<Heart size={12} color={t.color.contentSoft} />} value={p.likes} name="likes" />
              <Figure icon={<MessageCircle size={12} color={t.color.contentSoft} />} value={p.comments} name="comments" />
            </View>
            {p.posted_at ? <Txt variant="caption" tone="muted">{timeAgo(p.posted_at)}</Txt> : null}
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

function Figure({ icon, value, name }: { icon: React.ReactNode; value: number | null; name: string }) {
  if (value == null) return null;
  return (
    <View accessible accessibilityLabel={`${value} ${name}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
      {icon}
      <Txt variant="caption" tone="soft" style={{ fontWeight: '700' }}>{shortCount(value)}</Txt>
    </View>
  );
}
