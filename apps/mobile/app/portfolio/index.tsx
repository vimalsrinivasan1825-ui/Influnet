/** All of the creator's work. Opened from "See all" on Profile. */
import { useRouter } from 'expo-router';
import { FolderOpen, Plus } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { usePortfolio } from '@/lib/use-portfolio';
import { WorkGrid } from '@/components/profile-hero';
import { Button, EmptyState, ErrorState, ScreenScroll, SkeletonCard, Txt } from '@/components/ui';

export default function PortfolioScreen() {
  const t = useTheme();
  const router = useRouter();
  const { items, loading, error, refreshing, refresh, remove, setVisible } = usePortfolio();
  return (
    <ScreenScroll refreshing={refreshing} onRefresh={refresh}>
      <Button label="Add past work" variant="secondary" size="md" icon={<Plus size={16} color={t.color.content} />} onPress={() => router.push('/portfolio/add')} />
      {loading ? (
        <SkeletonCard />
      ) : items.length > 0 ? (
        <>
          <Txt variant="footnote" tone="muted">Hold a post to hide or delete it.</Txt>
          <WorkGrid items={items} onDelete={remove} onToggleVisible={setVisible} />
        </>
      ) : error ? (
        <ErrorState message={error} onRetry={refresh} />
      ) : (
        <EmptyState icon={<FolderOpen size={24} color={t.color.brand} />} title="No work yet" body="Paste a link to a post or video you made for a brand." />
      )}
    </ScreenScroll>
  );
}
