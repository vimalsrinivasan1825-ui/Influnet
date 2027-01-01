import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { NICHES, type PublicLevelUp } from '@influnet/core';
import { DESIGN_KEYS, NICHE_DESIGNS, STAR_DESIGN_KEYS, renderDesign, type DesignKind } from '@influnet/core/page-designs';
import { NICHE_CSS } from '@/components/public-profile/design/niche-css';
import type { RawPublicProfile } from '@/lib/public-profile/creator-profile';
import { creatorView } from '@/lib/public-profile/creator-view';
import type { PublicCreatorExtras } from '@/lib/public-profile/load-public-creator';
import { designPerson } from '@/lib/page-designs/person';

/**
 * A design is a public page. Whatever today's page keeps from a visitor, a
 * design must keep too, and whatever a creator types must stay text.
 */

const ART = { level: (k: string) => `/art/lv-${k}.webp`, social: (n: string) => `/art/so-${n}.webp`, logo: '/art/logo.webp' };
const LIVE = { href: '/signup?next=%2Fx&a=1', label: 'Work with me', end: true, endLabel: 'Work with them' };

const profile = (over: Partial<RawPublicProfile> = {}): RawPublicProfile => ({
  userId: 'u1',
  name: 'Aanya Rao',
  username: 'aanya_rao',
  avatarUrl: 'https://pics.example/aanya.jpg',
  bio: 'Fashion stories. Bookings: asha@brandmail.com or +91 98765 43210',
  city: 'Mumbai',
  ownershipVerified: true,
  instagramFollowers: 92400,
  instagramHandle: 'aanya',
  audienceDemographics: { locations: { Zzyzxpur: 61 }, ages: { AgeMarkerQq: 47 }, genders: { GenderMarkerQq: 70 } },
  links: [
    { title: 'My shop', url: 'https://shop.example/a', description: 'Write to deals@brandmail.com', image: 'https://cdn.example/x.jpg' },
    { title: 'Blog', url: 'https://blog.example' },
  ],
  pricingMin: 5000,
  ...over,
});

const extras = (over: Partial<PublicCreatorExtras> = {}): PublicCreatorExtras =>
  ({
    instagram: {
      followerCount: 92400, postsCount: 10, avgViews: 4000, engagementRate: 4.8, isVerified: true, profilePicUrl: null, fetchedAt: null,
      posts: [{ url: 'https://www.instagram.com/reel/POSTMARK1/', thumbUrl: 'https://cdn.example/post-thumb-marker.jpg', caption: 'Call 9876543210', views: 1200, likes: 30, type: 'Video' }],
    },
    youtube: null,
    reviews: { count: 2, average: 4.5, items: [
      { rating: 5, comment: 'Great. Reach them on 98765 43210', reviewerName: 'Brewlane' },
      { rating: 4, comment: 'On time', reviewerName: 'Tonewave' },
    ] },
    portfolio: [{ id: 'p1', source: 'manual', verified: false, title: 'WorkMarkerQq, mail asha@brandmail.com', brandName: 'Petalwork', description: null, platform: 'other', contentUrl: 'https://work.example/1', thumbnailUrl: 'https://cdn.example/work.jpg', views: 62000, likes: null, happenedAt: null }],
    visibility: {},
    socials: [{ platform: 'instagram', handle: 'aanya', followers: 92400, source: 'platform', updated_at: null, verified: true }],
    autoCollaborations: [],
    ...over,
  }) as unknown as PublicCreatorExtras;

const LEVEL: PublicLevelUp = { level: 4, badges: ['verified'], rating: 4.5, rating_count: 2, reply_minutes: 200 };

function person(raw = profile(), more = extras(), levelUp: PublicLevelUp | null = LEVEL) {
  return designPerson(creatorView(raw, more, { origin: 'https://influnet.io', useMock: false }), { levelUp });
}

