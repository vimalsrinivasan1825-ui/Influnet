/**
 * Every social network a creator can list, in one place, for web and mobile.
 *
 * `counted` networks are read by our own lookup, so their audience number is
 * the platform's. The rest have no public number we can read: the creator types
 * one and it is always shown as theirs, never as measured.
 */
export type SocialNetwork =
  | 'instagram' | 'youtube' | 'facebook' | 'twitter' | 'linkedin' | 'tiktok'
  | 'snapchat' | 'threads' | 'pinterest' | 'telegram' | 'twitch';

export interface SocialNetworkInfo {
  key: SocialNetwork;
  label: string;
  /** What the audience is called there. */
  unit: 'followers' | 'subscribers' | 'connections';
  placeholder: string;
  counted: boolean;
  /** Column on influencer_profiles. */
  column: string;
  /** Column holding the measured count, for `counted` networks. */
  countColumn?: string;
  /** Hostnames whose links we accept, without www/m. */
  hosts: string[];
  /**
   * Shown as coming soon (owner, 2026-12-30): nobody can add or verify it. An
   * account proven before that stays on its page.
   */
  soon?: boolean;
}

const ALL_NETWORKS: SocialNetworkInfo[] = [
  { key: 'instagram', label: 'Instagram', unit: 'followers', placeholder: '@username', counted: true, column: 'instagram_handle', countColumn: 'instagram_followers', hosts: ['instagram.com'] },
  { key: 'youtube', label: 'YouTube', unit: 'subscribers', placeholder: '@channel or link', counted: true, column: 'youtube_handle', countColumn: 'youtube_subscribers', hosts: ['youtube.com'] },
  { key: 'facebook', label: 'Facebook', unit: 'followers', placeholder: 'Page name or link', counted: true, column: 'facebook_handle', countColumn: 'facebook_followers', hosts: ['facebook.com', 'fb.com'] },
  { key: 'twitter', label: 'X', unit: 'followers', placeholder: '@username', counted: true, column: 'twitter_handle', countColumn: 'twitter_followers', hosts: ['x.com', 'twitter.com'] },
  { key: 'threads', label: 'Threads', unit: 'followers', placeholder: '@username', counted: true, column: 'threads_handle', hosts: ['threads.net', 'threads.com'] },
  { key: 'linkedin', label: 'LinkedIn', unit: 'followers', placeholder: 'Profile name or link', counted: true, column: 'linkedin_handle', hosts: ['linkedin.com'], soon: true },
  { key: 'tiktok', label: 'TikTok', unit: 'followers', placeholder: '@username', counted: false, column: 'tiktok_handle', hosts: ['tiktok.com'] },
  { key: 'snapchat', label: 'Snapchat', unit: 'subscribers', placeholder: 'username', counted: false, column: 'snapchat_handle', hosts: ['snapchat.com'] },
  { key: 'pinterest', label: 'Pinterest', unit: 'followers', placeholder: 'username', counted: false, column: 'pinterest_handle', hosts: ['pinterest.com', 'in.pinterest.com', 'pin.it'] },
  { key: 'telegram', label: 'Telegram', unit: 'subscribers', placeholder: 'Channel name', counted: false, column: 'telegram_handle', hosts: ['t.me', 'telegram.me'] },
  { key: 'twitch', label: 'Twitch', unit: 'followers', placeholder: 'username', counted: false, column: 'twitch_handle', hosts: ['twitch.tv'] },
];

/**
 * Switched off (founder, 2026-12-21): nothing on our side connects to these.
 * They cannot be added and are not shown; a name saved earlier stays in the
 * database. Take one out of this set to bring it back.
 */
const SWITCHED_OFF = new Set<SocialNetwork>(['tiktok', 'snapchat', 'pinterest', 'telegram', 'twitch']);

/** Every network we show, in order, the coming ones included. */
export const SOCIAL_NETWORKS = ALL_NETWORKS.filter((n) => !SWITCHED_OFF.has(n.key));

/** What a creator can add today, plus any coming one they already have. */
export function openNetworks(have: string[] = []): SocialNetworkInfo[] {
  return SOCIAL_NETWORKS.filter((n) => !n.soon || have.includes(n.key));
}

/** Undefined for a network that is unknown or switched off. */
export function socialNetwork(key: string): SocialNetworkInfo | undefined {
  return SOCIAL_NETWORKS.find((n) => n.key === key);
}

/**
 * A pasted link or @name → the bare name we store, or null when it is neither.
 *
 * A link to a DIFFERENT site is refused rather than trimmed: pasting a YouTube
 * link into the LinkedIn box would otherwise save "youtube.com" as a name.
 */
