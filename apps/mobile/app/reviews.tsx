/**
 * Every rating brands gave this creator. Home's payload carries only the newest
 * six, so this asks the public ratings function (migration 080) for the rest.
 */
import { Star } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { useFetch } from '@/lib/use-fetch';
import { RatingCard, RatingSummary, type BrandRating } from '@/components/brand-ratings';
import { EmptyState, ErrorState, ScreenScroll, SkeletonCard } from '@/components/ui';

interface AllRatings { count: number; average: number | null; items: BrandRating[] }
interface RawRatings {
  count?: number;
  average?: number | string | null;
  items?: { id: string; rating: number; comment: string | null; reviewer_name: string | null; created_at: string | null }[];
}

export default function ReviewsScreen() {
  const t = useTheme();
  const userId = useSession((s) => s.session?.user.id);
  const { data, error, loading, refreshing, refresh } = useFetch<AllRatings>(
    async () => {
      const res = await supabase.rpc('get_public_reviews', { p_user_id: userId, p_limit: 200 });
      if (res.error) return { ok: false, status: 500, data: null, error: 'Could not load your ratings.' };
      const raw = (res.data ?? {}) as RawRatings;
      return {
        ok: true,
        status: 200,
        error: null,
        data: {
          count: Number(raw.count ?? 0),
          average: raw.average != null ? Number(raw.average) : null,
          items: (raw.items ?? []).map((r) => ({
            id: String(r.id),
            rating: Number(r.rating) || 0,
            comment: r.comment,
            reviewerName: r.reviewer_name?.trim() || 'A brand',
            createdAt: r.created_at,
          })),
        },
      };
    },
    { cacheKey: 'reviews-all' },
  );
  const items = data?.items ?? [];
  const spread = data && items.length === data.count ? [5, 4, 3, 2, 1].map((n) => items.filter((r) => Math.round(r.rating) === n).length) : undefined;

  return (
    <ScreenScroll refreshing={refreshing} onRefresh={refresh}>
      {loading && !data ? (
        <SkeletonCard />
      ) : items.length > 0 ? (
        <>
          <RatingSummary average={data?.average ?? null} count={data?.count ?? 0} spread={spread} />
          {items.map((r) => <RatingCard key={r.id} rating={r} />)}
        </>
      ) : error ? (
        <ErrorState message={error} onRetry={refresh} />
      ) : (
        <EmptyState icon={<Star size={24} color={t.color.brand} />} title="No ratings yet" body="Brands rate you when a project is finished." />
      )}
    </ScreenScroll>
  );
}
