/** Finished and cancelled projects, and the way to the deleted ones. */
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { projectMoment } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { endpoints } from '@/lib/api';
import { useFetch } from '@/lib/use-fetch';
import { formatCurrency } from '@/lib/format';
import { ART } from '@/lib/topic-art';
import { partnerOf, type ProjectRow } from '@/lib/project-view';
import { LinkRow, ProjectListCard } from '@/components/project-now';
import { EmptyState, ErrorState, ScreenScroll, SkeletonCard } from '@/components/ui';

export default function FinishedProjectsScreen() {
  const t = useTheme();
  const router = useRouter();
  const me = useSession((s) => s.profile?.id);
  const { data, error, loading, refreshing, refresh } = useFetch(
    () => endpoints.listProjects<{ projects: ProjectRow[] }>(), { cacheKey: 'projects' },
  );
  const rows = (data?.projects ?? []).filter((p) => p.status === 'completed' || p.status === 'cancelled');
  return (
    <ScreenScroll refreshing={refreshing} onRefresh={refresh} contentContainerStyle={{ gap: t.spacing.md, paddingTop: t.spacing.sm }}>
      {loading ? <SkeletonCard /> : error && !data ? <ErrorState message={error} onRetry={refresh} /> : rows.length === 0 ? (
        <EmptyState art={ART.trophy} title="Nothing finished yet" body="Projects land here when both of you finish them." />
      ) : rows.map((p) => {
        const o = partnerOf(p, me);
        return (
          <ProjectListCard
            key={p.id}
            project={p}
            moment={projectMoment(p, me, o.short)}
            meta={[o.name, p.budget ? formatCurrency(Number(p.budget)) : null].filter(Boolean).join(' · ')}
            onPress={() => router.push({ pathname: '/projects/[id]', params: { id: p.id } })}
          />
        );
      })}
      <View style={{ marginTop: t.spacing.md }}>
        <LinkRow title="Deleted projects" note="Bring one back any time" onPress={() => router.push('/projects/deleted')} />
      </View>
    </ScreenScroll>
  );
}
