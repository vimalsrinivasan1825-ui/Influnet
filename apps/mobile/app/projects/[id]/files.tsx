/** Everything a project has kept: the agreement, the bills, and one card for each step with what was sent, agreed and paid in it. */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { paidSoFar, projectPath, readAgreements, type OutsidePaymentClaim } from '@influnet/core';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { endpoints } from '@/lib/api';
import { useFetch } from '@/lib/use-fetch';
import { partnerOf, type ProjectEntry, type ProjectRow } from '@/lib/project-view';
import { usePendingAct } from '@/lib/pending-act';
import { AgreementRow } from '@/components/agreement-row';
import { ProjectDocuments } from '@/components/project-documents';
import { StageCard } from '@/components/stage-record';
import { ErrorState, ScreenScroll, SkeletonCard, Txt } from '@/components/ui';

export default function ProjectFilesScreen() {
  const t = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useSession((s) => s.profile?.id);
  const deal = useFetch(() => endpoints.getProject<{ project: ProjectRow }>(id), { cacheKey: `project:${id}` });
  const feed = useFetch(() => endpoints.listStageEntries<{ entries: ProjectEntry[] }>(id), { cacheKey: `project-entries:${id}` });
  const money = useFetch(() => endpoints.listProjectPayments<{ claims?: OutsidePaymentClaim[] }>(id), { cacheKey: `project-payments:${id}` });
  const refresh = () => { deal.refresh(); feed.refresh(); money.refresh(); };
  const coming = usePendingAct((s) => (s.now && String(s.now.projectId) === String(id) ? s.now.view : null));

  const project = coming ?? deal.data?.project;
  const error = deal.error ?? feed.error;
  if (!project || !feed.data) {
    return <ScreenScroll>{error ? <ErrorState message={error} onRetry={refresh} /> : <><SkeletonCard /><SkeletonCard /></>}</ScreenScroll>;
  }
  const entries = feed.data.entries ?? [];
  const partner = partnerOf(project, me);
  const agreement = readAgreements(entries)[0];
  const openAgreement = () => router.push({ pathname: '/projects/[id]/agreement', params: { id } });

  return (
    <ScreenScroll refreshing={feed.refreshing} onRefresh={refresh} contentContainerStyle={{ gap: t.spacing.xl, paddingTop: t.spacing.sm }}>
      {agreement || project.status === 'active' ? <AgreementRow agreement={agreement} me={me} partner={partner.short} onPress={openAgreement} /> : null}
      <ProjectDocuments projectId={id} paid={paidSoFar(project)} barter={!!project.is_barter} />
      <Txt variant="title3" style={{ fontWeight: '600', marginBottom: -8 }}>Step by step</Txt>
      {projectPath(project).lines.map((line) => (
        <StageCard
          key={line.label}
          project={project}
          line={line}
          entries={entries}
          claims={money.data?.claims ?? []}
          me={me}
          partner={partner.short}
          onOpen={() => router.push({
            pathname: '/projects/[id]/stage/[stage]',
            params: { id, stage: line.stages.includes(project.current_stage) ? project.current_stage : line.stages[0] },
          })}
        />
      ))}
    </ScreenScroll>
  );
}
