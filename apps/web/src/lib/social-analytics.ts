/**
 * Every social account of one creator on one page: audience, growth and recent
 * posts. Built from what we already captured (social_snapshots, and its daily
 * history from migration 226), so opening the page costs no paid lookup.
 *
 * A figure we do not have is null, never 0: Instagram and Facebook often keep
 * view counts to themselves, and "0 views" would be untrue.
 */
import { socialHandleKey, socialNetwork, socialProfileUrl, type CreatorSocial, type SocialAnalyticsAccount } from '@influnet/core';

export interface SnapshotRow {
  platform: string;
  handle: string | null;
  posts_count: number | null;
  avg_views: number | null;
  engagement_rate: number | string | null;
  recent_posts: unknown;
  fetched_at: string | null;
}
export interface HistoryRow {
  platform: string;
  handle: string;
  day: string;
  follower_count: number;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);

function postsOf(raw: unknown, imageUrl: (path: string) => string): SocialAnalyticsAccount['posts'] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((p) => p && /^https?:\/\//.test(p.url))
    .map((p) => ({
      url: p.url as string,
      title: (str(p.title) ?? str(p.caption))?.slice(0, 200) ?? null,
      thumb: str(p.thumb_path) ? imageUrl(p.thumb_path) : str(p.thumb_url),
      views: num(p.views),
      likes: num(p.likes),
      comments: num(p.comments),
      posted_at: str(p.taken_at),
    }))
    .sort((a, b) => (Date.parse(b.posted_at ?? '') || 0) - (Date.parse(a.posted_at ?? '') || 0));
}

const mean = (list: (number | null)[]) => {
  const known = list.filter((n): n is number => n != null);
  return known.length ? Math.round(known.reduce((a, b) => a + b, 0) / known.length) : null;
};

export function buildSocialAnalytics(
  socials: CreatorSocial[],
  snapshots: SnapshotRow[],
  history: HistoryRow[],
  imageUrl: (path: string) => string,
): SocialAnalyticsAccount[] {
  return socials.flatMap((s) => {
    const net = socialNetwork(s.platform);
    if (!net) return [];
    const key = socialHandleKey(net.key, s.handle);
    // Numbers of an account they have since swapped out must not appear here.
    const same = (platform: string, handle: string | null) => platform === net.key && socialHandleKey(net.key, handle) === key;
    const snap = snapshots.find((r) => same(r.platform, r.handle));
    const days = history
      .filter((h) => same(h.platform, h.handle))
      .map((h) => ({ day: h.day, followers: Number(h.follower_count) }))
      .sort((a, b) => a.day.localeCompare(b.day));
    const posts = postsOf(snap?.recent_posts, imageUrl);
    const first = days[0];
    const last = days[days.length - 1];
    return [{
      platform: net.key,
      label: net.label,
      unit: net.unit,
      handle: s.handle,
      url: socialProfileUrl(net.key, s.handle),
      verified: s.verified !== false,
      followers: s.followers,
      source: s.source,
      posts_count: snap?.posts_count ?? null,
      avg_views: snap?.avg_views != null ? Number(snap.avg_views) : null,
      avg_likes: mean(posts.map((p) => p.likes)),
      engagement_rate: snap?.engagement_rate != null ? Number(snap.engagement_rate) : null,
      growth: first && last && first.day !== last.day ? { change: last.followers - first.followers, since: first.day } : null,
      history: days,
      fetched_at: snap?.fetched_at ?? s.updated_at,
      posts,
    }];
  });
}
