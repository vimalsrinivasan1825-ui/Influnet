/** Where a creator stands with each campaign, for Home, the board and the Applied list. */
import { useMemo } from 'react';
import { creatorCampaignWork, type CampaignRow, type CampaignWork, type WorkProject } from '@influnet/core';
import { endpoints } from './api';
import { useSession } from './session';
import { useFetch } from './use-fetch';

export const APPLIED_KEY = 'campaigns:applied';
interface Page { campaigns: CampaignRow[]; total?: number }
interface Projects { projects: WorkProject[] }

const nothing = <T,>(data: T) => Promise.resolve({ ok: true as const, status: 200, error: null, data });

/** `on` is false for a brand, which applies to nothing. `board` is what else is on screen. */
export function useCampaignWork(board: CampaignRow[], on = true) {
  const me = useSession((s) => s.session?.user.id);
  const applied = useFetch<Page>(
    () => (on ? endpoints.campaigns<Page>({ applied: true }) : nothing<Page>({ campaigns: [] })), on ? { cacheKey: APPLIED_KEY } : {},
  );
  const projects = useFetch<Projects>(
    () => (on ? endpoints.listProjects<Projects>() : nothing<Projects>({ projects: [] })), on ? { cacheKey: 'projects' } : {},
  );
  const list = useMemo(
    () => creatorCampaignWork(applied.data?.campaigns ?? [], board, projects.data?.projects ?? [], me),
    [applied.data, projects.data, board, me],
  );
  const byId = useMemo(() => new Map<string, CampaignWork>(list.map((w) => [w.campaign.id, w])), [list]);
  return { applied, projects, list, byId };
}
