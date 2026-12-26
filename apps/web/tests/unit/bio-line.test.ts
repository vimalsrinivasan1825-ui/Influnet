import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BIO_LINE, bioText, hasBioLine } from '@influnet/core';

const notifyUser = vi.fn(async () => true);
vi.mock('@/lib/notify', () => ({ notifyUser }));
const { noteBioLine } = await import('@/lib/bio-line');

/** Records what reached the database. */
function db(claimed: string[] = ['u1']) {
  const calls: string[] = [];
  const eq = () => ({ eq, then: (f: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(f) });
  return {
    calls,
    from: (table: string) => ({
      update: (v: object) => (calls.push(`update ${table} ${JSON.stringify(v)}`), { eq }),
      delete: () => (calls.push(`delete ${table}`), { eq }),
    }),
    rpc: async (name: string, args: object) => (calls.push(`${name} ${JSON.stringify(args)}`), { data: claimed, error: null }),
  } as any;
}

describe('hasBioLine', () => {
  it.each([
    BIO_LINE,
    bioText('https://influnet.io/priya'),
    'Food | Chennai\nno dms, collabs via INFLUNET',
    "No DM's. Collab on Influnet",
    'No-DMs · influnet.io/priya',
    '𝗡𝗼 𝗗𝗠𝘀 - Collab via 𝗜𝗻𝗳𝗹𝘂𝗻𝗲𝘁',
    'No\u200B DMs - Collab via Influnet',
  ])('finds it in %j', (bio) => expect(hasBioLine(bio)).toBe(true));

  it.each(['', 'https://influnet.io/priya', 'DM for collabs. Influnet', 'No DMs please', 'No dmitri, Influnet'])(
    'does not find it in %j',
    (bio) => expect(hasBioLine(bio)).toBe(false),
  );
});

describe('noteBioLine', () => {
  beforeEach(() => {
    notifyUser.mockClear();
    vi.stubEnv('BIO_LINE_REMINDERS_ENABLED', 'true');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('saves a missing line and reminds that person only', async () => {
    const admin = db();
    await noteBioLine(admin, 'u1', 'Food blogger');
    expect(admin.calls).toEqual([
      'update social_snapshots {"bio_has_line":false}',
      'claim_bio_line_reminders {"p_user_id":"u1"}',
    ]);
    expect(notifyUser).toHaveBeenCalledTimes(1);
  });

  it('tells nobody when the database says they are not due', async () => {
    await noteBioLine(db([]), 'u1', 'Food blogger');
    expect(notifyUser).not.toHaveBeenCalled();
  });

  it('sends nothing while reminders are switched off, but still saves', async () => {
    vi.stubEnv('BIO_LINE_REMINDERS_ENABLED', '');
    const admin = db();
    await noteBioLine(admin, 'u1', 'Food blogger');
    expect(admin.calls).toEqual(['update social_snapshots {"bio_has_line":false}']);
    expect(notifyUser).not.toHaveBeenCalled();
  });

  it('starts the reminders over once the line is found', async () => {
    const admin = db();
    await noteBioLine(admin, 'u1', BIO_LINE);
    expect(admin.calls).toEqual(['update social_snapshots {"bio_has_line":true}', 'delete bio_line_reminders']);
  });

  it('does not treat an unread bio as a missing line', async () => {
    const admin = db();
    await noteBioLine(admin, 'u1', null);
    expect(admin.calls).toEqual([]);
  });
});
