/** The signed-in creator, as a page design needs them. Read from what the app already loads. */
import { LEVELS, levelByNumber, replyBand, type LevelUp } from '@influnet/core';
import type { PortfolioItem } from '@/components/portfolio-grid';
import type { DesignPerson } from '@influnet/core/page-designs';

/** Page, dark and glow colours for each level, taken from its badge. */
const COLOURS: [string, string, string][] = [
  ['#C9476A', '#16060B', '#FFC2D0'], ['#0F7F75', '#03110F', '#9FF5E6'], ['#1F57D6', '#040A1C', '#A9C8FF'], ['#BE1A3A', '#17040A', '#FFB3A8'], ['#7434CF', '#0E0519', '#DDBBFF'],
  ['#D9480F', '#180702', '#FFB46B'], ['#8A6612', '#120D03', '#FFE08A'], ['#1A3FB5', '#040819', '#FFD977'], ['#0B7196', '#031018', '#A8E9FF'], ['#E8351A', '#170504', '#FFC866'],
];
const CAPS = ['The first step on Influnet', 'Brands are starting to notice', 'Thumbs stop here', 'People follow along', 'Starts it, and others copy it', 'Half a million people, and growing', 'Past seven lakh people', 'Ten lakh people, and growing', 'Very few creators get here', 'The highest level on Influnet'];
const RANGES = ['Under 10K followers', '10K to 25K followers', '25K to 50K followers', '50K to 1L followers', '1L to 5L followers', '5L to 7.5L followers', '7.5L to 10L followers', '10L to 30L followers', '30L to 50L followers', '50L followers and more'];

/** 14.2K, 3.6L, 1.2Cr. Rounded down, and "84L" not "84.0L". */
export function short(n: number): string {
  const cut = (v: number) => (v >= 100 ? String(Math.floor(v)) : String(Math.floor(v * 10 + 1e-9) / 10));
  if (n >= 1e7) return `${cut(n / 1e7)}Cr`;
  if (n >= 1e5) return `${cut(n / 1e5)}L`;
  if (n >= 1e3) return `${cut(n / 1e3)}K`;
  return String(Math.floor(n));
}

