/**
 * How a business came to Influnet (migration 306). Most open a creator's page from
 * Instagram, and the creator used to be forgotten on the way into the app. So the link
 * says who it was, an Android install carries it through Google Play, and where neither
 * can (an iPhone install) the app asks.
 */
import { PLAY_STORE_URL } from './app-rating';

export const BRAND_SOURCES = [
  { key: 'creator', label: "A creator's link" },
  { key: 'ad', label: 'An ad' },
  { key: 'friend', label: 'Someone told me' },
  { key: 'search', label: 'Google search' },
  { key: 'other', label: 'Something else' },
] as const;
export type BrandSourceKey = (typeof BRAND_SOURCES)[number]['key'];

/** How we know: their link, the store install, the website's signup, or they told us. */
export type BrandSourceVia = 'link' | 'install' | 'website' | 'asked';

/** GET and POST /api/brand-source. */
export interface BrandSource {
  /** Null until they answered or a link told us. */
  source: BrandSourceKey | null;
  creator: { user_id: string; username: string; name: string; avatar_url: string | null } | null;
  /** They already sent this creator a request. */
  sent: boolean;
  /** Their latest request to anybody: the checklist on Home goes on from it. */
  request?: { to: string; status: string } | null;
  /** POST only: nobody here by that Instagram name, and it can be invited. */
  invite?: { handle: string } | null;
  /** POST only: the name is right, but they have not verified their Instagram yet. */
  not_ready?: boolean;
}

const USERNAME = /^[a-z0-9_]{3,30}$/;
const clean = (v: string | null | undefined) => {
  const u = (v ?? '').trim().toLowerCase();
  return USERNAME.test(u) ? u : null;
};

/** Opens the app on this creator (apps/mobile/app/work-with/[username].tsx). */
export const appLink = (username: string) => `influnet://work-with/${username}`;

/** Google Play hands `referrer` to the app on its first start. */
export const playStoreLink = (username?: string | null) =>
  clean(username) ? `${PLAY_STORE_URL}&referrer=${encodeURIComponent(`creator=${clean(username)}`)}` : PLAY_STORE_URL;

/** One address for Android: the app when it is installed, Google Play when it is not. */
export function androidLink(username?: string | null): string {
  const u = clean(username);
  return `intent://${u ? `work-with/${u}` : ''}#Intent;scheme=influnet;package=com.influnet.app;S.browser_fallback_url=${encodeURIComponent(playStoreLink(u))};end`;
}

/** The creator in what Google Play handed over, or null for an ordinary install. */
export function creatorFromInstall(referrer: string | null | undefined): string | null {
  if (!referrer) return null;
  let text = referrer;
  // Some phones hand it over still encoded.
  try { if (!text.includes('=')) text = decodeURIComponent(text); } catch { return null; }
  return clean(new URLSearchParams(text).get('creator'));
}

export const SOURCE_TEXT = {
  ask: 'Which creator brought you here?',
  askNote: 'Paste their link, or type their username or Instagram name. Then send them your request.',
  other: 'I came another way',
  known: (name: string) => `Send your request to ${name}`,
  knownNote: 'Say what you need. When they accept, you can chat and start the project. No need to wait for verification.',
  send: 'Send a request',
  page: 'See their page',
  someoneElse: 'It was someone else',
  notReady: 'This creator is on Influnet but has not verified their Instagram yet. Ask them to open Influnet and finish it. Then you can send your request.',
  missing: 'We could not find that creator. Check the spelling, or type their Instagram name.',
} as const;

/** "How it works", the same story from each side. Pictures belong to the screens. */
export const HOW_IT_WORKS = {
  creator: [
    { key: 'link', title: 'A brand opens your link', body: 'From your Instagram bio, your social media, or a message you sent them.' },
    { key: 'request', title: 'They send you a request', body: 'They see your page, join Influnet and tell you what they need.' },
    { key: 'chat', title: 'You accept and chat', body: 'Saying yes opens a chat, where you agree the work and the price.' },
    { key: 'project', title: 'The chat becomes a project', body: 'Share your draft, get it approved, and see every step in one place.' },
    { key: 'paid', title: 'You get paid', body: 'The advance and the final payment are both tracked in the project.' },
    { key: 'better', title: 'Your page gets better', body: 'Finished work and ratings show on it, so the next brand trusts you faster.' },
  ],
  brand: [
    { key: 'link', title: 'Open a creator you like', body: 'Tap the Influnet link in their bio, or search their exact username or Instagram name here.' },
    { key: 'request', title: 'Send a request', body: 'Say what you need, when, and your budget. You can do this before you are verified.' },
    { key: 'chat', title: 'They accept and you chat', body: 'Agree the work and the price together.' },
    { key: 'project', title: 'Start the project', body: 'Check the draft, ask for changes and approve it, all in one place.' },
    { key: 'paid', title: 'Pay step by step', body: 'An advance to start, and the rest when you approve.' },
  ],
} as const;
