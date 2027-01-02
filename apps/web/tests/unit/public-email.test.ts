import { describe, expect, it } from 'vitest';
import { ProfileUpdateSchema, suggestPublicEmail } from '@influnet/core';
import { NICHE_DESIGN_KEYS, STAR_DESIGN_KEYS } from '@influnet/core/page-designs';
import { drawDesign } from '@/lib/page-designs/draw';
import { buildCreatorProfileView } from '@/lib/public-profile/creator-profile';
import { toFreeProfileView } from '@/lib/public-profile/tier-projection';

const ART = { level: (k: string) => `/l/${k}`, social: (n: string) => `/s/${n}`, object: (n: string) => `/o/${n}`, logo: '/logo.png' };
const view = (publicEmail: string | null) => {
  const v = buildCreatorProfileView({ name: 'Asha Rao', username: 'asha', bio: 'Food. old@asha.in', avatarUrl: 'https://x.test/a.jpg' } as any, { useMock: false });
  v.publicEmail = publicEmail;
  return v;
};
const draw = (kind: string, email: string | null, embedded = false) =>
  drawDesign(kind, view(email), { art: ART, levelUp: null, ctaHref: '/signup', ctaLabel: 'Send a request', embedded })?.html ?? '';

describe('the email a creator chose to show', () => {
  it('reaches every visitor, and the one in the bio still does not', () => {
    const free = toFreeProfileView(view('hi@asha.in'));
    expect(free.publicEmail).toBe('hi@asha.in');
    expect(JSON.stringify(free)).not.toContain('old@asha.in');
    expect(toFreeProfileView(view(null)).publicEmail).toBeNull();
  });
  it('is on every page design, in the app too, and on none while hidden', () => {
    for (const kind of [...STAR_DESIGN_KEYS, ...NICHE_DESIGN_KEYS]) {
      const html = draw(kind, 'hi@asha.in');
      if (!html) continue;
      expect(html.match(/href="mailto:hi@asha\.in"/g), kind).toHaveLength(1);
      expect(draw(kind, 'hi@asha.in', true), kind).toContain('mailto:hi@asha.in');
      expect(draw(kind, null), kind).not.toContain('mailto:');
    }
    expect(draw('studio', 'hi@asha.in')).not.toBe('');
  });
  it('only takes an address, and null hides it', () => {
    const read = (public_email: unknown) => ProfileUpdateSchema.safeParse({ public_email });
    expect(read(' hi@asha.in ').data?.public_email).toBe('hi@asha.in');
    expect(read(null).data?.public_email).toBeNull();
    for (const bad of ['', 'asha', 'a@b', '"><b>@a.in', 'a@b.in?bcc=x@y.in']) expect(read(bad).success, bad).toBe(false);
  });
  it('fills in the one from the bio first', () => {
    expect(suggestPublicEmail('Collabs: work@asha.in', 'login@x.in')).toBe('work@asha.in');
    expect(suggestPublicEmail('📩work@asha.in. Chennai', null)).toBe('work@asha.in');
    const began = Date.now();
    expect(suggestPublicEmail('%'.repeat(200_000), 'login@x.in')).toBe('login@x.in');
    expect(Date.now() - began).toBeLessThan(500);
    expect(suggestPublicEmail('No email', 'login@x.in')).toBe('login@x.in');
    expect(suggestPublicEmail(null, null)).toBe('');
  });
});
