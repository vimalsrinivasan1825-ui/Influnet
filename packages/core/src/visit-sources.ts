/** Where a public link was opened from, in words. Keys are written by the server (profile-visits.ts). */
const VISIT_SOURCE_LABELS: Record<string, string> = {
  instagram: 'Instagram',
  youtube: 'YouTube',
  facebook: 'Facebook',
  twitter: 'X',
  linkedin: 'LinkedIn',
  threads: 'Threads',
  whatsapp: 'WhatsApp',
  telegram: 'Telegram',
  snapchat: 'Snapchat',
  search: 'Web search',
  influnet: 'Influnet',
  other: 'Another website',
  // No app or site said where: typed, pasted, or an app that keeps it private.
  direct: 'Opened directly',
  // Visits from before sources were recorded.
  unknown: 'Not recorded',
};

export const visitSourceLabel = (source: string): string => VISIT_SOURCE_LABELS[source] ?? VISIT_SOURCE_LABELS.other;

/** The visits block of GET /api/profile/viewers: people who opened the link without an account. */
export interface LinkVisitSummary {
  window_days: number;
  guests: number;
  members: number;
  today: number;
  opens: number;
  /** Times signed-in people opened it. Absent before migration 229, like `views`. */
  member_opens?: number;
  /** Every open, signed in or not: the number shown as "views". */
  views?: number;
  sources: { source: string; visitors: number }[];
  devices: { device: string; visitors: number }[];
  recent: { seen_at: string; source: string; device: string | null; opens: number }[];
}

/** How the views split. A server without migration 229 counted people per day instead. */
export function linkViews(v: LinkVisitSummary): { total: number; members: number; guests: number } {
  if (typeof v.views !== 'number') return { total: v.guests + v.members, members: v.members, guests: v.guests };
  return { total: v.views, members: v.member_opens ?? 0, guests: v.opens };
}

/** One social account on the all-accounts page (GET /api/profile/social-analytics). */
export interface SocialAnalyticsAccount {
  platform: string;
  label: string;
  unit: string;
  handle: string;
  url: string | null;
  verified: boolean;
  followers: number | null;
  /** self = the number was typed by the creator. */
  source: 'platform' | 'self' | null;
  /** Everything they have posted there, by the network's own count. */
  posts_count: number | null;
  avg_views: number | null;
  avg_likes: number | null;
  engagement_rate: number | null;
  /** Change since the oldest read of the last 30 days. Null until there are two days. */
  growth: { change: number; since: string } | null;
  /** Followers per day read, oldest first. */
  history: { day: string; followers: number }[];
  fetched_at: string | null;
  /** When its numbers can be read again. Null when they can be now. */
  next_update_at?: string | null;
  posts: {
    url: string;
    title: string | null;
    thumb: string | null;
    views: number | null;
    likes: number | null;
    comments: number | null;
    posted_at: string | null;
  }[];
}
