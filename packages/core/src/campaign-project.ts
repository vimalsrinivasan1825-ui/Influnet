/**
 * Which project a campaign turned into. Nothing in the database joins the two:
 * accepting an application opens a chat, and the terms agreed there become a
 * project. What they share is the two people, the name (the terms are filled in
 * from the campaign) and the order they happened in.
 */
import type { CampaignRow } from './campaign-moment';

export interface WorkProject {
  id: string | number;
  title: string;
  status: string;
  owner_user_id: string | null;
  counterparty_user_id: string | null;
  created_at?: string | null;
}

export interface CampaignAnswer { status: string; created_at?: string | null }

const words = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const at = (iso?: string | null) => (iso ? Date.parse(iso) || 0 : 0);

/**
 * `only`: this is the one campaign of this brand the creator got, so a project that
 * was renamed while agreeing the terms can still be told apart. Null when unsure:
 * no button is better than one that opens somebody else's work.
 */
export function campaignProject<P extends WorkProject>(
  campaign: { title: string; brandId?: string | null },
  creatorId: string | null | undefined,
  answer: CampaignAnswer | null | undefined,
  projects: P[],
  only = false,
): P | null {
  if (!campaign.brandId || !creatorId) return null;
  if (answer && answer.status !== 'accepted' && answer.status !== 'applied' && answer.status !== 'shortlisted') return null;
  const ours = projects
    .filter((p) => p.owner_user_id === campaign.brandId && p.counterparty_user_id === creatorId && p.status !== 'cancelled')
    .filter((p) => !answer?.created_at || !p.created_at || at(p.created_at) >= at(answer.created_at))
    .sort((a, b) => at(b.created_at) - at(a.created_at));
  const named = ours.find((p) => words(p.title) === words(campaign.title));
  if (named) return named;
  return only && answer?.status === 'accepted' && ours.length === 1 ? ours[0] : null;
}

export interface CampaignWork<P extends WorkProject = WorkProject> { campaign: CampaignRow; project: P | null }

/**
 * A creator's side of the board: everything they applied to, and any campaign they
 * went straight to a project on without applying. Work under way comes first.
 */
export function creatorCampaignWork<P extends WorkProject>(applied: CampaignRow[], board: CampaignRow[], projects: P[], me: string | null | undefined): CampaignWork<P>[] {
  const brand = (c: CampaignRow) => c.business_user?.id ?? null;
  const got = new Map<string, number>();
  for (const c of applied) {
    if (c.my_application?.status === 'accepted') got.set(brand(c) ?? '', (got.get(brand(c) ?? '') ?? 0) + 1);
  }
  const find = (c: CampaignRow) => campaignProject({ title: c.title, brandId: brand(c) }, me, c.my_application, projects, got.get(brand(c) ?? '') === 1);
  const rows = applied.map((campaign) => ({ campaign, project: find(campaign) }));
  const have = new Set(applied.map((c) => c.id));
  for (const campaign of board) {
    if (have.has(campaign.id)) continue;
    const project = find(campaign);
    if (project) rows.push({ campaign, project });
  }
  return [...rows.filter((r) => r.project), ...rows.filter((r) => !r.project)];
}

/** A few words for a card, or null when they have nothing to do with it yet. */
export function campaignWorkWord(work: CampaignWork | undefined): string | null {
  if (!work) return null;
  if (work.project) return work.project.status === 'completed' ? 'Finished' : 'Project started';
  switch (work.campaign.my_application?.status) {
    case 'applied': return 'Applied';
    case 'shortlisted': return 'Shortlisted';
    case 'accepted': return 'You got it';
    default: return null;
  }
}