/** Every design, as the public page and as the app's preview draw it. */
function everyPage(p = person()): [string, string][] {
  return DESIGN_KEYS.flatMap((k): [string, string][] => [
    [`${k} live`, renderDesign(k, p, ART, { live: LIVE })],
    [`${k} preview`, renderDesign(k, p, ART)],
  ]);
}

const livePage = (p = person(), kind: DesignKind = 'studio') => renderDesign(kind, p, ART, { live: LIVE });

describe('page designs keep what today’s page keeps from a visitor', () => {
  it('prints no email or phone number from the bio, a link, a review or work', () => {
    for (const [name, html] of everyPage()) {
      expect(html, name).not.toMatch(/brandmail\.com|98765|43210/);
    }
    expect(livePage()).toContain('Fashion stories.');
  });

  it('leaves ordinary words, commas and all, as they were typed', () => {
    const p = person(profile(), extras({ reviews: { count: 1, average: 5, items: [{ rating: 5, comment: 'Clear, quick, and on time', reviewerName: 'Brewlane' }] } as never }));
    expect(livePage(p)).toContain('Clear, quick, and on time');
  });

  it('never prints who watches, even when the creator filled it in', () => {
    const data = JSON.stringify(person());
    expect(data).not.toMatch(/Zzyzxpur|AgeMarkerQq|GenderMarkerQq/i);
    for (const [name, html] of everyPage()) expect(html, name).not.toMatch(/Zzyzxpur|AgeMarkerQq|GenderMarkerQq|Who watches/i);
  });

  it('leaves out posts and portfolio the creator switched off', () => {
    const shown = livePage();
    expect(shown).toContain('post-thumb-marker');
    expect(shown).toContain('WorkMarkerQq');
    const p = person(profile(), extras({ visibility: { instagram_posts: false, youtube_videos: false, portfolio: false } }));
    for (const [name, html] of everyPage(p)) expect(html, name).not.toMatch(/post-thumb-marker|POSTMARK1|WorkMarkerQq|work\.example/);
  });
});

describe('page designs keep creator text as text', () => {
  const nasty = '@logo @lv/goat @so/x \u0001logo <script>alert(1)</script> "quoted" & done';

  it('escapes scripts and quotes, and never turns text into a picture address', () => {
    const p = person(profile({ bio: nasty, name: 'Logo "Fan" <b>', username: 'logo_x', links: [{ title: nasty.slice(0, 50), url: 'https://a.example/?q="><script>' }] }));
    const clean = person(profile({ bio: 'x', name: 'Logo Fan', username: 'logo_x', links: [{ title: 'x', url: 'https://a.example' }] }));
    for (const kind of DESIGN_KEYS) {
      const html = renderDesign(kind, p, ART, { live: LIVE });
      expect(html, kind).not.toContain('<script>');
      expect(html, kind).not.toContain('<b>"');
      const logos = (h: string) => h.split(ART.logo).length;
      expect(logos(html), kind).toBe(logos(renderDesign(kind, clean, ART, { live: LIVE })));
      expect(html, kind).not.toMatch(/\u0001/);
    }
    expect(livePage(p)).toContain('@logo @lv/goat');
  });

  it('splits names by whole letter, so A&B and Tamil or Hindi names hold', () => {
    const amp = livePage(person(profile({ name: 'A&B Studio' })), 'spotlight');
    expect(amp).toContain('<i style="--i:1">&amp;</i>');
    for (const name of ['கார்த்திகா செல்வி', 'प्रिया शर्मा', '👩🏽‍🎤 Mira']) {
      const p = person(profile({ name, avatarUrl: null }), extras({ instagram: null }));
      const html = livePage(p, 'spotlight');
      expect(html, name).not.toMatch(/<i style="--i:\d+">[\p{M}\u200d]/u);
      const first = [...new Intl.Segmenter().segment(name)][0].segment;
      expect(livePage(p), name).toContain(encodeURIComponent(first));
      expect(livePage(p), name).toContain(name.split(' ')[0]);
    }
  });

  it('drops links that are not web addresses and pictures that are not https', () => {
    const p = person(
      profile({ avatarUrl: 'http://pics.example/plain.jpg', links: [{ title: 'Bad', url: 'javascript:alert(1)' }, { title: 'Pic', url: 'https://ok.example', image: 'javascript:alert(2)' }] }),
      extras({ portfolio: [{ ...extras().portfolio[0], contentUrl: 'javascript:alert(3)', thumbnailUrl: 'data:text/html,hi' }] }),
    );
    for (const [name, html] of everyPage(p)) expect(html, name).not.toMatch(/javascript:|plain\.jpg|data:text\/html/);
    const bad = renderDesign('studio', p, ART, { live: { ...LIVE, href: 'javascript:alert(4)' } });
    expect(bad).not.toContain('javascript:');
    expect(renderDesign('studio', p, ART, { live: { ...LIVE, href: '//evil.example' } })).not.toContain('evil.example');
  });
});

