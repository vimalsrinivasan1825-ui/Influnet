/**
 * What only the console owner has (migrations 266, 272): the technical pages and
 * their menu. Server only: never import it from a page or component every admin loads.
 *
 * To anyone else these answer 404, like an address that does not exist. A new
 * technical page goes in app/dashboard/admin/(owner) and in this list.
 */

interface NavGroup {
  label: string;
  items: Array<{ label: string; href: string; icon: string }>;
}

/** Sent by the server to the owner only, so no other admin's browser holds these words. */
export const OWNER_TITLE = 'Developer console';
export const OWNER_STEP = { label: 'Developer', body: 'You alone, above everyone. Opens only on your Mac. Nobody else can see this login.' };

export const OWNER_NAV: NavGroup[] = [
  {
    label: 'Developer',
    items: [
      { label: 'Control room', href: '/dashboard/admin/control', icon: 'MonitorCog' },
      { label: 'Claude', href: '/dashboard/admin/claude', icon: 'Bot' },
    ],
  },
  {
    label: 'System',
    items: [
      { label: 'System health', href: '/dashboard/admin/health', icon: 'HeartPulse' },
      { label: 'Vendors', href: '/dashboard/admin/vendors', icon: 'PlugZap' },
      { label: 'Error log', href: '/dashboard/admin/errors', icon: 'Bug' },
      { label: 'Observability', href: '/dashboard/admin/observability', icon: 'Bug' },
      { label: 'Rate limits', href: '/dashboard/admin/rate-limits', icon: 'Gauge' },
      { label: 'Email', href: '/dashboard/admin/emails', icon: 'Mail' },
      { label: 'Issues & fixes', href: '/dashboard/admin/issues', icon: 'ClipboardList' },
    ],
  },
];

/** /api/admin/<prefix> routes. */
const OWNER_API = ['health', 'vendors', 'observability', 'rate-limits', 'emails', 'issues', 'errors', 'mcp', 'control', 'mac'];

export function isOwnerApi(pathname: string): boolean {
  const first = pathname.replace(/^\/api\/admin\/?/, '').split('/')[0];
  return OWNER_API.includes(first);
}

export interface OwnerIdentity {
  id: string;
  email: string | null;
}

/** Is this the one owner (migration 266)? Unreadable means no. */
export async function isConsoleOwner(serviceClient: any, userId: string): Promise<boolean> {
  const { data, error } = await serviceClient.rpc('is_console_owner', { p_user: userId });
  return !error && data === true;
}

/**
 * A copy of an answer without the owner in it, for everyone else. Rows about the
 * owner are dropped; the owner's id or email anywhere else becomes null.
 *
 * The reports already leave the owner out (272). This is the net under the routes
 * that read tables with the service key, and under the next one somebody adds.
 */
export function withoutOwner<T>(value: T, owner: OwnerIdentity): T {
  const text = JSON.stringify(value);
  const email = owner.email?.toLowerCase();
  if (!text || !(text.includes(owner.id) || (email && text.toLowerCase().includes(email)))) return value;
  const isThem = (v: unknown) => typeof v === 'string' && (v === owner.id || (!!email && v.toLowerCase() === email));
  const isRowAboutThem = (v: any) => isThem(v) || (!!v && typeof v === 'object' && (isThem(v.id) || isThem(v.user_id)));
  const walk = (v: unknown): unknown => {
    if (isThem(v)) return null;
    if (Array.isArray(v)) return v.filter((x) => !isRowAboutThem(x)).map(walk);
    if (v && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v).filter(([k]) => !isThem(k)).map(([k, x]) => [k, walk(x)]));
    }
    return v;
  };
  return walk(JSON.parse(text)) as T;
}
