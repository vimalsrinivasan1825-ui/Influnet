/**
 * What the two sides already agreed to talk about, as the first draft of their
 * terms: the request's own title, brief and price, or the campaign's when the
 * chat came from one. Nobody should have to type it a second time.
 *
 * An accepted campaign reaches the chat as a request that says only the campaign's
 * title (migration 129), and not even that when the pair already had an accepted
 * request. So the campaign itself is read for the rest.
 */
import { splitRequest } from './request-text';

export interface DealBrief {
  /** Changes when the brief does, so a form is filled once per brief. */
  key: string;
  from: 'request' | 'campaign';
  title: string;
  description: string;
  deliverables: string;
  budget: number | null;
  /** YYYY-MM-DD, never in the past. */
  dueDate: string;
}

export interface BriefRequest {
  id: string;
  status: string;
  message: string | null;
  budget: number | null;
  created_at: string;
}

/** An accepted application, with the campaign it was for. */
export interface BriefCampaign {
  id: string;
  title: string;
  description: string | null;
  deliverables: string | null;
  delivery_by: string | null;
  budget_min: number | null;
  budget_max: number | null;
  rate: number | null;
  acceptedAt: string;
}

/** The first line of a request that never had a title, cut at a word. */
function titleFrom(body: string): string {
  const line = body.split('\n')[0].split(/(?<=[.!?])\s/)[0].trim().replace(/[.!]$/, '');
  if (line.length <= 60) return line;
  return line.slice(0, 60).replace(/\s+\S*$/, '');
}

const at = (iso: string | null | undefined) => (iso ? Date.parse(iso) || 0 : 0);

/**
 * `lastProjectAt` is when this pair's newest project began. A brief older than
 * that was already turned into work, so it does not fill the next one.
 */
export function pickBrief(
  requests: BriefRequest[],
  campaigns: BriefCampaign[],
  lastProjectAt: string | null,
  today: string,
): DealBrief | null {
  const used = at(lastProjectAt);
  const request = requests.filter((r) => r.status === 'accepted').sort((a, b) => at(b.created_at) - at(a.created_at))[0];
  const campaign = [...campaigns].sort((a, b) => at(b.acceptedAt) - at(a.acceptedAt))[0];
  const { title, body } = splitRequest(request?.message);

  const named = campaigns.find((c) => title && !body && c.title.trim() === title);
  const chosen = named ?? (campaign && at(campaign.acceptedAt) >= at(request?.created_at) ? campaign : undefined);
  if (chosen) {
    if (at(chosen.acceptedAt) <= used) return null;
    const fixed = chosen.budget_min && chosen.budget_min === chosen.budget_max ? chosen.budget_min : null;
    return {
      key: `campaign:${chosen.id}`,
      from: 'campaign',
      title: chosen.title,
      description: chosen.description ?? '',
      deliverables: chosen.deliverables ?? '',
      budget: chosen.rate || (named ? request?.budget : null) || fixed || null,
      dueDate: chosen.delivery_by && chosen.delivery_by >= today ? chosen.delivery_by : '',
    };
  }

  if (!request || at(request.created_at) <= used) return null;
  if (!title && !body && !request.budget) return null;
  return {
    key: `request:${request.id}`,
    from: 'request',
    title: title ?? titleFrom(body),
    description: body,
    deliverables: '',
    budget: request.budget || null,
    dueDate: '',
  };
}
