/**
 * Filters for the admin users list, as the page sends them and the route reads
 * them. What each one means is decided in admin_users_page (migration 304).
 */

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

export type UserKind = 'real' | 'test';
export const USERS_PAGE_SIZE = 50;

const ALLOWED = {
  role: ['all', 'influencer', 'business_owner', 'admin'],
  status: ['all', 'verified', 'waiting', 'rejected', 'none'],
  joined: ['all', 'today', '7', '30'],
  seen: ['all', 'today', '7', 'away7', 'away30', 'never'],
} as const;

/** The address for one page of the list. Leaves out what is not set. */
export function usersPath(kind: UserKind, f: UserFilters, page: number): string {
  const q = new URLSearchParams({ kind });
  for (const [key, value] of Object.entries(f)) if (value.trim() && value !== 'all') q.set(key, value.trim());
  if (page > 1) q.set('page', String(page));
  return `/api/admin/users?${q}`;
}

/** Reads that address back. Anything not recognised counts as not set. */
export function readUsersQuery(q: URLSearchParams): UserFilters & { kind: UserKind; page: number; pageSize: number } {
  const pick = <K extends keyof typeof ALLOWED>(key: K) => {
    const v = q.get(key) ?? 'all';
    return ((ALLOWED[key] as readonly string[]).includes(v) ? v : 'all') as (typeof ALLOWED)[K][number];
  };
  const page = Math.floor(Number(q.get('page')));
  return {
    kind: q.get('kind') === 'test' ? 'test' : 'real',
    role: pick('role'), status: pick('status'), joined: pick('joined'), seen: pick('seen'),
    state: (q.get('state') || 'all').slice(0, 100),
    search: (q.get('search') ?? '').slice(0, 100),
    page: page >= 1 && page <= 10_000 ? page : 1,
    pageSize: USERS_PAGE_SIZE,
  };
}

/** A business is approved by the team, a creator is verified; both read as one status here. */
export function statusOf(u: { role: string; approval_status?: string | null; verification_status?: string | null }): Exclude<StatusFilter, 'all'> {
  const s = u.role === 'business_owner' ? u.approval_status : u.verification_status;
  if (s === 'verified' || s === 'approved') return 'verified';
  if (s === 'rejected') return 'rejected';
  if (s === 'pending' || s === 'in_review' || s === 'needs_more_info' || s === 'pending_review') return 'waiting';
  return 'none';
}

/** The later of two times, or null when there is neither. */
export function laterOf(a: string | null | undefined, b: string | null | undefined): string | null {
  if (!a || !b) return a || b || null;
  return new Date(a) > new Date(b) ? a : b;
}