describe('the live page', () => {
  it('has real links for the request, own links, accounts and work', () => {
    const html = livePage();
    expect(html).toContain('<a class="p" href="/signup?next=%2Fx&amp;a=1"><b>Work with me</b></a>');
    expect(html).toContain('href="https://shop.example/a" target="_blank" rel="noopener noreferrer nofollow ugc" data-count="website"');
    expect(html).toContain('href="https://www.instagram.com/aanya"');
    expect(html).toContain('href="https://work.example/1"');
    expect(html).toContain('href="https://www.instagram.com/reel/POSTMARK1/"');
    expect(html).not.toContain('data-go');
    expect(html).not.toContain('Media kit');
    // Everything is readable before any script runs.
    expect(html).not.toMatch(/data-pane="[a-z]+" hidden/);
  });

  it('shows the accounts when there are no links of their own', () => {
    const html = livePage(person(profile({ links: [] })));
    expect(html).not.toContain('data-tabs');
    expect(html).toContain('href="https://www.instagram.com/aanya"');
  });

  it('has no top bar or request button inside the app', () => {
    const html = renderDesign('studio', person(), ART, { live: { ...LIVE, embedded: true } });
    expect(html).not.toContain('class="nav"');
    expect(html).not.toContain('signup');
  });

  it('counts ratings as ratings', () => {
    const html = livePage();
    expect(html).toContain('2 ratings');
    expect(html).not.toMatch(/2 brands|Only a brand/);
  });

  it('says nothing about a level when there is none, and copes with an almost empty profile', () => {
    const p = person(
      { userId: 'u2', name: 'Mira', username: 'mira' },
      extras({ instagram: null, reviews: null, portfolio: [], socials: [] }),
      null,
    );
    expect(p.level).toBe(0);
    for (const kind of ['studio', 'cover'] as const) {
      const html = renderDesign(kind, p, ART, { live: LIVE });
      expect(html).toContain('Mira');
      expect(html).not.toMatch(/Debut|Under 10K|Level \d|lv-star|data-tabs/);
    }
  });

  it('can preview every design for a creator with almost nothing on their page', () => {
    const p = person({ userId: 'u2', name: 'Mira', username: 'mira' }, extras({ instagram: null, reviews: null, portfolio: [], socials: [] }), null);
    for (const kind of DESIGN_KEYS) expect(renderDesign(kind, p, ART), kind).toContain('Mira');
  });

  it('writes numbers the way today’s page does', () => {
    expect(livePage()).toContain('92K');
    expect(person(profile({ instagramFollowers: 1_240_000 }), extras({ socials: [], instagram: null })).short).toBe('1.2M');
  });

  it('holds a very long name', () => {
    expect(livePage(person(profile({ name: 'Venkatanarasimharajuvaripeta' })), 'cover')).toContain('Venkatanarasimharajuvaripeta');
  });
});

