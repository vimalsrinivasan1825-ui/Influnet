/** Every plan, draft, file and link sent on a project, then its receipts and invoices. */
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { endpoints } from '@/lib/api';
import { useFetch } from '@/lib/use-fetch';
import { formatDate } from '@/lib/format';
import { ART } from '@/lib/topic-art';
import type { ProjectEntry } from '@/lib/project-view';
import { EntryContent } from '@/components/project-job';
import { ProjectDocuments } from '@/components/project-documents';
import { EmptyState, ErrorState, ScreenScroll, SectionLabel, SkeletonCard, Txt } from '@/components/ui';

export default function ProjectFilesScreen() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useSession((s) => s.profile?.id);
  const { data, error, loading, refresh, refreshing } = useFetch(
    () => endpoints.listStageEntries<{ entries: ProjectEntry[] }>(id), { cacheKey: `project-entries:${id}` },
  );
  const files = (data?.entries ?? []).filter((e) => e.file_url || e.link_url).reverse();

  return (
    <ScreenScroll refreshing={refreshing} onRefresh={refresh} contentContainerStyle={{ gap: t.spacing.xl, paddingTop: t.spacing.sm }}>
      <ProjectDocuments projectId={id} />
      <SectionLabel>Files and links</SectionLabel>
      {loading ? <SkeletonCard /> : error ? <ErrorState message={error} onRetry={refresh} /> : files.length === 0 ? (
        <EmptyState art={ART.briefcase} title="No files yet" body="Plans, drafts and links you send each other are kept here." />
      ) : files.map((e) => (
        <View key={e.id} style={{ gap: 8 }}>
          <Txt variant="footnote" tone="muted">{e.author?.id === me ? 'You' : e.author?.name ?? 'Your partner'}, {formatDate(e.created_at)}</Txt>
          <EntryContent entry={e} />
        </View>
      ))}
    </ScreenScroll>
  );
}
