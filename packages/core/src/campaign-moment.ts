/**
 * What a campaign asks of the person looking at it, for the app and the website
 * alike. The same idea as projectMoment(): one card, one main button.
 */
import type { ProjectMoment } from './project-moment';

export interface MomentCampaign {
  status: string;
  expires_at?: string | null;
}

/** `ended`: still marked live, but past its last day, so nobody can see it. */
export type CampaignState = 'draft' | 'review' | 'live' | 'ended' | 'closed' | 'removed';

export function campaignState(c: MomentCampaign, now = Date.now()): CampaignState {
  switch (c.status) {
    case 'live': return c.expires_at && new Date(c.expires_at).getTime() <= now ? 'ended' : 'live';
    case 'draft': return 'draft';
    case 'pending_review': return 'review';
    case 'closed': return 'closed';
    case 'expired': return 'ended';
    default: return 'removed';
  }
}

export function campaignDaysLeft(expiresAt?: string | null, now = Date.now()): number | null {
  if (!expiresAt) return null;
  const d = Math.ceil((new Date(expiresAt).getTime() - now) / 86_400_000);
  return d > 0 ? d : null;
}

export const campaignDaysLabel = (days: number) => (days === 1 ? 'Last day to apply' : `${days} days left to apply`);

/** "₹25,000 to ₹40,000". Null, never "₹0": an empty money field on paid work reads as unpaid. */
export function campaignPay(min?: number | null, max?: number | null): string | null {
  const money = (n: number) => `₹${n.toLocaleString('en-IN')}`;
  const lo = min && min > 0 ? min : null;
  const hi = max && max > 0 ? max : null;
  if (lo && hi) return lo === hi ? money(lo) : `${money(lo)} to ${money(hi)}`;
  if (lo) return `From ${money(lo)}`;
  return hi ? `Up to ${money(hi)}` : null;
}

export type CampaignAct = 'publish' | 'edit' | 'reopen' | 'chat' | 'browse' | 'applicants' | 'project';

export type CampaignMoment = ProjectMoment<CampaignAct>;

/** What is still missing before a campaign can go live. The server checks the same things. */
export function campaignGaps(c: { title?: string | null; description?: string | null; deliverables?: string | null; platforms?: string[] | null }): string | null {
  if (!c.title?.trim()) return 'Give it a name.';
  if ((c.deliverables ?? '').trim().length < CAMPAIGN_MIN_WORDS && (c.description ?? '').trim().length < CAMPAIGN_MIN_WORDS) {
    return 'Say a little more about the work. One full sentence is enough.';
  }
  if (!c.platforms?.length) return 'Choose where it will be posted.';
  return null;
}
/** Characters, in either the work or the story. */
export const CAMPAIGN_MIN_WORDS = 50;

const people = (n: number) => `${n} creator${n === 1 ? '' : 's'}`;

/** For the brand that owns it. `waiting` is how many pitches have no answer yet. */
export function brandCampaignMoment(c: MomentCampaign, waiting: number, now = Date.now()): CampaignMoment {
  const days = campaignDaysLeft(c.expires_at, now);
  switch (campaignState(c, now)) {
    case 'draft': return {
      turn: 'you', title: 'Not published yet', line: 'Only you can see it. Publish it so creators can apply.', art: 'rocket',
      primary: { label: 'Publish', act: 'publish' }, secondary: { label: 'Edit', act: 'edit' },
    };
    case 'review': return { turn: 'them', title: 'We are checking it', line: 'It goes live after a quick check by our team.', art: 'eyes' };
    case 'closed': return {
      turn: 'none', title: 'Closed', art: 'chat',
      line: waiting > 0 ? `${people(waiting)} still waiting for an answer. Open it again to say yes.` : 'Creators cannot see it or apply.',
      primary: { label: 'Open it again', act: 'reopen' },
    };
    case 'ended': return {
      turn: 'you', title: 'Time ran out', art: 'plan',
      line: waiting > 0 ? `${people(waiting)} still waiting for an answer. New creators cannot see it.` : 'Creators cannot see it any more.',
      primary: { label: 'Keep it open', act: 'reopen' },
    };
    case 'removed': return { turn: 'none', title: 'Taken down', line: 'Our team removed this campaign. Contact support if this looks wrong.', art: 'chat' };
    case 'live':
      if (waiting > 0) {
        return {
          turn: 'you', title: `${people(waiting)} applied`, line: 'Read what they say and pick who you like.', art: 'eyes',
          primary: { label: 'See who applied', act: 'applicants' },
        };
      }
      return { turn: 'them', title: 'It is live', line: days ? `Creators can see it. ${campaignDaysLabel(days)}.` : 'Creators can see it and apply.', art: 'rocket' };
  }
}

