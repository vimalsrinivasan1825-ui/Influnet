/**
 * Level Up: the creator's level, stars and badges (migration 216).
 *
 * The database decides everything here — who is on which level, which stars were
 * earned, which badges are held. This file holds the names, the words and the
 * arithmetic for drawing it, shared by web and mobile so the two can never
 * disagree about where a level starts.
 *
 * `LEVELS[].floor` must equal creator_level_floors() in the newest migration
 * that defines it; tests/unit/level-up.test.ts compares them.
 *
 * Not to be confused with creator-level.ts (Nano … Mega), an audience-size label
 * inside the public profile view.
 */

import { setupStarReason } from './setup';

export interface Level {
  level: number;
  key: string;
  name: string;
  /** Followers this level starts at. */
  floor: number;
  /** One line for the level's own screen. */
  line: string;
  /** The celebration headline. Written out: "You're a On the Radar" is why. */
  you: string;
  /** Pale and strong tints from the badge's own colours, for the card behind it. */
  tint: [string, string];
}

export const LEVELS: Level[] = [
  { level: 1, key: 'debut', name: 'Debut', floor: 0, line: 'Everyone you admire started right here.', you: "This is your Debut", tint: ['#FDF1F3', '#E79AAB'] },
  { level: 2, key: 'on_the_radar', name: 'On the Radar', floor: 10_000, line: 'Brands are starting to notice you.', you: "You're On the Radar", tint: ['#E9F7F5', '#35A79C'] },
  { level: 3, key: 'scroll_stopper', name: 'Scroll Stopper', floor: 25_000, line: 'Thumbs stop when you show up.', you: "You're a Scroll Stopper", tint: ['#ECF2FE', '#2F6BE4'] },
  { level: 4, key: 'crowd_puller', name: 'Crowd Puller', floor: 50_000, line: 'Where you go, people follow.', you: "You're a Crowd Puller", tint: ['#FDEEF0', '#C8213F'] },
  { level: 5, key: 'trendsetter', name: 'Trendsetter', floor: 100_000, line: 'You start it. Others copy it.', you: "You're a Trendsetter", tint: ['#F4EEFD', '#8447D6'] },
  { level: 6, key: 'blaze', name: 'Blaze', floor: 500_000, line: 'Half a million people, and spreading.', you: "You're on Blaze", tint: ['#FEF1E8', '#EA5B1A'] },
  { level: 7, key: 'vip', name: 'VIP', floor: 750_000, line: 'The rope opens for you.', you: "You're a VIP", tint: ['#F5F2EA', '#A8842F'] },
  { level: 8, key: 'superstar', name: 'Superstar', floor: 1_000_000, line: 'A million people know your name.', you: "You're a Superstar", tint: ['#EBF0FD', '#1F4AC2'] },
  { level: 9, key: 'titan', name: 'Titan', floor: 3_000_000, line: 'Very few creators ever stand here.', you: "You're a Titan", tint: ['#E9F5FA', '#1B8FB8'] },
  { level: 10, key: 'goat', name: 'GOAT', floor: 5_000_000, line: 'There is no level above you.', you: "You're the GOAT", tint: ['#FCF3E2', '#C98A12'] },
];

export function levelByNumber(n: number | null | undefined): Level | null {
  return LEVELS.find((l) => l.level === n) ?? null;
}

/** Same rule as creator_level_for() in the database. */
export function levelForFollowers(followers: number): Level {
  const n = Math.max(0, followers || 0);
  return [...LEVELS].reverse().find((l) => n >= l.floor)!;
}

export interface LevelProgress {
  next: Level | null;
  /** 0 to 1 through the current level; 1 at the top. */
  fraction: number;
  /** Followers still needed for the next level. */
  toGo: number;
}

export function levelProgress(level: number, followers: number): LevelProgress {
  const here = levelByNumber(level) ?? LEVELS[0];
  const next = levelByNumber(here.level + 1);
  if (!next) return { next: null, fraction: 1, toGo: 0 };
  return {
    next,
    fraction: Math.min(1, Math.max(0, (followers - here.floor) / (next.floor - here.floor))),
    toGo: Math.max(0, next.floor - followers),
  };
}

/** "Under 10K", "10K to 25K", "5M and more". */
export function levelRange(l: Level): string {
  const next = levelByNumber(l.level + 1);
  if (!next) return `${levelCount(l.floor)} and more`;
  return l.floor === 0 ? `Under ${levelCount(next.floor)}` : `${levelCount(l.floor)} to ${levelCount(next.floor)}`;
}

/**
 * 18.4K, 100K, 1.2M. Rounded DOWN: "10K" beside a level that starts at 10K must
 * never be shown to somebody who is at 9,996.
 */
