import { describe, expect, it } from 'vitest';
import { buildSocialAnalytics, type SnapshotRow } from '@/lib/social-analytics';

const img = (p: string) => `https://cdn/${p}`;
const snap = (over: Partial<SnapshotRow>): SnapshotRow => ({
  platform: 'instagram', handle: 'asha', posts_count: 120, avg_views: null, engagement_rate: '3.10',
  recent_posts: [], fetched_at: '2026-12-20T10:00:00Z', ...over,
});
const ig = { platform: 'instagram' as const, handle: '@Asha', followers: 1200, source: 'platform' as const, updated_at: null, verified: true };

describe('social analytics', () => {
  it('puts the newest post first and keeps an unknown view count unknown', () => {
    const [a] = buildSocialAnalytics([ig], [snap({
      recent_posts: [
        { url: 'https://i/1', caption: 'old', likes: 10, views: null, taken_at: '2026-12-01T00:00:00Z', thumb_path: 'ig/1.jpg' },
        { url: 'https://i/2', caption: 'new', likes: 30, taken_at: '2026-12-10T00:00:00Z' },
        { url: 'javascript:alert(1)', caption: 'bad' },
      ],
    })], [], img);
    expect(a.posts.map((p) => p.title)).toEqual(['new', 'old']);
    expect(a.posts[1]).toMatchObject({ views: null, thumb: 'https://cdn/ig/1.jpg' });
    expect(a).toMatchObject({ avg_likes: 20, avg_views: null, engagement_rate: 3.1, posts_count: 120 });
  });

  it('shows growth only once there are two days to compare', () => {
    const day = (d: string, n: number) => ({ platform: 'instagram', handle: 'asha', day: d, follower_count: n });
    expect(buildSocialAnalytics([ig], [snap({})], [day('2026-12-20', 1200)], img)[0].growth).toBeNull();
    expect(buildSocialAnalytics([ig], [snap({})], [day('2026-12-20', 1200), day('2026-12-01', 1100)], img)[0].growth)
      .toEqual({ change: 100, since: '2026-12-01' });
  });

  it('never shows the numbers of an account that was swapped out', () => {
    const [a] = buildSocialAnalytics([{ ...ig, handle: 'newname', followers: null }], [snap({})],
      [{ platform: 'instagram', handle: 'asha', day: '2026-12-20', follower_count: 9 }], img);
    expect(a).toMatchObject({ posts_count: null, posts: [], history: [], growth: null });
  });
});
