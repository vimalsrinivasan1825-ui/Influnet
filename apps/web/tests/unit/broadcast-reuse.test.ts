import { describe, expect, it } from 'vitest';
import { shownPictures } from '@/lib/broadcast-pictures';
import { formFromBroadcast, onlyPerson, sameAudience } from '@/lib/broadcast-reuse';

const presets = [
  { key: 'person', audience: { role: 'both', user_ids: [] } },
  { key: 'few', audience: { role: 'influencer', works_below: 3 } },
];
const sent = {
  status: 'sent', name: 'n', kind: 'announcement', title: 'Get Ready!', body: 'b', image_url: 'https://x/y.jpg',
  deep_link: '/dashboard/profile', cta_label: 'Go', channels: ['push', 'in_app'], in_app_style: 'banner',
  audience: { works_below: 3, role: 'influencer' }, group_size: 20, group_minutes: 60, frequency: 'weekly',
  send_at: '2099-01-01T10:00:00Z', time_ist: '18:30:00', by_weekday: [3],
};

describe('using a broadcast again', () => {
  it('keeps the words, picture, screen, channels and groups', () => {
    expect(formFromBroadcast(sent, presets)).toMatchObject({
      title: 'Get Ready!', body: 'b', image_url: 'https://x/y.jpg', deep_link: '/dashboard/profile', cta_label: 'Go',
      channels: ['push', 'in_app'], grouped: true, group_size: 20, group_minutes: 60, preset: 'few',
    });
  });
  it('never starts a second repeat, or reuses an old time', () => {
    expect(formFromBroadcast(sent, presets)).toMatchObject({ frequency: 'once', send_at: '' });
  });
  it('sends at night only when that draft says so', () => {
    const night = { ...sent, respect_quiet_hours: false };
    expect(formFromBroadcast({ ...night, status: 'draft' }, presets).at_night).toBe(true);
    expect(formFromBroadcast(night, presets).at_night).toBe(false);
    expect(formFromBroadcast({ ...sent, status: 'draft' }, presets).at_night).toBe(false);
  });
  it('keeps the schedule of a draft', () => {
    const f = formFromBroadcast({ ...sent, status: 'draft' }, presets);
    expect(f).toMatchObject({ frequency: 'weekly', time_ist: '18:30', by_weekday: [3] });
    expect(new Date(f.send_at).toISOString()).toBe('2099-01-01T10:00:00.000Z');
  });
  it('knows one person, and never widens an audience it does not recognise', () => {
    expect(onlyPerson({ role: 'both', user_ids: ['a'] })).toBe('a');
    expect(formFromBroadcast({ ...sent, audience: { user_ids: ['a'] } }, presets).preset).toBe('person');
    expect(formFromBroadcast({ ...sent, audience: { cities: ['Chennai'] } }, presets).preset).toBe('same');
    expect(formFromBroadcast({ ...sent, audience: { user_ids: [] } }, presets).preset).toBe('same');
    expect(sameAudience({ role: 'both' }, { role: 'influencer' })).toBe(false);
  });
});

describe('three pictures', () => {
  const all = { icon_url: 'i', image_url: 'w', in_app_image_url: 'a' };
  it('sends the wide one, or the small one when the wide one is off', () => {
    expect(shownPictures(all)).toEqual({ push: 'w', pushIsWide: true, smallUnused: true, inApp: 'a' });
    expect(shownPictures({ ...all, show_banner: false })).toMatchObject({ push: 'i', pushIsWide: false });
    expect(shownPictures({ ...all, show_banner: false, show_icon: false, show_in_app_image: false })).toMatchObject({ push: null, inApp: null });
  });
  it('keeps every picture and switch when a broadcast is used again', () => {
    expect(formFromBroadcast({ ...sent, ...all, show_banner: false }, presets)).toMatchObject({ ...all, show_banner: false, show_icon: true, in_app_style: 'modal' });
  });
});
