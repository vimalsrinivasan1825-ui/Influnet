import { serviceRoleClient } from '@/lib/supabase/service';

/**
 * How busy the server is, and which console page each admin is on, for the
 * owner's control room (migration 266).
 *
 * Added up in memory and written together every 15 seconds, so counting costs a
 * request nothing. Numbers only: no address, no customer, no query. A container
 * that stops loses at most one interval.
 */
export type TrafficKind =
  | 'website' | 'phone_website' | 'api_ios' | 'api_android' | 'api_web' | 'api_other' | 'admin' | 'claude' | 'server_error';

const FLUSH_MS = 15_000;
const MAX_PENDING = 2000;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

interface AdminRow { minute: string; session_id: string; user_id: string; page: string; requests: number }
let traffic = new Map<string, { minute: string; kind: TrafficKind; requests: number }>();
let admin = new Map<string, AdminRow>();
let timer: ReturnType<typeof setTimeout> | null = null;

const thisMinute = () => new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString();

function schedule() {
  if (timer) return;
  timer = setTimeout(() => void flushTraffic(), FLUSH_MS);
  // Never keep a process alive just to write statistics.
  timer.unref?.();
}

export function countRequest(kind: TrafficKind): void {
  const minute = thisMinute();
  const row = traffic.get(minute + kind) ?? { minute, kind, requests: 0 };
  row.requests += 1;
  traffic.set(minute + kind, row);
  schedule();
}

/** What kind of request this is, or null for the uptime monitor's own pings. */
export function requestKind(pathname: string, client: string | null): TrafficKind | null {
  if (pathname === '/api/health') return null;
  if (pathname.startsWith('/api/admin')) return 'admin';
  if (pathname === '/api/mcp' || pathname.startsWith('/api/mcp/')) return 'claude';
  if (pathname.startsWith('/api/')) {
    const platform = (client ?? '').split('/')[0]!.toLowerCase();
    return platform === 'ios' ? 'api_ios' : platform === 'android' ? 'api_android' : platform === 'web' ? 'api_web' : 'api_other';
  }
  return pathname === '/m' || pathname.startsWith('/m/') ? 'phone_website' : 'website';
}

/**
 * The console page a request came from. The browser says so, so it is a label
 * for the owner to read and never a decision. Ids become "one".
 */
export function consolePage(referer: string | null): string {
  try {
    const path = new URL(referer ?? '').pathname.replace(/\/+$/, '');
    if (/^\/dashboard\/admin(\/[\w-]+)*$/.test(path)) {
      return path.split('/').map((s) => (UUID.test(s) || /^\d+$/.test(s) ? 'one' : s)).join('/').slice(0, 120);
    }
  } catch { /* no address was sent */ }
  return 'other';
}

export function countAdminVisit(input: { sessionId: unknown; userId: string; referer: string | null }): void {
  if (typeof input.sessionId !== 'string' || !UUID.test(input.sessionId)) return;
  const minute = thisMinute();
  const page = consolePage(input.referer);
  const key = `${input.sessionId}|${minute}|${page}`;
  if (!admin.has(key) && admin.size >= MAX_PENDING) return;
  const row = admin.get(key) ?? { minute, session_id: input.sessionId, user_id: input.userId, page, requests: 0 };
  row.requests += 1;
  admin.set(key, row);
  schedule();
}

/** Write everything counted so far. Never throws. */
export async function flushTraffic(): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  if (traffic.size === 0 && admin.size === 0) return;
  const rows = { p_traffic: [...traffic.values()], p_admin: [...admin.values()] };
  traffic = new Map();
  admin = new Map();
  try {
    const { error } = (await serviceRoleClient()?.rpc('record_traffic', rows)) ?? { error: null };
    if (error) console.error('[traffic-log] failed to record:', error.message);
  } catch (err) {
    console.error('[traffic-log] exception while recording:', err);
  }
}
