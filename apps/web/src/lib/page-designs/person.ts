/**
 * What a page design needs to know about a creator, built from the public page's
 * own view. THE ONLY WAY IN: a design is drawn from this and nothing else.
 *
 * It starts from the Free projection of the view, so the paid fields (who
 * watches, contact details) are not on the object it reads, and from a view that
 * already has the creator's hidden sections removed. Every free-text line also
 * has emails and phone numbers taken out, as the bio does on today's page.
 */
import {
  LEVELS,
  cleanProfileLinks,
  levelByNumber,
  levelRange,
  networkName,
  replyBand,
  socialProfileUrl,
  type PublicLevelUp,
  type SocialNetwork,
} from '@influnet/core';
import type { DesignPerson } from '@influnet/core/page-designs';
import { extractContact, formatCount, type CreatorProfileView } from '../public-profile/creator-profile';
import { pickWork } from '../public-profile/profile-layout-view';
import { toFreeProfileView } from '../public-profile/tier-projection';

/** Page, dark and glow colours for each level, taken from its badge. */
const COLOURS: [string, string, string][] = [
  ['#C9476A', '#16060B', '#FFC2D0'], ['#0F7F75', '#03110F', '#9FF5E6'], ['#1F57D6', '#040A1C', '#A9C8FF'], ['#BE1A3A', '#17040A', '#FFB3A8'], ['#7434CF', '#0E0519', '#DDBBFF'],
  ['#D9480F', '#180702', '#FFB46B'], ['#8A6612', '#120D03', '#FFE08A'], ['#1A3FB5', '#040819', '#FFD977'], ['#0B7196', '#031018', '#A8E9FF'], ['#E8351A', '#170504', '#FFC866'],
];
const CAPS = ['The first step on Influnet', 'Brands are starting to notice', 'Thumbs stop here', 'People follow along', 'Starts it, and others copy it', 'Half a million people, and growing', 'Past 750K people', 'A million people, and growing', 'Very few creators get here', 'The highest level on Influnet'];

/** The network name as the design's logo files are named. */
const logoName = (platform: string) => (platform === 'twitter' ? 'x' : platform);