const day = (iso?: string | null) => (iso && !Number.isNaN(Date.parse(iso)) ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
/** A page inside the preview loads pictures from the web only. */
const picture = (u?: string | null) => (u && /^https?:\/\//.test(u) ? u : '');
const have = (n?: number | null): n is number => typeof n === 'number' && n > 0;

export interface HomeForDesign {
  profile: { name: string; location: string | null };
  public_profile: { username?: string | null; bio?: string | null; niche?: string[]; avatar_url?: string | null; instagram_handle?: string | null; youtube_handle?: string | null; instagram_followers?: number | null; total_followers?: number | null; youtube_subscribers?: number | null };
  social: { followers: number | null; engagement_rate: number | null; fetched_at?: string | null; posts?: { thumbUrl: string | null; views: number | null; likes: number | null }[] } | null;
  youtube: { subscribers: number | null; videos: { thumbUrl: string | null; views: number | null }[] } | null;
  audience: { locations: { label: string; pct: number }[]; ages: { label: string; pct: number }[] } | null;
  reviews: { count: number; average: number | null; items: { rating: number; comment: string | null; reviewerName: string }[] } | null;
}

export function personFromHome(h: HomeForDesign, level: LevelUp | null, work: PortfolioItem[]): DesignPerson {
  const pp = h.public_profile;
  const [first = 'You', ...rest] = (h.profile.name || pp.username || 'You').trim().split(/\s+/);
  const l = levelByNumber(level?.level) ?? LEVELS[0];
  const [hot, dk, glow] = COLOURS[l.level - 1];
  const ig = h.social?.followers ?? pp.instagram_followers, yt = h.youtube?.subscribers ?? pp.youtube_subscribers, all = pp.total_followers ?? ig ?? yt;
  const rated = h.reviews?.items ?? [], told = rated.filter((r) => r.comment?.trim()), best = [...told].sort((a, b) => b.rating - a.rating)[0];
  const every = !!h.reviews && rated.length === h.reviews.count && h.reviews.count > 1;
  const count = (f: (n: number) => boolean) => rated.filter((r) => f(Math.round(r.rating))).length;
  const reels: { thumbUrl: string | null; views: number | null; likes?: number | null }[] = [...(h.social?.posts ?? []), ...(h.youtube?.videos ?? [])].filter((p) => picture(p.thumbUrl)).slice(0, 5);
  const reply = replyBand(level?.progress.reply_minutes);
  return {
    first, last: rest.join(' '), at: pp.username ?? '', dp: picture(pp.avatar_url),
    line: pp.bio?.trim() || (pp.niche?.length ? pp.niche.slice(0, 3).join(', ') : ''),
    city: h.profile.location ?? '', reply: reply && reply !== 'More than a day' ? reply.toLowerCase() : '',
    hot, dk, glow, level: l.level, key: l.key, name: l.name, cap: CAPS[l.level - 1], range: RANGES[l.level - 1], badges: level?.badges.map((b) => b.key) ?? [],
    score: h.reviews?.average != null ? h.reviews.average.toFixed(1) : '', ratings: h.reviews?.average != null ? h.reviews.count : 0,
    bars: every ? [['5 stars', count((n) => n === 5)], ['4 stars', count((n) => n === 4)], ['3 or fewer', count((n) => n <= 3)]] : [],
    said: told.length > 1 ? told.slice(0, 5).map((r) => ['', r.reviewerName, Math.round(r.rating), r.comment!.trim()]) : [],
    quote: best?.comment?.trim() ?? '', by: best ? ['', best.reviewerName, `Rated ${best.rating} out of 5`, Math.round(best.rating)] : null,
    short: have(all) ? short(all) : '', total: have(all) ? all.toLocaleString('en-IN') : '', totalSay: `people follow ${first}`,
    lines: [
      ...(have(ig) ? [['instagram', 'Instagram', short(ig)] as [string, string, string]] : []),
      ...(have(yt) ? [['youtube', 'YouTube', short(yt)] as [string, string, string]] : []),
      ...(have(h.social?.engagement_rate) ? [['', 'Engagement', `${h.social!.engagement_rate}%`] as [string, string, string]] : []),
    ],
    asof: day(h.social?.fetched_at),
    ages: (h.audience?.ages ?? []).slice(0, 4).map((a) => [a.label, a.pct]), places: (h.audience?.locations ?? []).slice(0, 3).map((a) => a.label).join(', '),
    jobs: work.filter((w) => w.is_visible !== false).slice(0, 5).map((w) => [
      picture(w.thumbnail_url), w.brand_name || { instagram: 'On Instagram', youtube: 'On YouTube', other: 'My work' }[w.platform], w.title,
      [...(have(w.views) ? [[short(w.views), 'views'] as [string, string]] : []), ...(have(w.likes) ? [[short(w.likes), 'likes'] as [string, string]] : [])],
      w.verified ? 'done' : 'self',
    ]),
    reels: reels.map((p) => [picture(p.thumbUrl), have(p.views) ? `${short(p.views)} views` : have(p.likes) ? `${short(p.likes)} likes` : '']),
    socials: [...(pp.instagram_handle ? ['instagram'] : []), ...(pp.youtube_handle ? ['youtube'] : [])],
    // A link page is not built yet: their own accounts stand in for it.
    links: [
      ...(pp.instagram_handle ? [['', 'Instagram', `@${pp.instagram_handle.replace(/^@/, '')}`, 2] as DesignPerson['links'][number]] : []),
      ...(pp.youtube_handle ? [['', 'YouTube', pp.youtube_handle, 2] as DesignPerson['links'][number]] : []),
    ],
    rates: [],
  };
}
