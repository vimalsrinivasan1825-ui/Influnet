/**
 * Projects — redesigned with filter tabs and project cards showing progress.
 *
 * Changes (2026-08):
 *  - ChipRail filter tabs: Ongoing | Completed | Cancelled
 *  - Cards instead of plain ListRows — each shows a ProgressBar, budget badge,
 *    and stage label so the user can see status at a glance without tapping in
 *  - "Your move" / "Waiting on them" sub-labels preserved within Ongoing
 */
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { AlarmClock, Plus, Trash2, Users } from 'lucide-react-native';
import { dealStateOf, otherParticipant } from '@influnet/core';
import { ART } from '@/lib/topic-art';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { endpoints } from '@/lib/api';
import { useFetch } from '@/lib/use-fetch';
import { useLiveRefresh } from '@/lib/realtime';
import { styleForStatus } from '@/lib/deal-state-style';
import { formatCurrency } from '@/lib/format';
import { AppHeader } from '@/components/app-header';
import { useFirstCollab } from '@/lib/first-collab';
import { FirstCollabCard } from '@/components/first-collab/card';
import { ProjectCard } from '@/components/project-card';
import {
  OVERVIEW_MIN_PROJECTS,
  ProjectsOverview, ProjectsSummaryCard,
} from '@/components/projects-overview';
import {
  Appear,
  Card,
  Chip,
  ChipRail,
  EmptyState,
  ErrorState,
  ListGroup,
  ListRow,
  Button,
  PressableScale,
  Screen,
  SegmentedControl,
  ScreenScroll,
  SectionLabel,
  SkeletonCard,
  Txt,
} from '@/components/ui';

interface ProjectRow {
  id: string;
  title: string;
  status: string;
  current_stage: string;
  flow_key?: string | null;
  budget: number | null;
  /** Both already returned — the route selects `*`. */
  due_date?: string | null;
  created_at?: string | null;
  updated_at: string;
  owner_user_id: string | null;
  counterparty_user_id: string | null;
  stage_progress?: Record<string, { owner_signoff_at?: string; creator_signoff_at?: string }>;
  owner?: { name?: string } | null;
  counterparty?: { name?: string } | null;
}

type FilterKey = 'ongoing' | 'completed' | 'cancelled';

/** Which side a list glides in from: the side of the choice that was tapped. */
const sideOf = <T,>(order: T[], now: T, next: T) => (order.indexOf(next) > order.indexOf(now) ? 'right' : 'left') as 'left' | 'right';
const KEYS: FilterKey[] = ['ongoing', 'completed', 'cancelled'];
const GLIDE = 32;

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'ongoing', label: 'Ongoing' },
  { key: 'completed', label: 'Completed' },
  { key: 'cancelled', label: 'Cancelled' },
];


interface OtherProject {
  id: string;
  title: string;
  customer_name: string | null;
  budget: number | null;
  status: 'planning' | 'active' | 'on_hold' | 'completed' | 'cancelled';
  due_date: string | null;
}

