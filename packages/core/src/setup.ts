/**
 * What a creator fills in after joining, and whether they are locked (migration
 * 245). SQL decides what is done and what it pays; the words are here.
 */
export type SetupKey = 'price' | 'work' | 'place' | 'about' | 'languages' | 'photo';

export interface SetupItem {
  key: SetupKey;
  done: boolean;
  /** What doing it now would pay. 0 when it was already there, or stars are off. */
  stars: number;
}

/** `removed`: asked for it back, still verified. `paused`: the verification has ended until it is back. */
export interface LinkMissing {
  state: 'removed' | 'paused';
  handle: string;
  /** Days until the verification ends; null when nothing ends. */
  days_left: number | null;
}

export interface CreatorSetup {
  /** Came through the short signup. */
  short: boolean;
  /** Cannot apply, accept or be found until Instagram is verified. */
  locked: boolean;
  verified: boolean;
  handle: string | null;
  /** The Instagram its owner verified, so this creator no longer has it. Absent on an old server. */
  lost_handle?: string | null;
  /** Days left to verify; null when they are not locked. Absent on an old server. */
  days_left?: number | null;
  /** Past that day. Told to the creator and listed in the console; nothing is deleted. */
  flagged?: boolean;
  /** Their Influnet link was taken off Instagram. Absent on an old server. */
  link?: LinkMissing | null;
  verify_stars: number;
  items: SetupItem[];
}

export interface AppCard {
  id: string;
  title: string;
  body: string;
  button: string;
  /** A web path; the app translates it. */
  link: string;
  /** A picture the app holds. Unknown ones fall back to a default. */
  art: string;
  need: string | null;
  stars: number;
  /** Only with need 'niche_design': the page design that is now theirs. */
  design?: string;
}

/** `title` asks, `short` names it in a list, `earned` is the star history. */
export const SETUP: Record<SetupKey, { title: string; short: string; why: string; earned: string }> = {
  price: { title: 'What do you charge?', short: 'Starting price', why: 'Brands see it before they ask. You can change it any time.', earned: 'Set your price' },
  work: { title: 'What do you create?', short: 'Topics and formats', why: 'Brands look for these first.', earned: 'Added your topics' },
  place: { title: 'Where are you based?', short: 'City', why: 'Many brands look for creators in their own city.', earned: 'Added your city' },
  about: { title: 'Tell brands about you', short: 'Bio', why: 'Two lines about what you make are enough.', earned: 'Wrote your bio' },
  languages: { title: 'Which languages do you speak?', short: 'Languages', why: 'It helps brands find the right voice for their work.', earned: 'Added your languages' },
  photo: { title: 'Add your photo', short: 'Photo', why: 'Profiles with a face feel real to brands.', earned: 'Added your photo' },
};

/** The pop-up and the verify screen, when the link is gone. */
export function linkMissingWords(link: LinkMissing): { title: string; body: string; deadline: string | null; button: string } {
  if (link.state === 'paused') {
    return {
      title: 'Put your link back',
      body: 'Your Influnet link is not on your Instagram, so your verification is on hold. Add it again and your badge and your page come straight back.',
      deadline: null,
      button: 'Add my link',
    };
  }
  const d = link.days_left;
  return {
    title: 'Your link is missing',
    body: 'Your Influnet link was on your Instagram, but it has been removed. Add it again so brands can find your page and see you at your best.',
    deadline: d == null ? null : d === 0 ? 'Today is the last day to keep your verification' : `${d} ${d === 1 ? 'day' : 'days'} left to keep your verification`,
    button: 'Add my link',
  };
}

/** One line about the deadline, or null when there is none to speak of. */
export function verifyDeadline(s: Pick<CreatorSetup, 'locked' | 'days_left' | 'flagged' | 'link'> | null): string | null {
  if (!s?.locked || s.link) return null;
  if (s.flagged) return 'Your account is flagged until you verify';
  if (s.days_left == null) return null;
  return s.days_left === 0 ? 'Today is the last day' : `${s.days_left} ${s.days_left === 1 ? 'day' : 'days'} left to verify`;
}

export const SETUP_KEYS = Object.keys(SETUP) as SetupKey[];
export const isSetupKey = (v: unknown): v is SetupKey => typeof v === 'string' && Object.hasOwn(SETUP, v);
export const setupStarReason = (item?: string) => (isSetupKey(item) ? SETUP[item].earned : 'Filled in your profile');

/** Same rule as creator_setup_items in SQL. */
export const MIN_BIO = 20;

export const LOCKED_MESSAGE = 'Verify your Instagram first. Then you can apply, answer requests and be found by brands.';
