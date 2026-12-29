import { beforeEach, describe, expect, it, vi } from 'vitest';

const order: string[] = [];
const queued: (() => Promise<void>)[] = [];
let inRequest = true;
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: (fn: () => Promise<void>) => {
    if (!inRequest) throw new Error('after was called outside a request scope');
    queued.push(fn);
  },
}));
const sendExpoBatch = vi.fn(async (..._a: unknown[]) => { order.push('push'); return [{ status: 'ok' }]; });
vi.mock('@/lib/expo-push', () => ({ sendExpoBatch: (...a: unknown[]) => sendExpoBatch(...a) }));
const deliverEmail = vi.fn(async (..._a: unknown[]) => { order.push('email'); return { sent: true }; });
vi.mock('@/lib/email/policy', () => ({ deliverEmail: (...a: unknown[]) => deliverEmail(...a) }));
const queueEmail = vi.fn(async (..._a: unknown[]) => false);
vi.mock('@/lib/email/outbox', () => ({
  canWait: (category: string) => category !== 'account',
  queueEmail: (...a: unknown[]) => queueEmail(...a),
}));
vi.mock('@/lib/feature-flags', () => ({ vendorEnabled: () => true }));
let insertError: { message: string } | null = null;
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: (table: string) => {
      if (table === 'notifications') {
        return { insert: async () => { order.push('row'); return { error: insertError }; } };
      }
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'is', 'order']) q[m] = () => q;
      q.limit = async () => ({ data: [{ expo_token: 'ExponentPushToken[x]' }], error: null });
      return q;
    },
  }),
}));

const input = { userId: 'u1', type: 'project_stage' as const, title: 't', email: { templateId: 'generic' as const } };

describe('notifyUser', () => {
  beforeEach(() => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'k';
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://t';
    order.length = 0;
    queued.length = 0;
    inRequest = true;
    insertError = null;
    vi.clearAllMocks();
  });

  it('returns once the row is saved, even if Expo never answers', async () => {
    sendExpoBatch.mockImplementationOnce(() => new Promise(() => {}));
    const { notifyUser } = await import('@/lib/notify');
    expect(await notifyUser(input)).toBe(true);
    expect(order).toEqual(['row']);
    void queued[0]!();
    await vi.waitFor(() => expect(sendExpoBatch).toHaveBeenCalled());
  });

  it('sends the push and the email afterwards, once each', async () => {
    const { notifyUser } = await import('@/lib/notify');
    await notifyUser(input);
    expect(queued).toHaveLength(1);
    await queued[0]!();
    expect([...order].sort()).toEqual(['email', 'push', 'row']);
  });

  it('waits for both when inline, and when there is no request', async () => {
    const { notifyUser } = await import('@/lib/notify');
    await notifyUser({ ...input, inline: true });
    expect(queued).toHaveLength(0);
    expect(order).toHaveLength(3);
    order.length = 0;
    inRequest = false;
    await notifyUser(input);
    expect(order).toHaveLength(3);
  });

  it('leaves activity mail waiting instead of sending it, tied to the notification', async () => {
    queueEmail.mockResolvedValueOnce(true);
    const { notifyUser } = await import('@/lib/notify');
    await notifyUser({ ...input, inline: true });
    expect(deliverEmail).not.toHaveBeenCalled();
    expect((queueEmail.mock.calls[0]![1] as { notificationId: string }).notificationId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('sends nothing when the row could not be saved', async () => {
    insertError = { message: 'nope' };
    const { notifyUser } = await import('@/lib/notify');
    expect(await notifyUser(input)).toBe(false);
    expect(queued).toHaveLength(0);
  });
});