/** Emails and phone numbers out of anything a person typed. */
const scrub = (text: string | null | undefined) => {
  const said = (text ?? '').trim();
  // Its tidying up also drops commas, so it is only for text that had something taken out.
  const { contact, rest } = extractContact(said);
  return contact.length ? rest : said;
};
/** Pictures load over https only. */
const picture = (url: string | null | undefined) => (url && /^https:\/\//i.test(url) ? url : '');
const webLink = (url: string | null | undefined) => (url && /^https?:\/\//i.test(url) ? url : undefined);
const have = (n: number | null | undefined): n is number => typeof n === 'number' && n > 0;

export interface DesignExtras {
  levelUp: PublicLevelUp | null;
  /** Posts the creator chose to show first on their page. */
  featured?: string[];
}

export function designPerson(full: CreatorProfileView, { levelUp, featured = [] }: DesignExtras): DesignPerson {
  const v = toFreeProfileView(full);

  const name = scrub(v.name) || v.username || 'Creator';
  const [first = name, ...rest] = name.split(/\s+/);

  const level = levelByNumber(levelUp?.level);
  const shown = level ?? LEVELS[0];
  const [hot, dk, glow] = COLOURS[shown.level - 1];
  const reply = replyBand(levelUp?.reply_minutes);

  const reviews = v.reviews;
  const rated = reviews?.items ?? [];
  const told = rated.map((r) => ({ ...r, comment: scrub(r.comment), reviewerName: scrub(r.reviewerName) || 'A brand' })).filter((r) => r.comment);
  const best = [...told].sort((a, b) => b.rating - a.rating)[0];
  const allRated = !!reviews && rated.length === reviews.count && reviews.count > 1;
  const stars = (test: (n: number) => boolean) => rated.filter((r) => test(Math.round(r.rating))).length;

  const socials = (v.socials ?? [])
    .map((s) => ({ name: logoName(s.platform), url: socialProfileUrl(s.platform as SocialNetwork, s.handle) }))
    .filter((s): s is { name: string; url: string } => !!s.url);
  const total = v.totalAudience.total;
  const engagement = v.heroStats.find((s) => s.label === 'Engagement')?.value;

  const links = cleanProfileLinks(v.links)
    .map((l) => ({ title: scrub(l.title), words: scrub(l.description), url: l.url, image: picture(l.image) }))
    .filter((l) => l.title);
  // Their order is kept. The first link with a picture is the large card, the rest are rows.
  const big = links.findIndex((l) => l.image);
  const host = (url: string) => {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  };

  const posts = pickWork(v.showcase.filter((item) => item.kind !== 'portfolio' && picture(item.thumbUrl)), featured, 6);

  return {
    first,
    last: rest.join(' '),
    at: v.username,
    dp: picture(v.avatarUrl),
    line: v.tagline,
    city: scrub(v.location),
    reply: reply && reply !== 'More than a day' ? reply.toLowerCase() : '',
    hot, dk, glow,
    level: level?.level ?? 0,
    key: shown.key,
    name: level ? level.name : 'Your level',
    cap: level ? CAPS[level.level - 1] : 'Verify Instagram to see it',
    range: level ? `${levelRange(level)} followers` : '',
    badges: levelUp?.badges ?? [],
    verified: v.ownershipVerified,
    email: v.publicEmail ?? '',
    score: reviews?.average != null ? reviews.average.toFixed(1) : '',
    ratings: reviews?.average != null ? reviews.count : 0,
    bars: allRated ? [['5 stars', stars((n) => n === 5)], ['4 stars', stars((n) => n === 4)], ['3 or fewer', stars((n) => n <= 3)]] : [],
    said: told.length > 1 ? told.slice(0, 5).map((r) => ['', r.reviewerName, Math.round(r.rating), r.comment]) : [],
    quote: best?.comment ?? '',
    by: best ? ['', best.reviewerName, `Rated ${best.rating} out of 5`, Math.round(best.rating)] : null,
    short: have(total) ? formatCount(total) : '',
    total: have(total) ? formatCount(total) : '',
    totalSay: `people follow ${first}`,
    lines: [
      ...v.totalAudience.networks
        .filter((n) => have(n.followers))
        .slice(0, 3)
        .map((n): DesignPerson['lines'][number] => [logoName(n.platform), networkName(n.platform), formatCount(n.followers)]),
      ...(engagement ? [['', 'Engagement', engagement] as DesignPerson['lines'][number]] : []),
    ],
    asof: '',
    // Who watches is paid for on today's page, so no design shows it to anybody.
    ages: [],
    places: '',
    jobs: v.portfolio.slice(0, 5).map((w) => [
      picture(w.thumbnailUrl),
      scrub(w.brandName) || { instagram: 'On Instagram', youtube: 'On YouTube', other: 'My work' }[w.platform],
      scrub(w.title),
      [
        ...(have(w.views) ? [[formatCount(w.views), 'views'] as [string, string]] : []),
        ...(have(w.likes) ? [[formatCount(w.likes), 'likes'] as [string, string]] : []),
      ],
      w.verified ? 'done' : 'self',
      webLink(w.contentUrl),
    ]),
    reels: posts.map((p) => [
      picture(p.thumbUrl),
      p.viewsLabel ? `${p.viewsLabel} views` : p.likesLabel ? `${p.likesLabel} likes` : '',
      webLink(p.url),
    ]),
    socials: socials.map((s) => s.name),
    socialLinks: Object.fromEntries(socials.map((s) => [s.name, s.url])),
    links: links.map((l, i) => [l.image, l.title, l.words || host(l.url), i === big ? 1 : 2, l.url]),
    rates: v.priceLabel ? [['Starting from', v.priceLabel]] : [],
  };
}
