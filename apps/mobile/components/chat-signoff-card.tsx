/**
 * "Your turn", inside a conversation: when the chat's project waits on you, the
 * same job the project page shows, just above the composer. A plain yes is given
 * here; anything that needs a look first (a plan, a draft, money) opens the project.
 */
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { projectMoment, type ProjectAct } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { endpoints } from '@/lib/api';
import { useFetch } from '@/lib/use-fetch';
import { useLiveRefresh } from '@/lib/realtime';
import { partnerOf, type ProjectRow } from '@/lib/project-view';
import { useProjectJob } from '@/components/project-job';
import { Button, Txt } from '@/components/ui';

const HERE = new Set<ProjectAct>(['agree', 'continue', 'shoot_done']);

export function ChatSignoffCard({ projectId, me, onSigned }: {
  projectId: string;
  me: string | null | undefined;
  /** Called after a yes given here, so the deal bar can re-read. */
  onSigned?: () => void;
}) {
  const t = useTheme();
  const router = useRouter();
  // Shares the project page's cache key, so opening it paints straight away.
  const { data, revalidate } = useFetch(
    () => endpoints.getProject<{ project: ProjectRow }>(projectId), { cacheKey: `project:${projectId}` },
  );
  useLiveRefresh('projects', revalidate);
  const project = data?.project;
  const partner = project ? partnerOf(project, me).short : 'them';
  const job = useProjectJob({ project, me, partner, claim: null, onRate: () => undefined, onChanged: () => { revalidate(); onSigned?.(); } });

  if (!project || !me || !job.shown || job.shown.status !== 'active' || job.waiting) return null;
  const moment = projectMoment(job.shown, me, partner);
  if (moment.turn !== 'you') return null;
  const act = moment.primary;
  const here = act && HERE.has(act.act) ? act : null;

  return (
    <View style={{ paddingHorizontal: t.spacing.screen, paddingTop: t.spacing.sm }}>
      <View style={{ backgroundColor: t.color.brand, borderRadius: 26, padding: 16, gap: 12 }}>
        <View style={{ gap: 2 }}>
          <Txt variant="footnote" style={{ color: t.color.white, fontWeight: '600' }}>Your turn</Txt>
          <Txt variant="title3" style={{ color: t.color.white, fontWeight: '600' }}>{moment.title}</Txt>
        </View>
        {job.error ? <Txt variant="footnote" accessibilityLiveRegion="polite" style={{ color: t.color.white }}>{job.error}</Txt> : null}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {here ? (
            <View style={{ flex: 1 }}>
              <Button label={here.label} size="md" variant="brand" labelColor={t.color.content} style={{ backgroundColor: t.color.white }} loading={!!job.busy} onPress={() => job.act(here.act)} />
            </View>
          ) : null}
          <View style={{ flex: 1 }}>
            <Button
              label="Open project"
              size="md"
              variant="brand"
              labelColor={here ? undefined : t.color.content}
              style={{ backgroundColor: here ? 'rgba(255,255,255,0.18)' : t.color.white }}
              onPress={() => router.push({ pathname: '/projects/[id]', params: { id: projectId } })}
            />
          </View>
        </View>
      </View>
    </View>
  );
}
