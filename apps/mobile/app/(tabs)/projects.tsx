/**
 * Projects. The top card is always the next thing to do; below it, the rest in
 * the order they need you. A creator also keeps work for customers who are not
 * on Influnet under External.
 */
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Plus } from 'lucide-react-native';
import { projectMoment, sortByTurn, type ProjectMoment } from '@influnet/core';
import { ART } from '@/lib/topic-art';
import { VerifyCard } from '@/components/verify-card';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { endpoints } from '@/lib/api';
import { useFetch } from '@/lib/use-fetch';
import { useLiveRefresh } from '@/lib/realtime';
import { formatCurrency } from '@/lib/format';
import { partnerOf, type ProjectRow } from '@/lib/project-view';
import { useFirstCollab } from '@/lib/first-collab';
import { AppHeader } from '@/components/app-header';
import { FirstCollabCard } from '@/components/first-collab/card';
import { LinkRow, NowCard, ProjectListCard } from '@/components/project-now';
import { ExternalCard, type ExternalProject } from '@/components/external-card';
import { Appear, Button, EmptyState, ErrorState, Screen, ScreenScroll, SegmentedControl, SkeletonCard, Txt } from '@/components/ui';

const GLIDE = 32;
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export default function ProjectsScreen() {
  const t = useTheme();
  const isCreator = useSession((s) => s.profile?.role) === 'influencer';
  const [{ source, side }, setSource] = useState<{ source: 'influnet' | 'other'; side: 'below' | 'left' | 'right' }>({ source: 'influnet', side: 'below' });
  const own = useFetch(
    () => endpoints.listProjects<{ projects: ProjectRow[] }>(), { cacheKey: 'projects' },
  );
  // The other side moving a project changes whose turn it is.
  useLiveRefresh('projects', own.revalidate);
  const external = isCreator && source === 'other';

  return (
    <Screen padded={false} style={{ backgroundColor: t.color.surfaceCard }}>
      <ScreenScroll header={<AppHeader title="Projects" />} refreshing={own.refreshing} onRefresh={own.refresh} contentContainerStyle={{ gap: t.spacing.lg }}>
        <VerifyCard on="projects" />
        {isCreator ? (
          <SegmentedControl
            segments={[{ value: 'influnet', label: 'On Influnet' }, { value: 'other', label: 'External' }]}
            value={source}
            onChange={(next) => setSource({ source: next, side: next === 'other' ? 'right' : 'left' })}
          />
        ) : null}
        <Appear key={source} from={side} distance={GLIDE} style={{ gap: t.spacing.lg }}>
          {external ? <External /> : <OnInflunet {...own} />}
        </Appear>
      </ScreenScroll>
    </Screen>
  );
}

function OnInflunet({ data, error, loading, refresh }: { data: { projects: ProjectRow[] } | null; error: string | null; loading: boolean; refresh: () => void }) {
  const t = useTheme();
  const router = useRouter();
  const me = useSession((s) => s.profile?.id);
  const isCreator = useSession((s) => s.profile?.role) === 'influencer';
  const { state: collab } = useFirstCollab();
  const { live, finished, total } = useMemo(() => {
    const all = data?.projects ?? [];
    const open = all.filter((p) => p.status !== 'completed' && p.status !== 'cancelled');
    return {
      live: sortByTurn(open.map((p) => ({ p, m: projectMoment(p, me, partnerOf(p, me).short) }))),
      finished: all.length - open.length,
      total: open.reduce((n, p) => n + (Number(p.budget) || 0), 0),
    };
  }, [data, me]);

  if (loading) return <><SkeletonCard /><SkeletonCard /></>;
  if (error && !data) return <ErrorState message={error} onRetry={refresh} />;

  const trying = collab?.collab && collab.collab.status !== 'offered';
  const next = live[0]?.m.turn === 'you' ? live[0] : null;
  const rest = next ? live.slice(1) : live;
  const open = (p: ProjectRow) => router.push({ pathname: '/projects/[id]', params: { id: p.id } });
  const quiet: ProjectMoment = { turn: 'them', title: 'Nothing right now', line: 'We will tell you when a project needs you.', art: 'coin' };

  return (
    <>
      {trying ? <FirstCollabCard state={collab} finished /> : null}
      {next ? (
        <NowCard
          moment={next.m}
          label="Your turn"
          title={next.m.title}
          line={[next.p.title, partnerOf(next.p, me).name].join(', ')}
          action={{ label: 'Open', onPress: () => open(next.p) }}
        />
      ) : live.length > 0 ? <NowCard moment={quiet} label="All caught up" /> : trying ? null : (
        <EmptyState
          art={ART.briefcase}
          title={isCreator ? 'Bring your first brand deal' : 'No projects yet'}
          body={isCreator ? 'A brand wants to work with you? Send them your Influnet link. Once you both agree, the whole project runs here.' : 'Agree a deal in a chat, and the project you make together shows up here.'}
          actionLabel={isCreator ? 'See how it works' : undefined}
          onAction={isCreator ? () => router.push('/how-it-works') : undefined}
        />
      )}
      {!isCreator && !next && live.length === 0 && !trying ? <Button label="Go to messages" variant="secondary" onPress={() => router.navigate('/messages')} /> : null}

      {rest.length > 0 ? (
        <View style={{ gap: t.spacing.md }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
            <Txt variant="callout" tone="soft" style={{ fontWeight: '600' }}>{next ? 'Also going on' : 'Going on'}</Txt>
            {total > 0 ? <Txt variant="callout" tone="soft" style={{ fontWeight: '600' }}>{formatCurrency(total)} in all</Txt> : null}
          </View>
          {rest.map(({ p, m }) => (
            <ProjectListCard
              key={p.id}
              project={p}
              moment={m}
              meta={[partnerOf(p, me).name, p.budget ? formatCurrency(Number(p.budget)) : null].filter(Boolean).join(' · ')}
              onPress={() => open(p)}
            />
          ))}
        </View>
      ) : null}

      <LinkRow
        title="Finished"
        note={finished > 0 ? count(finished, 'project') : 'Finished, cancelled and deleted projects'}
        onPress={() => router.push('/projects/finished')}
      />
    </>
  );
}

function External() {
  const t = useTheme();
  const router = useRouter();
  const { data, error, loading, refresh } = useFetch(
    () => endpoints.listPersonalProjects<{ projects: ExternalProject[] }>(), { cacheKey: 'personal-projects' },
  );
  const all = data?.projects ?? [];
  const isOpen = (p: ExternalProject) => p.status !== 'completed' && p.status !== 'cancelled';
  const live = all.filter(isOpen);
  const done = all.filter((p) => !isOpen(p));
  const add = <Button label="Add a project" variant="secondary" icon={<Plus size={19} color={t.color.content} />} onPress={() => router.push('/personal-project')} />;

  if (loading) return <SkeletonCard />;
  if (error && !data) return <ErrorState message={error} onRetry={refresh} />;
  if (all.length === 0) {
    return (
      <>
        <EmptyState art={ART.camera} title="Your own notebook" body="Money, to-dos and notes for customers who are not on Influnet. Only you see it." />
        {add}
      </>
    );
  }
  return (
    <>
      {live.map((p) => <ExternalCard key={p.id} project={p} />)}
      {add}
      <Txt variant="footnote" tone="muted" center>Work for customers who are not on Influnet. Only you see it.</Txt>
      {done.length > 0 ? (
        <>
          <Txt variant="callout" tone="soft" style={{ fontWeight: '600' }}>Finished</Txt>
          {done.map((p) => <ExternalCard key={p.id} project={p} />)}
        </>
      ) : null}
    </>
  );
}
