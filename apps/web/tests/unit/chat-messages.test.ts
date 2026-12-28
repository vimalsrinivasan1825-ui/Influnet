import { beforeAll, describe, expect, it } from 'vitest';

/** The app's chat rules: what is kept, what is sent, what is a link. */
// Variables, so the web type check does not follow them into the mobile app.
const MESSAGES = '../../../mobile/lib/chat-messages';
const LINKS = '../../../mobile/lib/message-links';
const at = (min: number) => new Date(Date.parse('2026-12-27T08:00:00Z') + min * 60_000).toISOString();
const msg = (id: string, min: number, more = {}) => ({ id, body: id, sender_user_id: 'u', created_at: at(min), deleted: false, attachments: [], reactions: [], quoted: null, ...more });

let m: any;
let links: any;
beforeAll(async () => {
  m = await import(/* @vite-ignore */ MESSAGES);
  links = await import(/* @vite-ignore */ LINKS);
});
const ids = (list: any[]) => list.map((x) => x.id);

describe('the server page laid over what is on screen', () => {
  it('keeps older messages the page reaches back to', () => {
    expect(ids(m.withLatestPage([msg('a', 1), msg('b', 2)], [msg('b', 2), msg('c', 3)]))).toEqual(['a', 'b', 'c']);
  });
  it('drops them when messages are missing in between', () => {
    expect(ids(m.withLatestPage([msg('a', 1)], [msg('x', 50), msg('y', 51)]))).toEqual(['x', 'y']);
  });
  it('drops one that was deleted inside the page', () => {
    expect(ids(m.withLatestPage([msg('a', 1), msg('gone', 2), msg('c', 3)], [msg('a', 1), msg('c', 3)]))).toEqual(['a', 'c']);
  });
  it('never loses a message that is still being sent, nor doubles one that arrived', () => {
    const waiting = msg('w', 0, { status: 'sending' });
    expect(ids(m.withLatestPage([msg('a', 1), waiting], [msg('a', 1)]))).toEqual(['a', 'w']);
    expect(m.withLatestPage([msg('a', 1), waiting], [msg('a', 1), msg('w', 2)])).toHaveLength(2);
    expect(ids(m.withLatestPage([waiting], []))).toEqual(['w']);
  });
});

describe('the whole thread', () => {
  it('shows a mirrored message once', () => {
    expect(ids(m.mergeMessages([msg('old', 0), msg('mirror', 10)], [msg('live', 10)]))).toEqual(['old', 'live']);
  });
  it('keeps the history when only unsent messages are live, and puts them last', () => {
    expect(ids(m.mergeMessages([msg('old', 5)], [msg('w', 1, { status: 'sending' })]))).toEqual(['old', 'w']);
  });
});

describe('attachments from Stream', () => {
  const one = (a: object) => m.fromStream({ id: '1', user: { id: 'u' }, created_at: at(0), attachments: [a] }).attachments[0];
  it('tells a link card from a photo', () => {
    expect(one({ type: 'image', image_url: 'p.png', og_scrape_url: 'https://a.in', title: 'A' })).toMatchObject({ type: 'link', link_url: 'https://a.in' });
    expect(one({ type: 'image', image_url: 'p.png' })).toEqual({ type: 'image', image_url: 'p.png' });
  });
  it('shows a video from the web as something to open', () => {
    expect(one({ type: 'video', asset_url: 'v.mp4' })).toMatchObject({ type: 'file', asset_url: 'v.mp4', title: 'Video' });
  });
});

describe('links', () => {
  const hrefs = (s: string) => links.textParts(s).filter((p: any) => p.href).map((p: any) => p.href);
  it('finds them without the full stop after', () => {
    expect(links.textParts('See https://a.in/x?y=1. Ok')).toEqual([{ text: 'See ' }, { text: 'https://a.in/x?y=1', href: 'https://a.in/x?y=1' }, { text: '. Ok' }]);
  });
  it('opens www and bare addresses as https', () => {
    expect(hrefs('www.influnet.io and instagram.com/me')).toEqual(['https://www.influnet.io', 'https://instagram.com/me']);
  });
  it('never makes anything else openable', () => {
    expect(hrefs('javascript:alert(1) file:///etc/passwd 12.30 v1.2')).toEqual([]);
  });
  it('gives back every character', () => {
    const s = 'a www.b.in\n\nc@d.in 👍 http://e.in';
    expect(links.textParts(s).map((p: any) => p.text).join('')).toBe(s);
  });
});

describe('an older message shown from our own table', () => {
  it('finds the real one by who, what and when', () => {
    const real = msg('stream-1', 1, { body: 'hello' });
    expect(m.twinOf(msg('uuid', 1.2, { body: 'hello' }), [real])).toBe(real);
  });
  it('never picks someone else, other words, or the same words on another day', () => {
    const live = [msg('1', 1, { body: 'ok', sender_user_id: 'x' }), msg('2', 1, { body: 'okay' }), msg('3', 900, { body: 'ok' })];
    expect(m.twinOf(msg('uuid', 1, { body: 'ok' }), live)).toBeNull();
  });
  it('reads back the words of a reply Stream could not quote', () => {
    const got = m.fromStream({ id: '1', text: 'yes', user: { id: 'u' }, created_at: at(1), copied_quote: { body: 'The request', sender_user_id: 'b' } });
    expect(got.quoted).toMatchObject({ body: 'The request', sender_user_id: 'b' });
  });
});
