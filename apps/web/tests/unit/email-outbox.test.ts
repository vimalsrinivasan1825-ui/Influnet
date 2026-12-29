import { beforeEach, describe, expect, it, vi } from 'vitest';

const deliverEmail = vi.fn(async (..._a: unknown[]) => ({ sent: true as const, id: 'r1' }));
const recordSkip = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/email/policy', () => ({
  deliverEmail: (...a: unknown[]) => deliverEmail(...a),
  recordSkip: (...a: unknown[]) => recordSkip(...a),
  emailSettings: async () => ({ fallbackDelayMinutes: 60 }),
}));
let enabled = true;
let resendOn = true;
vi.mock('@/lib/feature-flags', () => ({ flagFresh: async () => enabled, vendorEnabled: () => resendOn }));

import { canWait, flushEmailOutbox, type OutboxRow } from '@/lib/email/outbox';

const row = (id: number, over: Partial<OutboxRow> = {}): OutboxRow => ({
  id, user_id: 'u1', template: 'project_stage', category: 'project', data: { n: id },
  title: `Update ${id}`, link: null, dedupe_key: `k${id}`, ...over,
});

function db(rows: OutboxRow[], seen: number[] = [], prefs: Record<string, boolean> | null = null) {
  const rpc = vi.fn(async (name: string) =>
    name === 'claim_email_outbox' ? { data: rows, error: null } : { data: seen.map((id) => ({ id })), error: null });
  const deleted: number[] = [];
  const sb = {
    rpc,
    auth: { admin: { getUserById: async () => ({ data: { user: { email: 'a@b.co' } } }) } },
    from: (table: string) =>
      table === 'email_outbox'
        ? { delete: () => ({ in: async (_c: string, ids: number[]) => { deleted.push(...ids); return { error: null }; } }) }
        : { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: prefs }) }) }) },
  };
  return { sb: sb as never, rpc, deleted };
}

const reasons = () => recordSkip.mock.calls.map((c) => (c[1] as { reason: string }).reason);

describe('email outbox', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    enabled = true;
    resendOn = true;
  });

  it('never delays account mail or money mail', () => {
    expect(canWait('collab')).toBe(true);
    expect(canWait('payment')).toBe(false);
    expect(canWait('account')).toBe(false);
  });

  it('claims nothing while sending is off', async () => {
    enabled = false;
    const d = db([row(1)]);
    await flushEmailOutbox(d.sb);
    expect(d.rpc).not.toHaveBeenCalled();
  });

  it('holds the queue while Resend is paused', async () => {
    resendOn = false;
    const d = db([row(1)]);
    await flushEmailOutbox(d.sb);
    expect(d.rpc).not.toHaveBeenCalled();
  });

  it('drops what was already seen in the app', async () => {
    const d = db([row(1)], [1]);
    expect(await flushEmailOutbox(d.sb)).toMatchObject({ sent: 0, seen: 1 });
    expect(deliverEmail).not.toHaveBeenCalled();
    expect(reasons()).toEqual(['seen_in_app']);
    expect(d.deleted).toEqual([1]);
  });

  it('sends one item as its own template', async () => {
    await flushEmailOutbox(db([row(1)]).sb);
    expect(deliverEmail.mock.calls[0]![0]).toMatchObject({ templateId: 'project_stage', dedupeKey: 'k1' });
  });

  it('merges several into one mail and leaves out muted categories', async () => {
    const d = db([row(1), row(2), row(3, { category: 'collab' })], [], { collab: false });
    expect(await flushEmailOutbox(d.sb)).toMatchObject({ sent: 1, bundled: 2, held: 1 });
    expect(deliverEmail).toHaveBeenCalledTimes(1);
    expect(deliverEmail.mock.calls[0]![0]).toMatchObject({ templateId: 'generic', dedupeKey: 'bundle:1' });
    expect(reasons()).toEqual(['opted_out', 'bundled']);
    expect(d.deleted).toEqual([1, 2, 3]);
  });
});