export function normalizeSocialHandle(key: SocialNetwork, raw: string | null | undefined): string | null {
  let v = (raw ?? '').trim();
  if (!v) return null;
  const net = ALL_NETWORKS.find((n) => n.key === key)!;

  const looksLikeLink = /^https?:\/\//i.test(v) || /^[\w-]+(\.[\w-]+)+\//.test(v);
  if (looksLikeLink) {
    let url: URL;
    try {
      url = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    } catch {
      return null;
    }
    const host = url.hostname.toLowerCase().replace(/^(www|m|mobile|web)\./, '');
    if (!net.hosts.includes(host)) return null;
    let parts: string[];
    try {
      parts = url.pathname.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
    } catch {
      return null;
    }
    if (key === 'facebook' && parts[0] === 'profile.php') {
      v = url.searchParams.get('id') ?? '';
    } else if (key === 'linkedin') {
      // Company and school pages live beside people, so the kind is kept.
      if (parts[0] === 'in') v = parts[1] ?? '';
      else if (parts[0] === 'company' || parts[0] === 'school') v = parts[1] ? `${parts[0]}/${parts[1]}` : '';
      else return null;
    } else if (key === 'snapchat' && parts[0] === 'add') {
      v = parts[1] ?? '';
    } else if (key === 'telegram' && parts[0] === 's') {
      v = parts[1] ?? '';
    } else if (key === 'youtube' && ['channel', 'c', 'user'].includes(parts[0])) {
      v = parts[1] ?? '';
    } else {
      v = parts[0] ?? '';
    }
  }

  v = v.replace(/^@+/, '').trim();
  if (key === 'linkedin') {
    v = v.replace(/^in\//, '');
    return /^(?:(?:company|school)\/)?[\p{L}\p{N}][\p{L}\p{N}_%.-]{1,99}$/u.test(v) ? v : null;
  }
  return /^[\p{L}\p{N}_][\p{L}\p{N}_.-]{0,99}$/u.test(v) ? v : null;
}

/** Public link for a stored handle, or null if what is stored is not a usable name. */
export function socialProfileUrl(key: SocialNetwork, stored: string | null | undefined): string | null {
  const h = normalizeSocialHandle(key, stored);
  if (!h) return null;
  const e = h.split('/').map(encodeURIComponent).join('/');
  switch (key) {
    case 'instagram': return `https://www.instagram.com/${e}`;
    case 'youtube': return /^UC[\w-]{22}$/.test(h) ? `https://www.youtube.com/channel/${e}` : `https://www.youtube.com/@${e}`;
    case 'facebook': return `https://www.facebook.com/${e}`;
    case 'twitter': return `https://x.com/${e}`;
    case 'linkedin': return h.includes('/') ? `https://www.linkedin.com/${e}` : `https://www.linkedin.com/in/${e}`;
    case 'tiktok': return `https://www.tiktok.com/@${e}`;
    case 'snapchat': return `https://www.snapchat.com/add/${e}`;
    case 'threads': return `https://www.threads.com/@${e}`;
    case 'pinterest': return `https://www.pinterest.com/${e}`;
    case 'telegram': return `https://t.me/${e}`;
    case 'twitch': return `https://www.twitch.tv/${e}`;
  }
}

/** One connected network as get_creator_socials() returns it. */
export interface CreatorSocial {
  platform: SocialNetwork;
  handle: string;
  followers: number | null;
  /** platform = read from the network; self = typed by the creator. */
  source: 'platform' | 'self' | null;
  updated_at: string | null;
  /**
   * Proven to belong to this creator (migration 215). Public lists hold proven
   * accounts only; the creator's own list holds both.
   */
  verified?: boolean;
}

export function totalFollowers(list: Pick<CreatorSocial, 'followers'>[]): number {
  return list.reduce((n, s) => n + (s.followers ?? 0), 0);
}

/**
 * Followers across every account a creator has linked, for their OWN screens:
 * unproven accounts count here, while anything a brand sees holds proven ones only.
 * `known` fills in an account the list has no number for. Null when nothing is known.
 */
export function linkedAudience(
  list: Pick<CreatorSocial, 'platform' | 'followers'>[],
  known: Partial<Record<SocialNetwork, number | null>> = {},
): number | null {
  const by = new Map<string, number>();
  for (const [k, n] of Object.entries(known)) if (n) by.set(k, n);
  for (const s of list) if (s.followers) by.set(s.platform, s.followers);
  return by.size ? [...by.values()].reduce((a, b) => a + b, 0) : null;
}

/** Followers per network, largest first, and all of them added up. */
export interface AudienceBreakdown {
  total: number;
  networks: { platform: SocialNetwork; label: string; unit: string; followers: number }[];
}

/**
 * The one place that adds up a creator's audience for anything a brand sees. Pass
 * PROVEN accounts only. `known` fills in a network the list has no number for.
 */
export function audienceBreakdown(
  list: Pick<CreatorSocial, 'platform' | 'followers'>[],
  known: Partial<Record<SocialNetwork, number | null>> = {},
): AudienceBreakdown {
  const networks = SOCIAL_NETWORKS.flatMap((n) => {
    const followers = list.find((s) => s.platform === n.key)?.followers || known[n.key] || 0;
    return followers > 0 ? [{ platform: n.key, label: n.label, unit: n.unit, followers }] : [];
  }).sort((a, b) => b.followers - a.followers);
  return { total: networks.reduce((sum, n) => sum + n.followers, 0), networks };
}

/** "12.5K", "3.4M" (and the exact number under 1,000). */
export function shortCount(n: number): string {
  if (n < 1000) return String(n);
  const [div, unit] = n >= 999_950_000 ? [1e9, 'B'] : n >= 999_950 ? [1e6, 'M'] : [1e3, 'K'];
  return `${(n / div).toFixed(1).replace(/\.0$/, '')}${unit}`;
}

/** "12,500", "12.5K", "1.2M", "3 lakh" typed by a person → a number, or null. */
export function parseCount(raw: string): number | null {
  const m = raw.trim().toLowerCase().replace(/,/g, '').match(/^(\d+(?:\.\d+)?)\s*(k|m|l|lakhs?|cr|crores?)?$/);
  if (!m) return null;
  const mult = !m[2] ? 1 : m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : m[2].startsWith('l') ? 1e5 : 1e7;
  const n = Math.round(Number(m[1]) * mult);
  return n <= 2_000_000_000 ? n : null;
}
