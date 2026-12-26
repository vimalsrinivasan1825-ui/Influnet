/** Filters for the admin users list. Pure, so they can be tested. Days are India days. */

export interface FilterableUser {
  role: string;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  location?: string | null;
  username?: string | null;
  company_name?: string | null;
  created_at: string;
  /** Last use of the app or site, or last sign-in, whichever is later. */
  last_seen_at?: string | null;
  approval_status?: string | null;
  verification_status?: string | null;
}

export type RoleFilter = 'all' | 'influencer' | 'business_owner' | 'admin';
export type StatusFilter = 'all' | 'verified' | 'waiting' | 'rejected' | 'none';
export type JoinedFilter = 'all' | 'today' | '7' | '30';
export type SeenFilter = 'all' | 'today' | '7' | 'away7' | 'away30' | 'never';

export interface UserFilters {
  search: string;
  role: RoleFilter;
  status: StatusFilter;
  joined: JoinedFilter;
  seen: SeenFilter;
  state: string;
}

export const NO_FILTERS: UserFilters = { search: '', role: 'all', status: 'all', joined: 'all', seen: 'all', state: 'all' };

const DAY = 86_400_000;
const IST = 330 * 60_000;
const indiaDay = (ms: number) => Math.floor((ms + IST) / DAY);

/** A business is approved by the team, a creator is verified; both read as one status here. */
export function statusOf(u: FilterableUser): Exclude<StatusFilter, 'all'> {
  const s = u.role === 'business_owner' ? u.approval_status : u.verification_status;
  if (s === 'verified' || s === 'approved') return 'verified';
  if (s === 'rejected') return 'rejected';
  if (s === 'pending' || s === 'in_review' || s === 'needs_more_info' || s === 'pending_review') return 'waiting';
  return 'none';
}

/** "New Delhi, Delhi" → "Delhi". */
export function stateOf(location: string | null | undefined): string | null {
  return location?.split(',').pop()?.trim() || null;
}

/** The later of two times, or null when there is neither. */
export function laterOf(a: string | null | undefined, b: string | null | undefined): string | null {
  if (!a || !b) return a || b || null;
  return new Date(a) > new Date(b) ? a : b;
}

export function matchesFilters(u: FilterableUser, f: UserFilters, now = Date.now()): boolean {
  if (f.role !== 'all' && u.role !== f.role) return false;
  if (f.status !== 'all' && (u.role === 'admin' || statusOf(u) !== f.status)) return false;
  if (f.state !== 'all' && stateOf(u.location) !== f.state) return false;

  // "Last 7 days" is today and the six before it.
  const daysAgo = (iso: string) => indiaDay(now) - indiaDay(new Date(iso).getTime());
  if (f.joined !== 'all' && daysAgo(u.created_at) >= (f.joined === 'today' ? 1 : Number(f.joined))) return false;

  if (f.seen === 'never') {
    if (u.last_seen_at) return false;
  } else if (f.seen !== 'all') {
    if (!u.last_seen_at) return false;
    const days = daysAgo(u.last_seen_at);
    if (f.seen === 'today' && days >= 1) return false;
    if (f.seen === '7' && days >= 7) return false;
    if (f.seen === 'away7' && days < 7) return false;
    if (f.seen === 'away30' && days < 30) return false;
  }

  const q = f.search.trim().toLowerCase().replace(/^@/, '');
  if (!q) return true;
  return [u.name, u.email, u.phone, u.username, u.company_name].some((v) => v?.toLowerCase().includes(q));
}
