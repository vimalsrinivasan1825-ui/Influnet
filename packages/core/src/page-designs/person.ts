/** What a public page design needs to know about a creator. Empty means "leave that part out". */
import type { BadgeKey } from '../level-up';
import { NICHE_DESIGN_KEYS } from './niches';

/** The general designs: two free, the others paid for with stars (migration 255). */
export const STAR_DESIGN_KEYS = ['studio', 'cover', 'bento', 'night', 'post', 'story', 'gallery', 'spotlight'] as const;
/** Every design there is. The keys match the `page_designs` table (migrations 255 and 299). */
export const DESIGN_KEYS = [...STAR_DESIGN_KEYS, ...NICHE_DESIGN_KEYS] as const;
export type StarDesignKind = (typeof STAR_DESIGN_KEYS)[number];
export type DesignKind = (typeof DESIGN_KEYS)[number];

export interface DesignPerson {
  first: string; last: string; at: string;
  /** Profile photo. Empty: their first letter. */
  dp: string;
  /** Larger pictures, for the few who have them. */
  big?: string; tall?: string; cut?: string;
  line: string; city?: string; reply?: string;
  hot: string; dk: string; glow: string;
  /** 0 when they have no level yet: nothing about a level is drawn on the public page. */
  level: number; key: string; name: string; cap: string; range: string; badges: BadgeKey[];
  /** Their Instagram is proven theirs: the blue tick beside the name. */
  verified?: boolean;
  /** The email they chose to show, or nothing. */
  email?: string;
  score: string; ratings: number; bars: [label: string, n: number][];
  said: [picture: string, brand: string, stars: number, words: string][];
  quote: string; by: [picture: string, brand: string, rated: string, stars: number] | null;
  short: string; total: string; totalSay: string; lines: [network: string, label: string, value: string][]; asof: string;
  ages: [label: string, percent: number][]; places: string;
  jobs: [picture: string, brand: string, title: string, results: [value: string, label: string][], proof: 'done' | 'yes' | 'self', url?: string][];
  reels: [picture: string, views: string, url?: string][];
  socials: string[];
  /** Where each account in `socials` lives. */
  socialLinks?: Record<string, string>;
  /** The number is the size: 1 big card, 2 row, none half. */
  links: [picture: string, title: string, words: string, size?: number, url?: string][];
  rates: [what: string, price: string][];
}