/** For a creator who applied. `started`: the project it became, which is then the only thing left to open. */
export function applicationMoment(status: string, brand: string, started?: { status: string } | null): CampaignMoment {
  if (started) {
    const done = started.status === 'completed';
    return {
      turn: 'none', title: done ? 'You finished this one' : 'Your project has started', art: done ? 'trophy' : 'rocket',
      line: done ? `You and ${brand} are done.` : `You are working with ${brand} on this.`,
      primary: { label: 'Go to project', act: 'project' },
    };
  }
  switch (status) {
    case 'accepted': return {
      turn: 'none', title: 'You got it', line: `${brand} said yes. Agree the details in the chat.`, art: 'trophy',
      primary: { label: 'Open the chat', act: 'chat' },
    };
    case 'shortlisted': return { turn: 'them', title: 'You are on the shortlist', line: `${brand} likes what you sent and is choosing.`, art: 'eyes' };
    case 'declined': return { turn: 'none', title: 'Not this time', line: `${brand} chose someone else.`, art: 'chat', primary: { label: 'See other campaigns', act: 'browse' } };
    case 'withdrawn': return { turn: 'none', title: 'You took this back', line: `${brand} will not consider it any more.`, art: 'chat', primary: { label: 'See other campaigns', act: 'browse' } };
    default: return { turn: 'them', title: 'You applied', line: `Waiting for ${brand} to answer. We will tell you.`, art: 'plan' };
  }
}

/** A few words for a row in a list. */
export const APPLICATION_WORD: Record<string, string> = {
  applied: 'Waiting for an answer',
  shortlisted: 'On the shortlist',
  accepted: 'You got it',
  declined: 'Not this time',
  withdrawn: 'You took it back',
};

/** A campaign as /api/campaigns sends it. */
export interface CampaignRow extends MomentCampaign {
  id: string;
  title: string;
  description?: string | null;
  deliverables?: string | null;
  platforms: string[];
  categories: string[];
  budget_min: number | null;
  budget_max: number | null;
  delivery_by: string | null;
  follower_min: number | null;
  location: string | null;
  business_user?: { id: string; name: string | null } | null;
  /** The company's name. Absent on an older server. */
  brand_name?: string | null;
  /** Brand's own list only: pitches without an answer. */
  waiting?: number;
  /** A creator's applied list only. */
  my_application?: { id: string; status: string; proposed_rate: number | null; created_at: string };
}

export const campaignBrandName = (c: Pick<CampaignRow, 'brand_name' | 'business_user'>) => c.brand_name || c.business_user?.name || 'Brand';

/** Topics a campaign is saved with. Lower case, as rows already in the table have them. */
export const CAMPAIGN_TOPICS = ['fashion', 'beauty', 'tech', 'food', 'travel', 'fitness', 'lifestyle', 'gaming'] as const;
export const CAMPAIGN_PLATFORMS = ['instagram', 'youtube', 'facebook', 'twitter'] as const;
export const CAMPAIGN_PLATFORM_NAME: Record<string, string> = { instagram: 'Instagram', youtube: 'YouTube', facebook: 'Facebook', twitter: 'X' };

/** What the form on both clients holds: every field as typed. */
export interface CampaignForm {
  title: string; deliverables: string; description: string; platforms: string[]; categories: string[];
  budgetMin: string; budgetMax: string; followerMin: string; location: string; deliveryBy: string; lastDay: string;
}
export const EMPTY_CAMPAIGN: CampaignForm = {
  title: '', deliverables: '', description: '', platforms: [], categories: [],
  budgetMin: '', budgetMax: '', followerMin: '', location: '', deliveryBy: '', lastDay: '',
};

const localDay = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** The last moment of a day picked on a calendar. */
export const endOfDay = (day: string) => new Date(`${day}T23:59:59`).toISOString();

export function campaignFormOf(c: CampaignRow): CampaignForm {
  return {
    title: c.title, deliverables: c.deliverables ?? '', description: c.description ?? '',
    platforms: c.platforms ?? [], categories: c.categories ?? [],
    budgetMin: c.budget_min ? String(c.budget_min) : '', budgetMax: c.budget_max ? String(c.budget_max) : '',
    followerMin: c.follower_min ? String(c.follower_min) : '', location: c.location ?? '',
    deliveryBy: c.delivery_by ?? '', lastDay: c.expires_at ? localDay(c.expires_at) : '',
  };
}

/** A plain sentence about the first thing wrong, or null. `publish` also asks for what going live needs. */
export function campaignFormProblem(f: CampaignForm, publish: boolean): string | null {
  if (!f.title.trim()) return 'Give it a name.';
  if (f.budgetMin && f.budgetMax && Number(f.budgetMax) < Number(f.budgetMin)) return 'The highest pay is less than the lowest.';
  if (publish && f.lastDay && endOfDay(f.lastDay) < new Date().toISOString()) return 'The last day to apply has passed. Pick a later one.';
  return publish ? campaignGaps(f) : null;
}

/** The body for POST or PATCH. Creating leaves empty fields out; editing clears them. */
export function campaignBody(f: CampaignForm, editing: boolean): Record<string, unknown> {
  const none = editing ? null : undefined;
  const num = (v: string) => (v ? Number(v) : none);
  return {
    title: f.title.trim(), deliverables: f.deliverables.trim(), description: f.description.trim(),
    platforms: f.platforms, categories: f.categories,
    budget_min: num(f.budgetMin), budget_max: num(f.budgetMax), follower_min: num(f.followerMin),
    location: f.location.trim() || none, delivery_by: f.deliveryBy || none,
    expires_at: f.lastDay ? endOfDay(f.lastDay) : none,
  };
}
