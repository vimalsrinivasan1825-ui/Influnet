/**
 * A few creators who fit what a business can pay (migration 309). The choosing is done in
 * the database; here is what both apps say, and which topics fit which industry.
 */
import { NICHES } from './constants';

type Topic = (typeof NICHES)[number];

/** `main`: creators of this industry. `near`: their followers would buy it too. Best first. */
const TOPICS: Record<string, { main: Topic[]; near: Topic[] }> = {
  'Fashion & Apparel': { main: ['Fashion & Beauty'], near: ['Lifestyle', 'Travel'] },
  'Beauty & Personal Care': { main: ['Fashion & Beauty'], near: ['Lifestyle', 'Fitness & Health'] },
  'Food & Beverage': { main: ['Food & Cooking'], near: ['Lifestyle', 'Travel', 'Entertainment'] },
  Technology: { main: ['Tech & Gadgets'], near: ['Gaming', 'Business', 'Education'] },
  'Healthcare & Wellness': { main: ['Fitness & Health'], near: ['Lifestyle', 'Parenting', 'Sports'] },
  Finance: { main: ['Finance'], near: ['Business', 'Education'] },
  Education: { main: ['Education'], near: ['Business', 'Parenting', 'Tech & Gadgets'] },
  'Travel & Hospitality': { main: ['Travel'], near: ['Food & Cooking', 'Lifestyle'] },
  'Home & Lifestyle': { main: ['Home Decor', 'Lifestyle'], near: ['Parenting', 'Art & Design'] },
  Automotive: { main: ['Tech & Gadgets', 'Travel'], near: ['Sports', 'Lifestyle'] },
  'Entertainment & Media': { main: ['Entertainment', 'Comedy', 'Music'], near: ['Gaming', 'Lifestyle'] },
  'Sports & Fitness': { main: ['Sports', 'Fitness & Health'], near: ['Lifestyle'] },
  'Real Estate': { main: ['Home Decor', 'Business', 'Finance'], near: ['Lifestyle'] },
};

/** Topics to look for. What the business chose itself counts before its industry. Empty: any topic. */
export function topicsForBrand(industry: string | null | undefined, chosen?: unknown): { main: string[]; near: string[] } {
  const own = Array.isArray(chosen) ? chosen.filter((c): c is string => (NICHES as readonly string[]).includes(c)) : [];
  const by = TOPICS[industry ?? ''] ?? { main: [], near: [] };
  if (!own.length) return by;
  return { main: own, near: [...by.main, ...by.near].filter((n) => !own.includes(n)) };
}

export interface PayRange { min: number | null; max: number | null }

/** Half of our creators ask ₹2,000 or less and one in twenty more than ₹10,000, so the steps are small. */
export const PAY_RANGES: readonly PayRange[] = [
  { min: null, max: 1_000 },
  { min: 1_000, max: 3_000 },
  { min: 3_000, max: 5_000 },
  { min: 5_000, max: 10_000 },
  { min: 10_000, max: null },
];
export const PAY_LIMITS = { least: 100, most: 10_000_000 } as const;

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
export const samePay = (a: PayRange | null | undefined, b: PayRange) => !!a && a.min === b.min && a.max === b.max;
export function payLabel({ min, max }: PayRange): string {
  if (min && max) return `${rupees(min)} – ${rupees(max)}`;
  return max ? `Up to ${rupees(max)}` : `${rupees(min ?? 0)} or more`;
}

export interface SuggestedCreator {
  user_id: string;
  username: string;
  name: string;
  avatar_url: string | null;
  price: number;
  followers: number;
  /** The topic that made them fit. Null when the industry says nothing. */
  topic: string | null;
  same_place: boolean;
  /** Asks a little more than the budget, and is open to talk about it. */
  over: boolean;
}

/** GET, POST and DELETE /api/creator-suggestions. */
export interface CreatorSuggestions {
  /** Null until they said what they can pay. */
  budget: PayRange | null;
  creators: SuggestedCreator[];
}

/** The one line that says why this creator. */
export function whySuggested(c: Pick<SuggestedCreator, 'topic' | 'same_place' | 'over'>): string {
  if (c.over) return 'Open to your price';
  if (c.same_place) return 'From your state';
  return c.topic ?? 'In your budget';
}

export const SUGGEST_TEXT = {
  title: 'Suggested for you',
  ask: 'What can you pay one creator?',
  askNote: 'We show you up to 6 creators who fit. They do not see your amount.',
  own: 'Or type your highest amount',
  show: 'Show creators',
  request: 'Send request',
  from: (price: number) => `From ${rupees(price)}`,
  none: 'Nobody new to show right now',
  noneNote: 'Try another amount, or look again in a few days.',
  again: 'Change budget',
} as const;