const migration = (file: string) => readFileSync(path.join(__dirname, '../../../../supabase/migrations', file), 'utf8');

describe('the price list', () => {
  it('holds exactly the designs the code can draw', () => {
    const sql = migration('255_page_designs.sql');
    const rows = sql.slice(sql.indexOf('INSERT INTO public.page_designs '), sql.indexOf('ON CONFLICT (key) DO NOTHING'));
    const keys = [...rows.matchAll(/\('([a-z]+)',/g)].map((m) => m[1]);
    expect(keys.sort()).toEqual([...STAR_DESIGN_KEYS].sort());
  });
});

describe('the designs that go with a topic', () => {
  const sql = migration('299_niche_designs.sql');

  it('are one for each topic a creator can choose, in the code and in the database', () => {
    expect(NICHE_DESIGNS.map((d) => d.niche).sort()).toEqual([...NICHES].sort());
    const rows = sql.slice(sql.indexOf('INSERT INTO public.page_designs '), sql.indexOf('ON CONFLICT (key) DO NOTHING'));
    const pairs = [...rows.matchAll(/\(\d+, '([a-z]+)', '([^']+)'\)/g)].map((m) => `${m[1]}=${m[2]}`);
    expect(pairs.sort()).toEqual(NICHE_DESIGNS.map((d) => `${d.key}=${d.niche}`).sort());
  });

  it('each have their own styles, packed for the website and the app', () => {
    const app = readFileSync(path.join(__dirname, '../../../mobile/lib/page-designs/runtime.ts'), 'utf8');
    for (const { key } of NICHE_DESIGNS) {
      expect(NICHE_CSS[key], key).toContain(`.ipd .n-${key}`);
      expect(app, key).toContain(`.n-${key} `);
    }
  });

  it('have a picture for every object they draw', () => {
    for (const { key } of NICHE_DESIGNS) {
      const asked: string[] = [];
      renderDesign(key, person(), { ...ART, object: (n) => { asked.push(n); return n; } });
      for (const name of asked) expect(existsSync(path.join(__dirname, '../../public/page-designs', `${name}.webp`)), `${key}: ${name}`).toBe(true);
    }
  });

  it('give a name of wide letters more room than a narrow one of the same length', () => {
    const room = (key: (typeof NICHE_DESIGNS)[number]['key'], first: string, last: string) => Number(/<h1 style="--c:([\d.]+)/.exec(renderDesign(key, { ...person(), first, last, verified: false, badges: [] }, ART, { live: LIVE }))?.[1]);
    for (const { key } of NICHE_DESIGNS) {
      if (key === 'parenting') continue; // wooden blocks, all one width
      expect(room(key, 'Mamma', 'Li'), key).toBeGreaterThan(room(key, 'Lilli', 'Li') * 1.3);
      expect(room(key, 'José', 'Li'), key).toBe(room(key, 'Jose', 'Li'));
    }
  });

  it('use no class name that is also one of the website’s own styles', () => {
    // `ring` drew a white square around a page: Tailwind has a utility of that name.
    const taken = /^(ring|border|shadow|outline|blur|filter|transition|container|static|fixed|absolute|relative|sticky|block|inline|flex|grid|table|hidden|visible|truncate|underline|uppercase|italic|transform|resize|rounded|grow|shrink|invert|sepia|grayscale)$/;
    for (const { key } of NICHE_DESIGNS) {
      const html = renderDesign(key, person(), ART, { live: LIVE });
      const used = [...html.matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/));
      expect(used.filter((c) => taken.test(c)), key).toEqual([]);
    }
  });

  it('cannot be had for 0 stars', () => {
    const get = sql.slice(sql.indexOf('FUNCTION public.page_design_get'));
    expect(get.slice(0, get.indexOf('$$;'))).toContain('d.niche IS NOT NULL');
  });
});