/** "Other customer" projects — the creator's own, off-platform work. */
function OtherProjects() {
  const t = useTheme();
  const router = useRouter();
  const [{ filter, from }, setFilter] = useState<{ filter: FilterKey; from: 'below' | 'left' | 'right' }>({ filter: 'ongoing', from: 'below' });
  const pickFilter = (next: FilterKey) => setFilter((now) => ({ filter: next, from: sideOf(KEYS, now.filter, next) }));
  const { data, error, loading, refresh } = useFetch(
    () => endpoints.listPersonalProjects<{ projects: OtherProject[] }>(),
    { cacheKey: 'personal-projects' },
  );
  const all = data?.projects ?? [];
  const rows = all.filter((p) =>
    filter === 'ongoing' ? ['planning', 'active', 'on_hold'].includes(p.status) : p.status === filter,
  );

  return (
    <>
      <Button
        label="New external project"
        icon={<Plus size={18} color={t.color.white} />}
        onPress={() => router.push('/personal-project')}
      />
      <View style={{ marginHorizontal: -t.spacing.screen }}>
      <ChipRail>
        {FILTERS.map((f) => (
          <Chip key={f.key} label={f.label} selected={filter === f.key} onPress={() => pickFilter(f.key)} />
        ))}
      </ChipRail>
      </View>
      {loading ? (
        <SkeletonCard />
      ) : error ? (
        <ErrorState message={error} onRetry={refresh} />
      ) : rows.length === 0 ? (
        <Appear key={filter} from={from} distance={GLIDE}>
        <EmptyState
          art={ART.briefcase}
          title={all.length === 0 ? 'No projects of your own yet' : `No ${filter} projects`}
          body={all.length === 0 ? 'Run work for customers outside Influnet: tasks, deliverables, payments received and notes in one place.' : ''}
        />
        </Appear>
      ) : (
        <View key={filter} style={{ gap: t.spacing.md }}>
          {rows.map((p, i) => (
            <Appear key={p.id} index={Math.min(i, 5)} from={from} distance={GLIDE}>
            <PressableScale accessibilityRole="button" onPress={() => router.push({ pathname: '/external-project', params: { id: p.id } })}>
              <Card style={{ gap: 4 }}>
                <Txt variant="callout" style={{ fontWeight: '700' }}>{p.title}</Txt>
                <Txt variant="footnote" tone="soft">
                  {[p.customer_name, p.budget != null ? formatCurrency(p.budget) : null].filter(Boolean).join(' · ') || 'External customer'}
                </Txt>
                {p.due_date ? (
                  <Txt variant="caption" tone="muted">
                    Due {new Date(`${p.due_date}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </Txt>
                ) : null}
              </Card>
            </PressableScale>
            </Appear>
          ))}
        </View>
      )}
    </>
  );
}

export default function ProjectsScreen() {
  const t = useTheme();
  const router = useRouter();
  const me = useSession((s) => s.profile?.id);
  const isCreator = useSession((s) => s.profile?.role) === 'influencer';
  const [{ source, side }, setSource] = useState<{ source: 'influnet' | 'other'; side: 'below' | 'left' | 'right' }>({ source: 'influnet', side: 'below' });

  const [{ filter, from }, setFilter] = useState<{ filter: FilterKey; from: 'below' | 'left' | 'right' }>({ filter: 'ongoing', from: 'below' });
  const pickFilter = (next: FilterKey) => setFilter((now) => ({ filter: next, from: sideOf(KEYS, now.filter, next) }));

  const { data, error, loading, refreshing, refresh, revalidate } = useFetch(() =>
    endpoints.listProjects<{ projects: ProjectRow[] }>(), { cacheKey: 'projects' }
  );

  // A stage advanced or signed off on the other side moves this list's "Your
  // move" bucket without waiting for a navigation.
  useLiveRefresh('projects', revalidate);

  const { state: collab } = useFirstCollab();
  const groups = useMemo(() => {
    const all = data?.projects ?? [];
    const yours: ProjectRow[] = [];
    const active: ProjectRow[] = [];
    const completed: ProjectRow[] = [];
    const cancelled: ProjectRow[] = [];

    for (const p of all) {
      const state = dealStateOf(p.status);
      if (state === 'completed') {
        completed.push(p);
        continue;
      }
      if (state === 'cancelled') {
        cancelled.push(p);
        continue;
      }

      const isOwner = p.owner_user_id === me;
      const entry = p.stage_progress?.[p.current_stage];
      const mySignoff = isOwner ? entry?.owner_signoff_at : entry?.creator_signoff_at;

      if (!mySignoff) yours.push(p);
      else active.push(p);
    }

    return { yours, active, completed, cancelled };
  }, [data, me]);

  /**
   * Every project draws as the same card, open or closed.
   *
   * There used to be two builders — a rich one for ongoing work and a stripped
   * one for finished work — and the second was solving a problem it did not
   * have. A completed project still has a partner, a budget and a title worth
   * recognising by its icon; all it lacks is a NEXT step, and `ProjectCard`
   * already omits the bar and the deadline when the stage or the date is
   * missing. Two layouts for one object cost more in recognition than the
   * handful of pixels the short one saved.
   */
  function card(p: ProjectRow, yourMove = false) {
    const s = styleForStatus(p.status, t.color);
    const isOwner = p.owner_user_id === me;
    return (
      <ProjectCard
        key={p.id}
        data={{
          id: p.id,
          title: p.title,
          status: p.status,
          current_stage: p.current_stage,
          flow_key: p.flow_key,
          budget: p.budget,
          due_date: p.due_date,
          created_at: p.created_at,
          // Null embed after migration 161 means the other party deleted their
          // account — shared "Deleted account" wording, never a blank.
          partner: otherParticipant(
            isOwner,
            p.owner_user_id,
            p.counterparty_user_id,
            p.owner,
            p.counterparty,
          ).name,
          statusLabel: s.label,
          yourMove,
        }}
        onPress={() => router.push(`/projects/${p.id}`)}
      />
    );
  }

  const ongoing = [...groups.yours, ...groups.active];
  const isEmpty = ongoing.length === 0 && groups.completed.length === 0 && groups.cancelled.length === 0;

  const visibleItems =
    filter === 'ongoing' ? ongoing :
    filter === 'completed' ? groups.completed :
    groups.cancelled;

  return (
    <Screen padded={false} style={{ backgroundColor: t.color.surfaceCard }}>
      <ScreenScroll
        header={<AppHeader title="Projects" />}
        refreshing={refreshing}
        onRefresh={refresh}
      >
        {isCreator ? (
          <SegmentedControl
            segments={[
              { value: 'influnet', label: 'Influnet customer' },
              { value: 'other', label: 'External' },
            ]}
            value={source}
            onChange={(next) => setSource({ source: next, side: next === 'other' ? 'right' : 'left' })}
          />
        ) : null}
        {source === 'other' || collab?.collab?.status === 'offered' ? null : <FirstCollabCard state={collab} finished />}
        {isCreator && source === 'other' ? (
          <Appear key="other" from={side} distance={GLIDE} style={{ gap: t.spacing.md }}>
            <OtherProjects />
          </Appear>
        ) : loading ? (
          <>
            <SkeletonCard />
            <SkeletonCard />
          </>
        ) : error ? (
          <ErrorState message={error} onRetry={refresh} />
        ) : isEmpty ? collab?.collab && collab.collab.status !== 'offered' ? null : (
          <EmptyState
            art={ART.briefcase}
            title="No projects yet"
            body="Once you and a partner agree terms in chat, the project you create together shows up here."
          />
        ) : (
          <Appear key="influnet" from={side} distance={GLIDE} style={{ gap: t.spacing.md }}>
            {ongoing.length > 0 ? (
              <ProjectsSummaryCard
                budgets={ongoing.map((p) => p.budget ?? 0)}
                yourMove={groups.yours.length}
                completed={groups.completed.length}
                cancelled={groups.cancelled.length}
              />
            ) : null}

            {/* Filter tabs */}
            <View style={{ marginHorizontal: -t.spacing.screen }}>
            <ChipRail>
              {FILTERS.map((f) => {
                const count =
                  f.key === 'ongoing' ? ongoing.length :
                  f.key === 'completed' ? groups.completed.length :
                  groups.cancelled.length;
                return (
                  <Chip
                    key={f.key}
                    label={`${f.label}${count > 0 ? ` (${count})` : ''}`}
                    selected={filter === f.key}
                    onPress={() => pickFilter(f.key)}
                  />
                );
              })}
            </ChipRail>
            </View>

            {/* Only once there is something to summarise — see the note in
                projects-overview.tsx. */}
            {ongoing.length === 0 &&
            groups.completed.length + groups.cancelled.length >= OVERVIEW_MIN_PROJECTS ? (
              <>
                <SectionLabel>Overview</SectionLabel>
                <ProjectsOverview
                  active={groups.active.length}
                  yourMove={groups.yours.length}
                  completed={groups.completed.length}
                  cancelled={groups.cancelled.length}
                />
              </>
            ) : null}

            {visibleItems.length === 0 ? (
              <Appear key={filter} from={from} distance={GLIDE}>
                <EmptyState
                  art={ART.briefcase}
                  title={`No ${filter} projects`}
                  body=""
                />
              </Appear>
            ) : (
              <Appear key={filter} from={from} distance={GLIDE} style={{ gap: t.spacing.md }}>
                {/* Within Ongoing: show "Your move" sub-label */}
                {filter === 'ongoing' && groups.yours.length > 0 && groups.active.length > 0 ? (
                  <>
                    <SectionLabel>Your move · {groups.yours.length}</SectionLabel>
                    <View style={{ gap: t.spacing.md }}>
                      {groups.yours.map((p) => card(p, true))}
                    </View>
                    <SectionLabel>Waiting on them · {groups.active.length}</SectionLabel>
                    <View style={{ gap: t.spacing.md }}>
                      {groups.active.map((p) => card(p))}
                    </View>
                  </>
                ) : (
                  <View style={{ gap: t.spacing.md }}>
                    {visibleItems.map((p) =>
                      card(p, filter === 'ongoing' && groups.yours.includes(p)),
                    )}
                  </View>
                )}
              </Appear>
            )}

            {/* Deleted projects row (always visible) */}
            <ListGroup>
              <ListRow
                title="Deleted Projects"
                subtitle="Removed projects — nothing is ever lost"
                left={<Trash2 size={19} color={t.color.contentSoft} />}
                onPress={() => router.push('/projects/deleted')}
              />
            </ListGroup>
          </Appear>
        )}

        {isCreator ? (
          <ListGroup>
            <ListRow
              title="Shooting reminders"
              subtitle="Your phone rings at the shoot time"
              left={<AlarmClock size={19} color={t.color.contentSoft} />}
              onPress={() => router.push('/reminders')}
            />
            <ListRow
              title="Contacts"
              subtitle="Client contacts and other contacts"
              left={<Users size={19} color={t.color.contentSoft} />}
              onPress={() => router.push('/contacts')}
              style={{ borderTopWidth: 1, borderTopColor: t.color.hairline }}
            />
          </ListGroup>
        ) : null}
      </ScreenScroll>
    </Screen>
  );
}
