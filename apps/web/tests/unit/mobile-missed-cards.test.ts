import { beforeAll, describe, expect, it } from 'vitest';

/** Cards for what arrived while the app was closed (apps/mobile/lib/missed-cards.ts). */
// A variable, so the web type check does not follow it into the mobile app.
const FILE = '../../../mobile/lib/missed-cards';
const NOW = Date.parse('2026-12-27T08:00:00Z');
const row = (id: string, minutesAgo: number, more = {}) => ({ id, type: 'nudge', title: id, created_at: new Date(NOW - minutesAgo * 60_000).toISOString(), ...more });

describe('cards missed while the app was closed', () => {
  let missed: any;
  beforeAll(async () => { missed = (await import(/* @vite-ignore */ FILE)).missedCards; });
  const ids = (rows: any[], after: string | null = null) => missed(rows, after, NOW).map((r: any) => r.id);

  it('shows the newest three, newest first', () => {
    expect(ids([row('a', 40), row('b', 10), row('c', 30), row('d', 20)])).toEqual(['b', 'd', 'c']);
  });
  it('leaves out chats, read rows and old ones', () => {
    expect(ids([row('chat', 5, { type: 'message' }), row('read', 5, { read_at: 'x' }), row('old', 25 * 60)])).toEqual([]);
  });
  it('never repeats a card that was already shown', () => {
    const rows = [row('new', 5), row('shown', 10), row('before', 15)];
    expect(ids(rows, rows[1].created_at)).toEqual(['new']);
    expect(ids(rows, rows[0].created_at)).toEqual([]);
  });
  it('a damaged marker does not hide everything', () => {
    expect(ids([row('a', 5)], 'nonsense')).toEqual(['a']);
  });
});