export function levelCount(n: number): string {
  const cut = (v: number) => {
    const t = Math.floor(v * 10 + 1e-9) / 10;
    return Number.isInteger(t) || t >= 100 ? String(Math.floor(t)) : t.toFixed(1);
  };
  if (n >= 1_000_000) return `${cut(n / 1_000_000)}M`;
  if (n >= 1_000) return `${cut(n / 1_000)}K`;
  return String(Math.max(0, Math.floor(n || 0)));
}

/** "6.6K more" must be enough to get there, so this one rounds UP. */
export function levelCountUp(n: number): string {
  if (n >= 1_000_000) return levelCount(Math.ceil(n / 100_000) * 100_000);
  if (n >= 1_000) return levelCount(Math.ceil(n / 100) * 100);
  return String(Math.max(0, Math.ceil(n || 0)));
}

// ── Badges ───────────────────────────────────────────────────────────────────

export const BADGE_KEYS = ['verified', 'fast_replier', 'first_collab', 'top_rated', 'everywhere', 'portfolio_pro'] as const;
export type BadgeKey = (typeof BADGE_KEYS)[number];

export interface BadgeInfo {
  key: BadgeKey;
  name: string;
  /** What the badge is for, said to somebody who does not have it yet. */
  about: string;
  /** The rule, said to somebody who does not have it yet. */
  how: string;
  /** What it says about them once they do. */
  earned: string;
  tint: [string, string];
}

export const BADGES: BadgeInfo[] = [
  { key: 'verified', name: 'Verified creator', about: 'Shows brands that this Instagram belongs to you.', how: 'Verify that your Instagram is yours.', earned: 'You proved this Instagram belongs to you, so brands know who they are talking to.', tint: ['#EAF2FE', '#2563EB'] },
  { key: 'fast_replier', name: 'Fast replier', about: "Shows brands they won't be left waiting for an answer.", how: 'Usually answer brands within 1 hour, over at least 5 requests.', earned: 'You usually answer brands within the hour. They notice.', tint: ['#FEF6DF', '#D99A06'] },
  { key: 'first_collab', name: 'First collab', about: 'Marks the first project you finish with a brand here.', how: 'Finish your first project with a brand on Influnet.', earned: 'Your first project on Influnet is finished. The first of many.', tint: ['#FDEEF1', '#D65A7A'] },
  { key: 'top_rated', name: 'Top rated', about: 'Shows brands that others liked working with you.', how: 'Get rated 4.5 or more, on average, by at least 3 brands.', earned: 'Brands who worked with you rate you 4.5 or more.', tint: ['#F3EDFD', '#7C3AED'] },
  { key: 'everywhere', name: 'Everywhere', about: 'Shows brands you are active in more than one place.', how: 'Verify 3 of your social accounts.', earned: 'You have proven three or more social accounts are yours.', tint: ['#E8F6EE', '#0F9F6E'] },
  { key: 'portfolio_pro', name: 'Portfolio pro', about: 'Shows brands plenty of your work before they write to you.', how: 'Show 5 pieces of work in your portfolio.', earned: 'Five or more pieces of work, ready for any brand to see.', tint: ['#FEF0EA', '#E8683F'] },
];

export const badgeInfo = (key: string): BadgeInfo | null => BADGES.find((b) => b.key === key) ?? null;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "25 Dec 2026", as the day was in India. Null when there is no date. Written
 *  by hand because not every phone's engine can format in a named time zone. */
