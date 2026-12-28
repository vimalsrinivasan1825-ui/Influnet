/** The way from a project's card to the work behind it: "View the draft". */
import { isJudging, workOnShow, type ProjectMoment } from '@influnet/core';
import type { ProjectEntry, ProjectRow } from '@/lib/project-view';

export function lookAt(project: ProjectRow, moment: ProjectMoment, entries: ProjectEntry[]): { label: string; main: boolean; work?: ProjectEntry } | null {
  if (project.status !== 'active' || moment.turn === 'none') return null;
  const work = workOnShow(project, entries);
  const s = project.current_stage;
  const what = s.startsWith('content_') || s === 'shooting_in_progress' || s === 'editing_in_progress' ? 'plan' : s === 'sent_for_review' ? 'draft' : 'work';
  const main = isJudging(moment);
  if (work) return { label: `View the ${what}`, main, work };
  if (main) return { label: 'Open this step', main };
  // Nothing was handed in, but the terms themselves can be read and written down.
  return ['collaboration_started', 'project_discussion', 'quick_agreement'].includes(s) ? { label: 'See the deal', main } : null;
}
