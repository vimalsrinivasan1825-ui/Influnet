import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';

/**
 * Which page a visitor gets. With no design (the switch off, or none chosen)
 * it is today's page, given exactly what it was given before; anything wrong
 * with a design is today's page too.
 */

const h = vi.hoisted(() => ({
  pageDesign: null as string | null,
  avatar: 'https://pics.example/a.jpg' as string | null,
  breakDrawing: false,
  rpc: vi.fn(),
}));

vi.mock('@/lib/public-profile/load-public-creator', () => ({
  sharedPublicCreator: async () => ({ userId: 'u1', name: 'Mira Sen', username: 'mira', avatarUrl: h.avatar, bio: 'Hello', instagramFollowers: 5000 }),
  sharedUsernameTaken: async () => true,
  sharedPublicCreatorExtras: async () => ({
    instagram: null, youtube: null, reviews: null, portfolio: [], visibility: {}, layout: { sections: {}, featured: [], heroPost: null, closingNote: null },
    socials: [], collaborationStats: null, autoCollaborations: [], ownerIsPro: false, levelUp: null, pageDesign: h.pageDesign,
  }),
}));
vi.mock('@/app/[username]/creator-profile', () => ({
  metadataFor: () => ({}),
  signedOutCta: () => ({ ctaHref: '/signup?next=x', ctaLabel: 'Send a request' }),
}));
vi.mock('@/components/public-profile/editorial/editorial-profile', () => ({ default: function Today() { return null; } }));
vi.mock('@/components/public-profile/design/design-profile', () => ({ default: function Design() { return null; } }));
vi.mock('@/components/public-profile/design/art', () => ({ DESIGN_ART: { level: () => '/l.webp', social: () => '/s.webp', logo: '/logo.webp' } }));
vi.mock('@/components/public-profile/visit-beacon', () => ({ ProfileVisitBeacon: function Beacon() { return null; } }));
vi.mock('@/app/public-profile/[username]/sign-in-first', () => ({ SignInFirst: () => null }));
vi.mock('@/lib/observability', () => ({ captureException: vi.fn() }));
vi.mock('@/lib/service-client', () => ({ serviceRoleClient: () => ({ rpc: h.rpc }) }));
vi.mock('@/lib/page-designs/person', async (original) => {
  const real = await original<typeof import('@/lib/page-designs/person')>();
  return {
    designPerson: (...args: Parameters<typeof real.designPerson>) => {
      if (h.breakDrawing) throw new Error('broken');
      return real.designPerson(...args);
    },
  };
});

import Page from '@/app/public-profile/[username]/page';
import { publicDesign } from '@/lib/page-designs/server';

async function shown(): Promise<ReactElement<Record<string, any>>> {
  const tree = (await Page({ params: Promise.resolve({ username: 'mira' }) })) as ReactElement<{ children: ReactElement<Record<string, any>>[] }>;
  return tree.props.children[0];
}
const nameOf = (el: ReactElement) => (el.type as { name: string }).name;

beforeEach(() => {
  h.pageDesign = null;
  h.avatar = 'https://pics.example/a.jpg';
  h.breakDrawing = false;
  h.rpc.mockReset();
});

describe('the signed-out public page', () => {
  it('is today’s page when there is no design, with the same things in it', async () => {
    const el = await shown();
    expect(nameOf(el)).toBe('Today');
    expect(Object.keys(el.props).sort()).toEqual(
      ['collaborationStats', 'ctaHref', 'ctaLabel', 'data', 'embedded', 'isOwner', 'isPro', 'layout', 'levelUp', 'startCustomizing'],
    );
    expect(el.props.ctaLabel).toBe('Send a request');
  });

  it('is the design when one is chosen', async () => {
    h.pageDesign = 'studio';
    const el = await shown();
    expect(nameOf(el)).toBe('Design');
    expect(el.props.design).toBe('studio');
    expect(el.props.html).toContain('<b>Work with me</b>');
    expect(el.props.username).toBe('mira');
  });

  it.each([
    ['a design the website cannot draw', () => { h.pageDesign = 'story'; }],
    ['an unknown design', () => { h.pageDesign = 'nope'; }],
    ['no profile photo', () => { h.pageDesign = 'cover'; h.avatar = null; }],
    ['drawing failing', () => { h.pageDesign = 'studio'; h.breakDrawing = true; }],
  ])('falls back to today’s page for %s', async (_, arrange) => {
    arrange();
    expect(nameOf(await shown())).toBe('Today');
  });
});

describe('reading the chosen design', () => {
  it('asks the database for this creator and hands back its answer', async () => {
    h.rpc.mockResolvedValue({ data: 'cover', error: null });
    expect(await publicDesign('u1')).toBe('cover');
    expect(h.rpc).toHaveBeenCalledWith('page_design_public', { p_user: 'u1' });
  });

  it('is today’s page when the database fails', async () => {
    h.rpc.mockResolvedValue({ data: null, error: { message: 'no such function' } });
    expect(await publicDesign('u1')).toBeNull();
    h.rpc.mockRejectedValue(new Error('offline'));
    expect(await publicDesign('u1')).toBeNull();
  });
});
