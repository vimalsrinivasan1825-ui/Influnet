/**
 * One line of the project, opened: what both sides sent in it, and a place to
 * add something. The job itself (approve, pay, send) lives on the project page,
 * so there is only ever one place to do it. Old notification links land here too.
 */
import { useState } from 'react';
import { View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { flowOf, projectLines, projectMoment } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { endpoints } from '@/lib/api';
import { useFetch } from '@/lib/use-fetch';
import { useProjectLive } from '@/lib/realtime';
import { timeAgo } from '@/lib/format';
import { stageArt } from '@/lib/topic-art';
import { partnerOf, type ProjectEntry, type ProjectRow } from '@/lib/project-view';
import { NowCard } from '@/components/project-now';
import { EntryContent } from '@/components/project-job';
import { Button, EmptyState, ErrorState, Field, ScreenScroll, SkeletonCard, StickyFooter, Txt } from '@/components/ui';

export default function StageScreen() {
  const t = useTheme();
  const router = useRouter();
  const { id, stage } = useLocalSearchParams<{ id: string; stage: string }>();
  const me = useSession((s) => s.profile?.id);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const { data, error, loading, refresh, refreshing, revalidate } = useFetch(
    () => endpoints.getProject<{ project: ProjectRow }>(id), { cacheKey: `project:${id}` },
  );
  const feed = useFetch(
    () => endpoints.listStageEntries<{ entries: ProjectEntry[] }>(id), { cacheKey: `project-entries:${id}` },
  );
  useProjectLive(id, () => { revalidate(); feed.revalidate(); });

  const project = data?.project;
  if (!project) {
    return <ScreenScroll>{loading ? <SkeletonCard /> : <ErrorState message={error ?? 'Could not load this project.'} onRetry={refresh} />}</ScreenScroll>;
  }

  const line = projectLines(flowOf(project)).find((l) => l.stages.includes(stage));
  const stages = line?.stages ?? [stage];
  const entries = (feed.data?.entries ?? []).filter((e) => stages.includes(e.stage_key));
  const live = project.status === 'active' && stages.includes(project.current_stage);
  const partner = partnerOf(project, me);
  const moment = projectMoment(project, me, partner.short);

  async function send() {
    if (!body.trim()) return;
    setBusy(true);
    setProblem(null);
    const res = await endpoints.createStageEntry(id, { stage_key: live ? project!.current_stage : stages[0], body: body.trim() });
    setBusy(false);
    if (!res.ok) return setProblem(res.error ?? 'Could not send this.');
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setBody('');
    feed.revalidate();
  }

  return (
    <View style={{ flex: 1, backgroundColor: t.color.surfaceCard }}>
      <Stack.Screen options={{ title: line?.label ?? 'Step' }} />
      <ScreenScroll refreshing={refreshing} onRefresh={() => { refresh(); feed.refresh(); }} contentContainerStyle={{ gap: t.spacing.xl, paddingTop: t.spacing.sm }}>
        {live && moment.turn !== 'none' ? (
          <NowCard
            moment={moment}
            label={moment.turn === 'you' ? 'Your turn' : `Waiting for ${partner.short}`}
            action={moment.turn === 'you' ? {
              label: 'Go to the project',
              onPress: () => (router.canGoBack() ? router.back() : router.replace({ pathname: '/projects/[id]', params: { id } })),
            } : undefined}
          />
        ) : null}
        {feed.loading ? <SkeletonCard /> : feed.error ? <ErrorState message={feed.error} onRetry={feed.refresh} /> : entries.length === 0 ? (
          <EmptyState art={live && moment.turn !== 'none' ? undefined : stageArt(stage)} title="Nothing sent here" body="Plans, drafts and notes for this step show up here." />
        ) : entries.map((e) => (
          <View key={e.id} style={{ gap: 8 }}>
            <Txt variant="footnote" tone="muted">
              <Txt variant="footnote" style={{ fontWeight: '600' }}>{e.author?.id === me ? 'You' : e.author?.name ?? partner.name}</Txt>
              {e.kind === 'change' ? ' asked for a change' : ''}, {timeAgo(e.created_at)}
            </Txt>
            <EntryContent entry={e} />
          </View>
        ))}
      </ScreenScroll>
      {live && !partner.deleted ? (
        <StickyFooter>
          <Field placeholder="Add a note or a link" accessibilityLabel="Add a note or a link" value={body} onChangeText={setBody} multiline maxLength={4000} error={problem} />
          <Button label="Send" size="md" loading={busy} disabled={!body.trim()} onPress={send} />
        </StickyFooter>
      ) : null}
    </View>
  );
}
