/**
 * Extra links on a creator's public page: a shop, a blog, a podcast, a course.
 *
 * Two kinds are refused. Social accounts have their own section, where the
 * creator proves the account is theirs. Chat, phone and email links are contact
 * details, which the public page does not hand out.
 */
export interface ProfileLink {
  title: string;
  url: string;
  /** One line under the name. */
  description?: string;
  /** A picture we host: uploaded by the creator, or copied from the page. */
  image?: string;
}

export const MAX_PROFILE_LINKS = 10;
export const MAX_PROFILE_LINK_TITLE = 60;
export const MAX_PROFILE_LINK_DESCRIPTION = 120;
const MAX_URL = 500;

const SOCIAL_HOSTS = [
  'instagram.com', 'youtube.com', 'youtu.be', 'facebook.com', 'fb.com', 'x.com', 'twitter.com', 'linkedin.com',
  'tiktok.com', 'snapchat.com', 'threads.net', 'threads.com', 'pinterest.com', 'pin.it', 'twitch.tv',
];
const CHAT_HOSTS = ['wa.me', 'wa.link', 'whatsapp.com', 't.me', 'telegram.me', 'm.me', 'signal.me', 'discord.gg'];

const onHost = (host: string, list: string[]) => list.some((h) => host === h || host.endsWith(`.${h}`));

/**
 * Our picture host only. A picture on any other site would tell that site who
 * opens the creator's page, and could be swapped after we saw it.
 */
const LINK_IMAGE = /^https:\/\/res\.cloudinary\.com\/[\w-]+\/image\/upload\/[\w\-./,%]+$/;

/** "myshop.in/sale" → "https://myshop.in/sale". */
export function normalizeProfileLinkUrl(raw: string): string {
  const v = raw.trim();
  return !v || /^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`;
}

/** What is wrong with a link, in words for the person typing it, or null. */
export function profileLinkProblem(link: ProfileLink): string | null {
  if (!link.title.trim()) return 'Give the link a name.';
  if (link.title.trim().length > MAX_PROFILE_LINK_TITLE) return `Keep the name under ${MAX_PROFILE_LINK_TITLE} letters.`;
  const url = normalizeProfileLinkUrl(link.url);
  // Not new URL(): React Native's does not read a hostname reliably. A link with
  // a user part ("https://good.com@bad.com") is refused, since it misleads.
  const host = /^https?:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z][a-z0-9-]+)(?::\d+)?(?:[/?#][^\s\\]*)?$/i.exec(url)?.[1]?.toLowerCase();
  if (!host || url.length > MAX_URL) return 'Enter a full web address, like https://myshop.in.';
  if (onHost(host, SOCIAL_HOSTS)) return 'Add social accounts under Social accounts, so they can be verified.';
  if (onHost(host, CHAT_HOSTS)) return 'Chat links cannot go on your page. Brands reach you with a request.';
  if ((link.description ?? '').trim().length > MAX_PROFILE_LINK_DESCRIPTION) return `Keep the description under ${MAX_PROFILE_LINK_DESCRIPTION} letters.`;
  if (link.image && !LINK_IMAGE.test(link.image)) return 'Upload the picture again.';
  return null;
}

/**
 * Only the links that are safe to show. The column can be written without our
 * API, so the public page runs this on whatever is stored.
 */
export function cleanProfileLinks(raw: unknown): ProfileLink[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((l): l is ProfileLink => !!l && typeof l.title === 'string' && typeof l.url === 'string')
    // A bad description or picture is dropped; the link itself still shows.
    .map((l) => ({
      title: l.title.trim(),
      url: normalizeProfileLinkUrl(l.url),
      ...(typeof l.description === 'string' && l.description.trim() ? { description: l.description.trim().slice(0, MAX_PROFILE_LINK_DESCRIPTION) } : {}),
      ...(typeof l.image === 'string' && LINK_IMAGE.test(l.image) ? { image: l.image } : {}),
    }))
    .filter((l) => profileLinkProblem(l) === null)
    .slice(0, MAX_PROFILE_LINKS);
}
