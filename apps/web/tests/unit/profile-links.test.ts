import { describe, expect, it } from 'vitest';
import { ProfileUpdateSchema, cleanProfileLinks, profileLinkProblem } from '@influnet/core';

const at = (url: string) => profileLinkProblem({ title: 'My shop', url });

describe('profile links', () => {
  it('takes ordinary web addresses, with or without https', () => {
    for (const url of ['https://myshop.in', 'myshop.in/sale?x=1', 'http://blog.example.co.in/a#b', 'https://open.spotify.com/show/1']) {
      expect(at(url), url).toBeNull();
    }
    expect(cleanProfileLinks([{ title: ' My shop ', url: 'myshop.in' }])).toEqual([{ title: 'My shop', url: 'https://myshop.in' }]);
  });

  it('refuses anything that could run code or mislead', () => {
    for (const url of ['javascript:alert(1)', 'data:text/html,x', ' JAVASCRIPT:alert(1)', 'https://good.com@bad.com', 'https://good.com\\@bad.com', 'https://localhost', 'https://10.0.0.1', 'hello', 'https://a b.com']) {
      expect(at(url), url).not.toBeNull();
    }
  });

  it('sends social accounts to where they are verified, and keeps contact links off the page', () => {
    expect(at('https://www.instagram.com/someone')).toMatch(/Social accounts/);
    expect(at('https://m.youtube.com/@someone')).toMatch(/Social accounts/);
    expect(at('https://wa.me/919999999999')).toMatch(/Chat links/);
    expect(at('https://api.whatsapp.com/send?phone=1')).toMatch(/Chat links/);
    expect(at('mailto:a@b.com')).not.toBeNull();
    // Only the site itself, not names that end the same way.
    expect(at('https://notx.com')).toBeNull();
  });

  it('shows only what is safe, whatever is stored', () => {
    expect(cleanProfileLinks([{ title: 'ok', url: 'https://ok.in' }, { title: 'x', url: 'javascript:1' }, null, 'https://a.in', { url: 'https://b.in' }])).toHaveLength(1);
    expect(cleanProfileLinks({ title: 'x' })).toEqual([]);
    expect(cleanProfileLinks(Array.from({ length: 30 }, () => ({ title: 'ok', url: 'https://ok.in' })))).toHaveLength(10);
  });

  it('keeps a description and a picture we host, and drops any other picture', () => {
    const image = 'https://res.cloudinary.com/demo/image/upload/v1/influnet/profile-photos/a.jpg';
    const link = { title: 'My shop', url: 'https://myshop.in', description: 'Handmade bags', image };
    expect(cleanProfileLinks([link])).toEqual([link]);
    expect(ProfileUpdateSchema.parse({ profile_links: [link] }).profile_links).toEqual([link]);
    for (const bad of ['https://evil.in/a.jpg', 'http://res.cloudinary.com/demo/image/upload/a.jpg', 'https://res.cloudinary.com.evil.in/demo/image/upload/a.jpg', 'https://res.cloudinary.com/demo/image/fetch/https://evil.in/a.jpg', `${image}" onerror="x`, 'javascript:1']) {
      expect(cleanProfileLinks([{ ...link, image: bad }])[0].image, bad).toBeUndefined();
      expect(profileLinkProblem({ ...link, image: bad }), bad).not.toBeNull();
    }
    expect(profileLinkProblem({ ...link, description: 'x'.repeat(121) })).toMatch(/120/);
  });

  it('is checked by the profile update', () => {
    expect(ProfileUpdateSchema.safeParse({ profile_links: [{ title: 'a', url: 'javascript:1' }] }).success).toBe(false);
    expect(ProfileUpdateSchema.parse({ profile_links: [{ title: 'a', url: 'a.in' }] }).profile_links).toEqual([{ title: 'a', url: 'https://a.in' }]);
  });
});
