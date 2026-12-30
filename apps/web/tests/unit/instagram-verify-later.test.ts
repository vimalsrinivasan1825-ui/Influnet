import { beforeEach, describe, expect, it, vi } from 'vitest';

const { lookup, notify } = vi.hoisted(() => ({ lookup: vi.fn(), notify: vi.fn(async () => true) }));
vi.mock('@/lib/instagram', () => ({ fetchInstagramProfile: lookup }));
vi.mock('@/lib/notify', () => ({ notifyUser: notify }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));

import { sendVerifyLaterReminders } from '@/lib/instagram-verify-later';

const db = (due: number, ids: string[]) => {
  const rpc = vi.fn(async (name: string) => ({
    data: name === 'instagram_verify_later_due' ? due : ids,
    error: null,
  }));
  return { rpc, client: { rpc } as any };
};

describe('verify-later reminders', () => {
  beforeEach(() => {
    lookup.mockReset();
    notify.mockClear();
  });

  it('spends no lookup when nobody is due', async () => {
    expect(await sendVerifyLaterReminders(db(0, []).client)).toEqual({ due: 0, sent: 0 });
    expect(lookup).not.toHaveBeenCalled();
  });

  it('sends nothing, and uses up nobody\'s reminder, while checks are down', async () => {
    lookup.mockRejectedValue(new Error('down'));
    const { rpc, client } = db(2, ['a', 'b']);
    expect(await sendVerifyLaterReminders(client)).toMatchObject({ due: 2, sent: 0 });
    expect(rpc).not.toHaveBeenCalledWith('claim_instagram_verify_later', expect.anything());
    expect(notify).not.toHaveBeenCalled();
  });

  it('claims no more than it was allowed to send', async () => {
    lookup.mockResolvedValue({ username: 'instagram' });
    const { rpc, client } = db(2, ['a']);
    await sendVerifyLaterReminders(client, 1);
    expect(rpc).toHaveBeenCalledWith('claim_instagram_verify_later', { p_limit: 1 });
  });

  it('reminds everyone due once checks work', async () => {
    lookup.mockResolvedValue({ username: 'instagram' });
    expect(await sendVerifyLaterReminders(db(2, ['a', 'b']).client)).toEqual({ due: 2, sent: 2 });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'a', type: 'nudge', link: '/dashboard/verification' }),
    );
  });
});
