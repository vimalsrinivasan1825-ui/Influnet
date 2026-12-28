/**
 * One step of a project, opened: the work itself first, as big as the phone allows,
 * then what was said and agreed around it. When the step asks for a yes, the slide
 * and "Ask for a change" stay at the foot of the page, under the work they are about.
 * Old notification links land here too.
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import {
  isAgreementPost, isJudging, liveClaim, projectMoment, projectPath, projectSide, readAgreements, slideLabel, workOnShow, type OutsidePaymentClaim,
} from '@influnet/core';
import { tileShadow, useTheme } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { endpoints } from '@/lib/api';
import { useFetch } from '@/lib/use-fetch';
import { useProjectLive } from '@/lib/realtime';
import { timeAgo } from '@/lib/format';
import { stageArt } from '@/lib/topic-art';
import { partnerOf, type ProjectEntry, type ProjectRow } from '@/lib/project-view';
import { DealFacts, LinkRow, NowCard, nextOf } from '@/components/project-now';
import { EntryContent, PaymentProof, useProjectJob } from '@/components/project-job';
import { StageRows, didWhat } from '@/components/stage-record';
import { Button, EmptyState, ErrorState, Field, KeyboardAvoider, ScreenScroll, SkeletonCard, SlideToConfirm, StickyFooter, Txt } from '@/components/ui';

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
  const { data: money, revalidate: reloadMoney } = useFetch(
    () => endpoints.listProjectPayments<{ claims?: OutsidePaymentClaim[] }>(id), { cacheKey: `project-payments:${id}` },
  );
  const reload = () => { revalidate(); feed.revalidate(); reloadMoney(); };
  useProjectLive(id, reload);

  const saved = data?.project;
  const toProject = () => router.dismissTo({ pathname: '/projects/[id]', params: { id } });
  const claim = saved ? liveClaim(money?.claims, saved.current_stage) : null;
  const job = useProjectJob({ project: saved, me, claim, partner: saved ? partnerOf(saved, me).short : 'them', onChanged: reload, onRate: toProject });
  const project = job.shown;

  const line = project ? projectPath(project).lines.find((l) => l.stages.includes(stage)) : undefined;
  const stages = line?.stages ?? [stage];
  const live = project?.status === 'active' && stages.includes(project.current_stage);

  // A yes given here moves the project past this page, so go and show what comes next.
  // Only for the step that was live when it was given: an older step can be read meanwhile.
  const wasLive = useRef(false);
  if (!job.waiting) wasLive.current = !!live;
  const passed = job.waiting && !live;
  useEffect(() => {
    if (passed && wasLive.current) toProject();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passed]);

  if (!project) {
    return <ScreenScroll>{loading ? <SkeletonCard /> : <ErrorState message={error ?? 'Could not load this project.'} onRetry={refresh} />}</ScreenScroll>;
  }

  const all = feed.data?.entries ?? [];
  const partner = partnerOf(project, me);
  const brand = projectSide(project, me) === 'business';
  const moment = projectMoment(project, me, partner.short);
  const judging = live && isJudging(moment);
  const here = all.filter((e) => stages.includes(e.stage_key) && !isAgreementPost(e.body));
  // The one thing this step is about: what waits for a yes, else the last thing handed in.
  const work = (live ? workOnShow(project, all) : undefined) ?? [...here].reverse().find((e) => e.kind === 'submission');
  const rest = here.filter((e) => e.id !== work?.id).reverse();
  const who = (e: ProjectEntry) => (e.author?.id === me ? 'You' : e.author?.name ?? partner.name);
  const deal = line?.label === 'Deal agreed';
  const agreed = deal && readAgreements(all).length > 0;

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
      <Stack.Screen options={{ title: judging ? '' : line?.label ?? 'Step' }} />
      {/* Round the page and its bottom bar together, or the bar and its field stay under the keyboard. */}
      <KeyboardAvoider>
      <ScreenScroll refreshing={refreshing} onRefresh={() => { refresh(); feed.refresh(); }} contentContainerStyle={{ gap: t.spacing.xl, paddingTop: t.spacing.sm }}>
        {judging ? (
          <View style={{ gap: 4 }}>
            <Txt accessibilityRole="header" style={{ fontSize: 27, lineHeight: 32, fontWeight: '600', letterSpacing: -0.7 }}>{moment.title}</Txt>
            <Txt variant="callout" tone="soft">{moment.line}</Txt>
          </View>
        ) : live && moment.turn !== 'none' ? (
          <NowCard
            moment={moment}
            label={moment.turn === 'you' ? 'Your turn' : `Waiting for ${partner.short}`}
            next={job.waiting ? null : nextOf(project, moment, partner.short)}
            busy={job.busy}
            error={job.error}
            onAct={job.waiting ? undefined : job.act}
          >
            {moment.primary?.act === 'confirm_payment' && claim ? <PaymentProof claim={claim} tone={t.color.white} /> : null}
          </NowCard>
        ) : null}

        {feed.loading ? <SkeletonCard /> : feed.error ? <ErrorState message={feed.error} onRetry={feed.refresh} /> : (
          <>
            {work ? (
              <View style={[{ borderRadius: 28, padding: 14, gap: 14, backgroundColor: t.color.surfaceCard }, tileShadow()]}>
                <Txt variant="footnote" tone="muted" style={{ paddingHorizontal: 4 }}>
                  <Txt variant="footnote" style={{ fontWeight: '600' }}>{who(work)}</Txt> {didWhat(work)}, {timeAgo(work.created_at)}
                </Txt>
                <EntryContent entry={work} big />
              </View>
            ) : judging ? (
              <EmptyState art={stageArt(stage)} title="No file was added" body={`${partner.short} may have sent it in your chat. Look there before you approve.`} />
            ) : null}
            {deal || judging ? <DealFacts project={project} brand={brand} /> : null}
            {line ? <StageRows project={project} line={line} entries={all} claims={money?.claims ?? []} me={me} partner={partner.short} withEntries={false} /> : null}
            {deal && !agreed && project.status === 'active' ? (
              <LinkRow title="Make a written agreement" note="Pick a template, change the words, send it" onPress={() => router.push({ pathname: '/projects/[id]/agreement', params: { id } })} />
            ) : null}
            {rest.length > 0 && work ? <Txt variant="title3" style={{ fontWeight: '600' }}>Before that</Txt> : null}
            {rest.map((e) => (
              <View key={e.id} style={{ gap: 8 }}>
                <Txt variant="footnote" tone="muted">
                  <Txt variant="footnote" style={{ fontWeight: '600' }}>{who(e)}</Txt> {didWhat(e)}, {timeAgo(e.created_at)}
                </Txt>
                <EntryContent entry={e} />
              </View>
            ))}
            {!work && !judging && !deal && rest.length === 0 && !(live && moment.turn !== 'none') ? (
              <EmptyState art={stageArt(stage)} title="No files in this step" body="Plans, drafts and notes for this step show up here." />
            ) : null}
          </>
        )}
        {!live && project.status === 'active' ? <LinkRow title="See what to do now" onPress={toProject} /> : null}
      </ScreenScroll>

      {judging && !job.waiting ? (
        <StickyFooter>
          {job.error ? <Txt variant="footnote" tone="danger" accessibilityLiveRegion="polite">{job.error}</Txt> : null}
          <SlideToConfirm label={slideLabel(moment.primary!.act) ?? moment.primary!.label} busy={job.busy === moment.primary!.act} onConfirm={() => job.act(moment.primary!.act)} />
          {moment.secondary ? <Button label={moment.secondary.label} variant="secondary" size="md" disabled={!!job.busy} onPress={() => job.act(moment.secondary!.act)} /> : null}
        </StickyFooter>
      ) : live && moment.turn === 'them' && !job.waiting && !partner.deleted ? (
        <StickyFooter>
          <Field placeholder="Add a note or a link" accessibilityLabel="Add a note or a link" value={body} onChangeText={setBody} multiline maxLength={4000} error={problem} />
          <Button label="Send" size="md" loading={busy} disabled={!body.trim()} onPress={send} />
        </StickyFooter>
      ) : null}
      </KeyboardAvoider>
      {job.sheets}
    </View>
  );
}