export function earnedDay(iso: string | null | undefined): string | null {
  const at = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(at)) return null;
  const d = new Date(at + 330 * 60_000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** The day this level was first reached, or null when it was never recorded. */
export const levelDay = (l: Pick<LevelUp, 'level_dates'>, level: number): string | null =>
  earnedDay(l.level_dates?.find((d) => d.level === level)?.reached_at);

// ── Reply time ───────────────────────────────────────────────────────────────

/** "Within 1 hour". Null when there is too little to judge by. */
export function replyBand(minutes: number | null | undefined): string | null {
  if (minutes == null) return null;
  if (minutes <= 60) return 'Within 1 hour';
  if (minutes <= 300) return 'Within 5 hours';
  if (minutes <= 720) return 'Within 12 hours';
  if (minutes <= 1440) return 'Within a day';
  return 'More than a day';
}

// ── What the server sends ────────────────────────────────────────────────────

export type StarAction = 'open' | 'reply' | 'verify' | 'portfolio' | 'rated' | 'setup';

export interface StarRow {
  id: number;
  action: StarAction;
  points: number;
  detail: { brand?: string; minutes?: number; platform?: string; title?: string; rating?: number; item?: string };
  earned_at?: string;
  revoked_at?: string | null;
}

export interface LevelUpAccount {
  platform: string;
  handle: string;
  followers: number | null;
  counts_for_level: boolean;
}

/** GET /api/level-up, POST /api/level-up/check-in → `{ enabled, levelUp }`. */
export interface LevelUp {
  /** Null until at least one Instagram, YouTube, Facebook or X account is proven. */
  level: number | null;
  followers: number;
  accounts: LevelUpAccount[];
  stars: {
    total: number;
    this_month: number;
    replies_this_month: number;
    opened_today: boolean;
    works: number;
    verified: string[];
  };
  week: { day: string; opened: boolean }[];
  badges: { key: BadgeKey; earned_at: string; new: boolean }[];
  /** When each level was first reached (migration 228). Absent from an older
   *  server or a saved copy, and a level that was jumped over has no date. */
  level_dates?: { level: number; reached_at: string }[];
  progress: {
    requests: number;
    reply_minutes: number | null;
    finished: number;
    rating: number | null;
    rating_count: number;
    rating_brands: number;
    proven: number;
    instagram: boolean;
    works: number;
  };
  celebrated_level: number;
  /** Stars paid by this very request. */
  new_stars: StarRow[];
}

/** What a brand sees of a creator: `levelUp` on a profile and on each applicant. */
export interface PublicLevelUp {
  level: number | null;
  badges: BadgeKey[];
  rating: number | null;
  rating_count: number;
  reply_minutes: number | null;
}

const NETWORK: Record<string, string> = { instagram: 'Instagram', youtube: 'YouTube', facebook: 'Facebook', twitter: 'X', threads: 'Threads', linkedin: 'LinkedIn' };
export const networkName = (p: string | undefined) => (p && NETWORK[p]) || 'account';

/** Why a star was given, as the creator reads it. */
export function starReason(s: Pick<StarRow, 'action' | 'detail'>): string {
  const d = s.detail ?? {};
  switch (s.action) {
    case 'open': return 'Opened the app';
    case 'reply': return d.brand ? `Replied to ${d.brand}` : 'Replied to a brand';
    case 'verify': return `Verified your ${networkName(d.platform)}`;
    case 'portfolio': return 'Added work to your portfolio';
    case 'setup': return d.item === 'brand_invite' ? `Joined after ${d.brand ?? 'a brand'} invited you` : setupStarReason(d.item);
    case 'rated': return d.brand ? `${d.brand} rated you ${d.rating} out of 5` : 'Rated by a brand';
  }
}

export interface EarnRow {
  action: StarAction;
  title: string;
  /** One line for the list. */
  detail: string;
  /** Up close: what to do, and what it gives. */
  about: string;
  /** "+5", "+1 each". */
  points: string;
  /** Used up, so there is nothing left to do here (for now). */
  done: boolean;
  /** "3 of 5 added". */
  status: string | null;
  /** How much of it is used, where it has an end. */
  used?: { done: number; of: number };
  /** Where doing it better gives more. */
  tiers?: { label: string; stars: number }[];
}

export const REPLIES_PAID_A_MONTH = 30;
export const WORKS_PAID = 5;
/** The networks a creator can prove today. */
export const VERIFIABLE = ['instagram', 'youtube', 'facebook', 'twitter', 'threads'];

/** The six ways to earn, with where this creator stands on each. */
export function earnRows(l: LevelUp): EarnRow[] {
  const ig = l.stars.verified.includes('instagram');
  const others = l.stars.verified.filter((p) => p !== 'instagram' && VERIFIABLE.includes(p)).length;
  const otherMax = VERIFIABLE.length - 1;
  const replies = l.stars.replies_this_month;
  const works = Math.min(l.stars.works, WORKS_PAID);
  return [
    {
      action: 'open', title: 'Open the app', detail: 'Once a day', points: '+1',
      about: 'Come back each day. Your star is added by itself.',
      done: l.stars.opened_today, status: l.stars.opened_today ? 'Collected today' : null,
      used: { done: l.week.filter((d) => d.opened).length, of: l.week.length },
    },
    {
      action: 'reply', title: 'Reply to a brand', detail: 'Faster replies give more', points: 'Up to +5',
      about: 'A polite no counts the same as a yes. One reply per brand a day.',
      done: replies >= REPLIES_PAID_A_MONTH, status: `${Math.min(replies, REPLIES_PAID_A_MONTH)} of ${REPLIES_PAID_A_MONTH} this month`,
      used: { done: Math.min(replies, REPLIES_PAID_A_MONTH), of: REPLIES_PAID_A_MONTH },
      tiers: [{ label: 'Within 1 hour', stars: 5 }, { label: 'Within 5 hours', stars: 3 }, { label: 'Within 12 hours', stars: 1 }],
    },
    {
      action: 'verify', title: 'Verify your Instagram', detail: 'Once', points: '+10',
      about: 'Prove the account is yours. It also counts towards your level.',
      done: ig, status: ig ? 'Done' : null, used: { done: ig ? 1 : 0, of: 1 },
    },
    {
      action: 'verify', title: 'Verify another account', detail: 'YouTube, Facebook, X or Threads', points: '+10 each',
      about: 'YouTube, Facebook, X or Threads. Each one gives you 10 stars.',
      done: others >= otherMax, status: `${others} of ${otherMax} verified`, used: { done: others, of: otherMax },
    },
    {
      action: 'portfolio', title: 'Add portfolio work', detail: 'Your first five pieces', points: '+1 each',
      about: 'Show brands what you can do. Your first five pieces give a star each.',
      done: l.stars.works >= WORKS_PAID, status: `${works} of ${WORKS_PAID} added`, used: { done: works, of: WORKS_PAID },
    },
    {
      action: 'rated', title: 'Get rated by a brand', detail: 'After a finished project', points: 'Up to +10',
      about: 'Finish a project and the brand can rate you. Their first rating counts.',
      done: false, status: null,
      tiers: [{ label: '5 out of 5', stars: 10 }, { label: '4 out of 5', stars: 8 }, { label: '3 out of 5', stars: 6 }],
    },
  ];
}

/** One line on the easiest stars left. Verifying is left out: Home asks for that by itself. */
export function nextStarTip(l: LevelUp): string {
  if (l.stars.works < WORKS_PAID) return 'Add portfolio work for +1 each';
  if (l.stars.replies_this_month < REPLIES_PAID_A_MONTH) return 'Reply within 1 hour for +5';
  return 'Get rated by a brand, up to +10';
}

/** How far a creator is from a badge they do not have. */
export function badgeProgress(key: BadgeKey, p: LevelUp['progress']): { done: number; of: number; label: string } {
  const step = (done: number, of: number, what: string) => ({ done: Math.min(done, of), of, label: `${Math.min(done, of)} of ${of} ${what}` });
  switch (key) {
    case 'verified': return { done: p.instagram ? 1 : 0, of: 1, label: p.instagram ? 'Instagram verified' : 'Instagram not verified yet' };
    case 'fast_replier':
      if (p.requests >= 5) return { done: 4, of: 5, label: `You usually reply ${(replyBand(p.reply_minutes) ?? '').toLowerCase()}` };
      return step(p.requests, 5, 'requests');
    case 'first_collab': return step(p.finished, 1, 'finished');
    case 'top_rated':
      if (p.rating_brands >= 3) return { done: 2, of: 3, label: `You are at ${p.rating} out of 5` };
      return step(p.rating_brands, 3, 'brands');
    case 'everywhere': return step(p.proven, 3, 'verified');
    case 'portfolio_pro': return step(p.works, 5, 'pieces');
  }
}

/**
 * What to celebrate now, one thing at a time, biggest first. `welcome` is the
 * first time a creator meets their level; it is not a level-up.
 */
export type Celebration =
  | { kind: 'welcome'; level: number; badges: BadgeKey[] }
  | { kind: 'level'; level: number; badges: BadgeKey[] }
  | { kind: 'badge'; badges: BadgeKey[] };

export function nextCelebration(l: LevelUp | null | undefined): Celebration | null {
  if (!l) return null;
  const fresh = BADGE_KEYS.filter((k) => l.badges.some((b) => b.key === k && b.new));
  if (l.level && l.level > l.celebrated_level) {
    // The first meeting already shows the badges they hold; do not follow it
    // with a parade of six more screens.
    return l.celebrated_level === 0 ? { kind: 'welcome', level: l.level, badges: fresh } : { kind: 'level', level: l.level, badges: [] };
  }
  if (!l.level) return null;
  return fresh.length ? { kind: 'badge', badges: fresh } : null;
}

/** Has today's star already popped on this phone? Days are YYYY-MM-DD in India. */
export const openCardDue = (lastShown: string | null, today: string): boolean => lastShown !== today;

/** Behind the star, wherever it is shown up close. */
export const STAR_TINT: [string, string] = ['#FEF6DF', '#D99A06'];

export const STARS_NOTE = 'Stars have no cash value today. Rewards for them may come later.';

/**
 * Days in a row the app was opened, counted back from today. Before today's star
 * arrives the count runs from yesterday, so a streak never reads as broken in
 * the second before the app has checked in. `week` holds seven days, so 7 means
 * "seven or more".
 */
export function starStreak(week: LevelUp['week']): number {
  const days = week.map((d) => d.opened);
  if (days.length && !days[days.length - 1]) days.pop();
  let n = 0;
  while (n < days.length && days[days.length - 1 - n]) n++;
  return n;
}
