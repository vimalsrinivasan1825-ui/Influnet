/**
 * Proving a social account is yours: the steps for each network and the reason
 * we ask, in one place so web, mobile and the server's own error messages say
 * the same thing.
 *
 * The proof is the creator's own Influnet profile link sitting somewhere only
 * the account's owner can edit. We never see a password.
 */
import { normalizeSocialHandle, socialNetwork, type SocialNetwork } from './social-networks';

export interface OwnershipGuide {
  /** Short name of the place, e.g. "Instagram links". */
  place: string;
  /** What to do there, after copying the link. */
  steps: string[];
  /** Shown when the link was not found. */
  missing: string;
  /** Opens the network where the link is added. */
  editUrl: string;
}

/** The line we suggest for a creator's bio. Every place that shows it reads this. */
export const BIO_LINE = 'No DMs - Collab via Influnet 👇';
/** The same line with their link under it: what the copy button puts on the clipboard. */
export const bioText = (link: string) => `${BIO_LINE}\n${link}`;

/**
 * Does a bio carry that line? Creators reword, so it is the two ideas that count:
 * no DMs, and Influnet (the word or the link). The link alone is not enough.
 */
export function hasBioLine(bio: string): boolean {
  // NFKC reads the fancy letters bio-font apps produce; zero-width characters
  // come along with text pasted from phones.
  const text = bio.normalize('NFKC').replace(/[\u200B-\u200F\uFEFF]/g, '');
  return /\bno[\s:-]*d\.?m\.?\W?s?\b/i.test(text) && /influnet/i.test(text);
}

const GUIDES: Partial<Record<SocialNetwork, OwnershipGuide>> = {
  instagram: {
    place: 'Instagram links',
    steps: ['Open Instagram and tap Edit profile', 'Tap Links, then Add external link', 'Paste the link only and save', 'Paste the text and link in your Bio'],
    missing: "It has to be in Links (Edit profile, then Links), not typed into the bio text. Keep the account public.",
    editUrl: 'https://www.instagram.com/accounts/edit/',
  },
  youtube: {
    place: 'YouTube channel links',
    steps: ['Open YouTube Studio and tap Customization, then Profile', 'Under Links, tap Add link', 'Paste your Influnet link and publish'],
    missing: 'Add it under Links in YouTube Studio (Customization, then Profile), or in the channel description, and publish.',
    editUrl: 'https://studio.youtube.com/',
  },
  facebook: {
    place: 'Facebook links',
    steps: ['Open your Facebook profile or Page and tap About', 'Tap Links (or Websites), then Add', 'Paste your Influnet link, set it to Public and save'],
    missing: 'Check that the link is saved under About, then Links, and that who can see it is set to Public.',
    editUrl: 'https://www.facebook.com/me/about',
  },
  twitter: {
    place: 'X profile website',
    steps: ['Open X and tap Edit profile', 'Paste your Influnet link in Website', 'Save'],
    missing: 'Put it in the Website field (Edit profile, then Website). Protected accounts cannot be checked.',
    editUrl: 'https://x.com/settings/profile',
  },
  threads: {
    place: 'Threads links or bio',
    steps: ['Open Threads, go to your profile and tap Edit profile', 'Tap Links, then Add link, or tap Bio', 'Paste your Influnet link and save'],
    missing: 'Put it in Links or in your Bio (your Threads profile, then Edit profile), and save.',
    editUrl: 'https://www.threads.com/',
  },
  linkedin: {
    place: 'LinkedIn About section',
    steps: ['Open your LinkedIn profile and edit the About section', 'Paste your Influnet link in the text and save', 'You can add it under Contact info, Website too'],
    missing: 'Put it in your About section. The Website box under Contact info often shows only to people signed in to LinkedIn, so we may not be able to read it there.',
    editUrl: 'https://www.linkedin.com/in/me/',
  },
};

/** Undefined for a network whose accounts cannot be proven. */
export function ownershipGuide(key: string): OwnershipGuide | undefined {
  return socialNetwork(key) ? GUIDES[key as SocialNetwork] : undefined;
}

/** How a claim names an account: one spelling per account, matching social_handle_key() in SQL. */
export function socialHandleKey(key: SocialNetwork, raw: string | null | undefined): string | null {
  return normalizeSocialHandle(key, raw)?.toLowerCase() ?? null;
}

export const WHY_VERIFY = {
  title: 'Why we ask for this',
  points: [
    'We never ask for your password. The link is how we know the account is yours.',
    'It protects you. Nobody else can add your account to their profile.',
    'Brands see only accounts that are proven, so they can trust your numbers.',
  ],
  /** One line, for tight places. */
  short: 'We never ask for your password. Adding your link proves the account is yours, so nobody else can use it.',
} as const;

/** Top 1, 5 or 10 percent of creators on Influnet by Instagram followers. */
export type FollowerRank = 1 | 5 | 10;

export function followerRank(value: unknown): FollowerRank | null {
  return value === 1 || value === 5 || value === 10 ? value : null;
}
export const followerRankLabel = (rank: FollowerRank) => `Top ${rank}% on Influnet`;
